import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  WEEKLY_ROW_CACHE_MAX_ENTRIES,
  WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL,
  WEEKLY_ROW_CACHE_TTL_MS,
  _resetWeeklyRowCache,
  bumpWeeklyRowsGeneration,
  getOrLoadWeeklyRows,
  weeklyRowCacheKey,
} from "../src/lib/sales/weekly/row-cache.ts";
import { WEEKLY_READ_LANE_ROWS, inWeeklyWalkOrder, planWeeklyRowReads } from "../src/lib/sales/weekly/row-read-plan.ts";
import { loadWeeklyDashboard } from "../src/lib/sales/weekly/service.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * A manager's Weekly Sales read the whole history in one line of 67 pages, then read last month again
 * (25 Dec 2026, "Fix Weekly Sales"). It is now read in short lanes, and a month already in memory is cut out
 * of it. These pin the ways that could give a WRONG number: an upload missed or read twice, the rows in
 * another order, a cut that outlives the rows it came from, or a cut taken from a different read.
 */
async function testShortLanesAndCuts() {
  // Never assert.deepEqual on a whole dashboard: when it FAILS, Node draws the difference line by line, and that
  // takes memory with the square of the rows. 1,050 rows took 22 GB and restarted the spare (25 Dec 2026).
  const identical = (got: unknown, wanted: unknown, message: string) => {
    const [left, right] = [JSON.stringify(got), JSON.stringify(wanted)];
    if (left === right) return;
    let at = 0;
    while (left[at] === right[at]) at += 1;
    assert.fail(`${message}: got …${left.slice(Math.max(0, at - 60), at + 60)}… for …${right.slice(Math.max(0, at - 60), at + 60)}…`);
  };
  const ids = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `u${from + i}`);

  // Every upload is in one lane, once, and a lane holds about WEEKLY_READ_LANE_ROWS.
  {
    const uploads = ids(0, 130);
    const rowsOf = (id: string) => (Number(id.slice(1)) % 9 === 0 ? 2_700 : 400);
    const lanes = planWeeklyRowReads(uploads, rowsOf);
    assert.deepEqual(lanes.flat().sort(), [...uploads].sort(), "every upload is read once and none is missed");
    for (const lane of lanes) assert.ok(lane.reduce((sum, id) => sum + rowsOf(id), 0) <= WEEKLY_READ_LANE_ROWS, "no lane is a long line of pages again");
    assert.ok(lanes.length <= 40, `small uploads share a lane, so this is not one request each (${lanes.length} lanes)`);
    assert.deepEqual(planWeeklyRowReads(["big", "none"], (id) => (id === "big" ? 9_000 : null)).flat().sort(), ["big", "none"], "a huge upload, or one with no count, is still read");
    assert.ok(Math.max(...planWeeklyRowReads(ids(0, 5_000), () => 1).map((lane) => lane.length)) <= 100, "100 uploads is the most one web address carries");
  }

  // The order is the old walk's: 100 uploads at a time, by row id inside each hundred.
  {
    const uploads = ids(0, 101);
    const rows = [{ batchId: "u100", v: "last hundred" }, { batchId: "u3", v: "b" }, { batchId: "u99", v: "a" }];
    const ordered = inWeeklyWalkOrder(rows, [1, 9, 4], uploads);
    assert.deepEqual(ordered.rows.map((row) => row.v), ["a", "b", "last hundred"]);
    assert.deepEqual(ordered.ids, [4, 9, 1]);
  }

  // A month out of an entry that holds it: no read, the right rows in its own order, and no older than allowed.
  {
    const batches = [
      { id: "nov", week_start: "2026-11-02", cycle_month: "2026-11-01", distributor_code: "PS" },
      { id: "oct", week_start: "2026-10-05", cycle_month: "2026-10-01", distributor_code: "PS" },
      { id: "oct2", week_start: "2026-10-12", cycle_month: "2026-10-01", distributor_code: "RM" },
    ];
    const everything = ["nov", "oct", "oct2"];
    const october = ["oct", "oct2"];
    const keyOf = (batchIds: string[], distributorCodes: string[] | null = null, from = batches) => weeklyRowCacheKey({ batches: from, batchIds, distributorCodes });
    let clock = 5_000_000;
    const now = () => clock;
    let reads = 0;
    const all = async () => {
      reads += 1;
      return { rows: [{ batchId: "oct2", v: 1 }, { batchId: "nov", v: 2 }, { batchId: "oct", v: 3 }], ids: [10, 20, 30], pages: 1 };
    };
    const alone = async () => {
      reads += 1;
      return { rows: [{ batchId: "read", v: 0 }], ids: [1], pages: 1 };
    };
    const start = async () => {
      _resetWeeklyRowCache();
      await getOrLoadWeeklyRows(keyOf(everything), all, now, everything);
      reads = 0;
    };

    await start();
    clock += WEEKLY_ROW_CACHE_TTL_MS - 1;
    const cut = await getOrLoadWeeklyRows(keyOf(october), alone, now, october);
    assert.equal(cut.cache, "cut");
    assert.equal(reads, 0, "last month was already in memory, so nothing is read");
    assert.deepEqual(cut.rows, [{ batchId: "oct2", v: 1 }, { batchId: "oct", v: 3 }]);
    cut.rows[0].v = 999;
    const again = await getOrLoadWeeklyRows(keyOf(october), alone, now, october);
    assert.equal(again.cache, "hit");
    assert.equal(again.rows[0].v, 1, "a cut is handed out as copies too");
    assert.equal(again.source, cut.source, "and the next viewer shares the work done on it");
    clock += 1;
    assert.equal((await getOrLoadWeeklyRows(keyOf(october), alone, now, october)).cache, "miss", "a cut is as old as the rows it came from: 60 s after THEY were read, it is read again");

    await start();
    assert.equal((await getOrLoadWeeklyRows(keyOf(october, ["PS"]), alone, now, october)).cache, "miss", "another distributor narrowing is another read");
    await start();
    const retagged = batches.map((batch) => (batch.id === "oct2" ? { ...batch, cycle_month: "2026-11-01" } : batch));
    assert.equal((await getOrLoadWeeklyRows(keyOf(october, null, retagged), alone, now, october)).cache, "miss", "an upload moved to another month is never cut from rows read before it moved");
    await start();
    bumpWeeklyRowsGeneration("test");
    assert.equal((await getOrLoadWeeklyRows(keyOf(october), alone, now, october)).cache, "miss", "a weekly write drops what a cut would come from");
    _resetWeeklyRowCache();
    await getOrLoadWeeklyRows(keyOf(october), alone, now, october);
    assert.equal((await getOrLoadWeeklyRows(keyOf(everything), all, now, everything)).cache, "miss", "a month can never answer for the whole history");
  }

  // The loader itself, on 140 uploads: the same figures whatever lanes it is read in, and no second read of a month.
  {
    const months = ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
    const uploads = Array.from({ length: 140 }, (_, i) => ({
      id: `upload-${String(i).padStart(3, "0")}`,
      cycle_month: months[i % 4],
      week_number: (Math.floor(i / 4) % 4) + 1,
      week_start: `${months[i % 4].slice(0, 8)}${String((Math.floor(i / 4) % 4) * 7 + 1).padStart(2, "0")}`,
      distributor_code: `D${Math.floor(i / 16)}`,
      distributor_name: `Distributor ${Math.floor(i / 16)}`,
      file_name: "sheet.xlsx",
      status: "validated",
      // What a real upload holds, so the lanes are packed as they are on production.
      total_rows: 600 as number | null,
    }));
    const lines = uploads.flatMap((upload, i) =>
      Array.from({ length: 30 }, (_, r) => ({
        // Ids run against the uploads' own order, so rows left in lane order would show.
        id: 10_000 - (i * 30 + r),
        batch_id: upload.id,
        week_start: upload.week_start,
        cycle_month: upload.cycle_month,
        week_number: upload.week_number,
        distributor_code: upload.distributor_code,
        distributor_name: upload.distributor_name,
        region_code: "CA",
        region_name: "Cairo",
        area_code: "CA1",
        branch_code: `B${r % 5}`,
        branch_name: `Depot ${r % 5}, as upload ${i} spells it`,
        product_code: `P${r % 6}`,
        product_name: `Product ${r % 6}`,
        official_line: "CNS",
        sales_value: upload.week_number * 10 + r * 0.1,
        sales_qty: upload.week_number * 2,
        net_qty: upload.week_number * 2,
        stock_qty: r,
      })),
    );
    const database: StandIn = { tables: { weekly_sales_batches: uploads, weekly_sales_rows: lines } };
    const accessScope = { tier: "full", canViewRestricted: true, canViewHeadOffice: true } as const;
    const everything = () => loadWeeklyDashboard({ accessScope, allWeeks: true, includeFactRows: true, factRowsFullPrecision: true });
    const month = () => loadWeeklyDashboard({ accessScope, allWeeks: true, cycleMonths: ["2026-10-01"], narrowRowsToCycleMonths: ["2026-10-01"], includeFactRows: true, factRowsFullPrecision: true });
    await withPostgrestStandIn(
      database,
      async (seen) => {
        const pages = () => seen.filter((entry) => entry.table === "weekly_sales_rows").length;
        const full = await everything();
        assert.equal(full.factRows?.length, lines.length, "every row of every upload is counted once");
        const lanes = seen.filter((entry) => entry.table === "weekly_sales_rows" && !entry.params.has("id")).length;
        assert.ok(lanes >= 20, `the history is read in many short lanes, never one long line per hundred uploads (${lanes} lanes)`);
        seen.length = 0;
        const cut = await month();
        assert.equal(pages(), 0, "a month the history already holds is not read again");

        _resetWeeklyRowCache();
        identical(await month(), cut, "read alone, the month is identical, row for row");
        assert.ok(pages() > 0);
        _resetWeeklyRowCache();
        for (const upload of uploads) upload.total_rows = null;
        identical(await everything(), full, "other lanes, the same rows in the same order: every figure is identical");
      },
      { resets: [_resetWeeklyRowCache] },
    );
  }
}

/**
 * PERF-002 (2026-10-04): weekly dashboards re-paged every weekly row on every view. The rows are now
 * kept in memory for 60 s per exact read, and every weekly write drops them. These pin the four ways
 * that cache could serve a WRONG number: kept past its lifetime, kept past a write, shared across two
 * different reads, or handed out as the same objects the next caller then re-prices in place.
 */
export async function runWeeklyRowCacheTests() {
  type Row = { id: number; salesValue: number };
  let clock = 1_000_000;
  const now = () => clock;
  const loader = (rows: Row[]) => {
    const calls = { count: 0 };
    const load = async () => {
      calls.count += 1;
      return { rows: rows.map((row) => ({ ...row })), pages: 3 };
    };
    return { calls, load };
  };

  // A second identical read inside the lifetime is served from memory.
  {
    _resetWeeklyRowCache();
    const { calls, load } = loader([{ id: 1, salesValue: 10 }]);
    const first = await getOrLoadWeeklyRows("k", load, now);
    const second = await getOrLoadWeeklyRows("k", load, now);
    assert.equal(first.cache, "miss");
    assert.equal(second.cache, "hit", "an identical read inside 60 s must not page the table again");
    assert.equal(calls.count, 1);
    assert.deepEqual(second.rows, [{ id: 1, salesValue: 10 }]);
  }

  // Past the lifetime it reads again.
  {
    _resetWeeklyRowCache();
    const { calls, load } = loader([{ id: 1, salesValue: 10 }]);
    await getOrLoadWeeklyRows("k", load, now);
    clock += WEEKLY_ROW_CACHE_TTL_MS;
    const later = await getOrLoadWeeklyRows("k", load, now);
    assert.equal(later.cache, "miss", "a cached read must expire after 60 s — the backstop for writes the app never sees");
    assert.equal(calls.count, 2);
  }

  // Any weekly write drops what was cached.
  {
    _resetWeeklyRowCache();
    const { calls, load } = loader([{ id: 1, salesValue: 10 }]);
    await getOrLoadWeeklyRows("k", load, now);
    bumpWeeklyRowsGeneration("test");
    const after = await getOrLoadWeeklyRows("k", load, now);
    assert.equal(after.cache, "miss", "a weekly write must drop every cached read");
    assert.equal(calls.count, 2);
  }

  // A load that was running when a write landed is served but never kept.
  {
    _resetWeeklyRowCache();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let calls = 0;
    const slow = async () => {
      calls += 1;
      await gate;
      return { rows: [{ id: 1, salesValue: 10 }], pages: 1 };
    };
    const pending = getOrLoadWeeklyRows("k", slow, now);
    bumpWeeklyRowsGeneration("write during the read");
    release();
    await pending;
    const next = await getOrLoadWeeklyRows("k", slow, now);
    assert.equal(next.cache, "miss", "rows read across a write may predate it and must not be kept");
    assert.equal(calls, 2);
  }

  // Concurrent identical reads share one load.
  {
    _resetWeeklyRowCache();
    const { calls, load } = loader([{ id: 1, salesValue: 10 }]);
    const [a, b] = await Promise.all([getOrLoadWeeklyRows("k", load, now), getOrLoadWeeklyRows("k", load, now)]);
    assert.equal(calls.count, 1, "two concurrent identical reads must share one fetch");
    assert.deepEqual(a.rows, b.rows);
    assert.notEqual(a.rows[0], b.rows[0], "each caller gets its own copies");
  }

  // Copies on every read: re-pricing one caller's rows must not touch the next caller's.
  {
    _resetWeeklyRowCache();
    const { load } = loader([{ id: 1, salesValue: 10 }]);
    const first = await getOrLoadWeeklyRows("k", load, now);
    first.rows[0].salesValue = 999;
    const second = await getOrLoadWeeklyRows("k", load, now);
    assert.equal(second.rows[0].salesValue, 10, "a caller mutating its rows must never change the cached rows");
    second.rows[0].salesValue = 777;
    const third = await getOrLoadWeeklyRows("k", load, now);
    assert.equal(third.rows[0].salesValue, 10, "a cache HIT must hand out copies too");
  }

  // Bounded: least-recently-used entries go first, and an oversize read is never kept.
  {
    _resetWeeklyRowCache();
    const { calls, load } = loader([{ id: 1, salesValue: 10 }]);
    for (let i = 0; i <= WEEKLY_ROW_CACHE_MAX_ENTRIES; i += 1) await getOrLoadWeeklyRows(`k${i}`, load, now);
    assert.equal(calls.count, WEEKLY_ROW_CACHE_MAX_ENTRIES + 1);
    assert.equal((await getOrLoadWeeklyRows("k0", load, now)).cache, "miss", "the oldest entry must be evicted past the cap");
    assert.equal((await getOrLoadWeeklyRows(`k${WEEKLY_ROW_CACHE_MAX_ENTRIES}`, load, now)).cache, "hit");

    _resetWeeklyRowCache();
    const huge = Array.from({ length: WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL + 1 }, (_, id) => ({ id, salesValue: 1 }));
    const big = loader(huge);
    await getOrLoadWeeklyRows("big", big.load, now);
    assert.equal((await getOrLoadWeeklyRows("big", big.load, now)).cache, "miss", "an oversize read is served but not stored");

    // The row budget holds across entries: two reads that together pass it keep only the newer one.
    _resetWeeklyRowCache();
    const half = Array.from({ length: Math.floor(WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL / 2) + 1 }, (_, id) => ({ id, salesValue: 1 }));
    const first = loader(half);
    const second = loader(half);
    await getOrLoadWeeklyRows("half-a", first.load, now);
    await getOrLoadWeeklyRows("half-b", second.load, now);
    assert.equal((await getOrLoadWeeklyRows("half-b", second.load, now)).cache, "hit");
    assert.equal(
      (await getOrLoadWeeklyRows("half-a", first.load, now)).cache,
      "miss",
      "the cache must evict its oldest entry once the rows it holds pass the total budget",
    );
  }

  // The key separates different reads: other batches, another distributor narrowing, a retagged batch.
  {
    const batches = [
      { id: "a", week_start: "2026-09-07", cycle_month: "2026-09-01", distributor_code: "PS" },
      { id: "b", week_start: "2026-09-14", cycle_month: "2026-09-01", distributor_code: "RM" },
    ];
    const base = weeklyRowCacheKey({ batches, batchIds: ["a", "b"], distributorCodes: null });
    assert.equal(base, weeklyRowCacheKey({ batches, batchIds: ["b", "a"], distributorCodes: null }), "order of ids is not a different read");
    assert.notEqual(base, weeklyRowCacheKey({ batches, batchIds: ["a"], distributorCodes: null }));
    assert.notEqual(base, weeklyRowCacheKey({ batches, batchIds: ["a", "b"], distributorCodes: ["PS"] }));
    const retagged = [{ ...batches[0], cycle_month: "2026-08-01" }, batches[1]];
    assert.notEqual(base, weeklyRowCacheKey({ batches: retagged, batchIds: ["a", "b"], distributorCodes: null }), "a retagged batch is a new read");
  }

  // Every app path that writes weekly rows or batches drops the cache.
  {
    const service = stripComments(readFileSync(new URL("../src/lib/sales/weekly/service.ts", import.meta.url), "utf8"));
    const bodyOf = (name: string) => {
      const start = service.indexOf(`export async function ${name}(`);
      assert.ok(start >= 0, `${name} not found`);
      const end = service.indexOf("\nexport ", start + 10);
      return service.slice(start, end < 0 ? undefined : end);
    };
    for (const [fn, reason] of [
      ["importWeeklySalesFile", '"upload"'],
      ["deleteWeeklyBatch", '"delete"'],
      ["retagWeeklyBatch", '"retag"'],
    ] as const) {
      assert.ok(bodyOf(fn).includes(`bumpWeeklyRowsGeneration(${reason})`), `${fn} must drop the weekly row cache after it writes`);
    }
    const aliases = stripComments(readFileSync(new URL("../src/lib/sales/weekly/product-aliases.ts", import.meta.url), "utf8"));
    assert.match(
      aliases,
      /bumpWeeklyRowsGeneration\("alias_heal"\)/,
      "healing rewrites rows inside the same batches — the key cannot see it, so the heal must drop the cache",
    );
    assert.match(
      service,
      /getOrLoadWeeklyRows\(\s*weeklyRowCacheKey\(\{ batches, batchIds: batchIdsForRows, distributorCodes: distributorCodesForQuery \}\)/,
      "the dashboard's row read must go through the cache with the exact batches and distributor narrowing as its key",
    );
  }

  await testShortLanesAndCuts();

  _resetWeeklyRowCache();
}
