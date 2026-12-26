import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  WEEKLY_ROW_CACHE_MAX_ENTRIES,
  WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL,
  WEEKLY_ROW_CACHE_TTL_MS,
  _resetWeeklyRowCache,
  WEEKLY_STAMPS_SHARED_MS,
  bumpWeeklyRowsGeneration,
  getOrLoadWeeklyRows,
  getOrReadWeeklyUploads,
  readWeeklyUploadStamps,
  weeklyRowCacheKey,
} from "../src/lib/sales/weekly/row-cache.ts";
import { WEEKLY_READ_LANE_ROWS, inWeeklyWalkOrder, planWeeklyRowReads } from "../src/lib/sales/weekly/row-read-plan.ts";
import { loadWeeklyDashboard } from "../src/lib/sales/weekly/service.ts";
import { _resetWeeklyRowsWarmUp, startWeeklyRowsWarmUp, weeklyWarmUpRefusal } from "../src/lib/sales/weekly/warm-rows.ts";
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
 * Every manager's open read the whole history again, because sixty seconds never reached the next open (26 Dec
 * 2026, "Make it faster"). The rows are now kept until the database says a sheet changed. These pin the ways that
 * could show a WRONG or OLD number: a changed sheet not read again, a write that lands during a read, a sheet
 * that is gone, a stamp that could not be asked for, and rows one viewer could spoil for the next.
 */
async function testKeptUntilChanged() {
  type Row = { batchId: string; distributorCode: string; v: number };
  const batches = [
    { id: "nov", week_start: "2026-11-02", cycle_month: "2026-11-01", distributor_code: "PS" },
    { id: "oct", week_start: "2026-10-05", cycle_month: "2026-10-01", distributor_code: "PS" },
    { id: "oct2", week_start: "2026-10-12", cycle_month: "2026-10-01", distributor_code: "RM" },
  ];
  const everything = batches.map((batch) => batch.id);
  const table = new Map<string, { id: number; v: number }[]>();
  let stamps = new Map<string, string>();
  let asked: string[][] = [];
  const fill = () => {
    _resetWeeklyRowCache();
    asked = [];
    table.clear();
    table.set("nov", [{ id: 20, v: 2 }]).set("oct", [{ id: 30, v: 3 }, { id: 5, v: 5 }]).set("oct2", [{ id: 10, v: 1 }]);
    stamps = new Map(everything.map((id) => [id, "1"]));
  };
  const codeOf = (id: string) => batches.find((batch) => batch.id === id)?.distributor_code ?? "";
  const rowsNow = (ids: readonly string[]) =>
    ids.flatMap((id) => (table.get(id) ?? []).map((row) => ({ id: row.id, row: { batchId: id, distributorCode: codeOf(id), v: row.v } }))).sort((a, b) => a.id - b.id);
  const read = async (ids: string[]) => {
    asked.push([...ids].sort());
    const found = rowsNow(ids);
    return { rows: found.map((entry) => entry.row), ids: found.map((entry) => entry.id), pages: 1 };
  };
  const open = (batchIds: string[] = everything, more: Partial<Parameters<typeof getOrReadWeeklyUploads<Row>>[0]> = {}) =>
    getOrReadWeeklyUploads<Row>({ key: weeklyRowCacheKey({ batches, batchIds, distributorCodes: null }), batchIds, distributorCodes: null, stamps, read, ...more });
  const right = (ids: readonly string[] = everything) => rowsNow(ids).map((entry) => entry.row);

  // Nothing changed: nothing is read, however long ago it was, and the work done on the rows is shared.
  {
    fill();
    const first = await open();
    assert.equal(first?.cache, "miss");
    assert.deepEqual(first?.rows, right(), "by row id, as one walk over the uploads gives them");
    const later = await open();
    assert.equal(later?.cache, "hit");
    assert.equal(later?.source, first?.source, "re-pricing and de-cumulation are not done again");
    first!.rows[0].v = 999;
    assert.deepEqual(later?.rows, right(), "one viewer writing to his rows never reaches another's");
    const october = await open(["oct", "oct2"]);
    assert.equal(october?.cache, "cut");
    assert.deepEqual(october?.rows, right(["oct", "oct2"]));
    assert.deepEqual(asked, [everything.slice().sort()], "the history was read once and never again");
  }

  // One sheet changed: that sheet is read, the others are not, and the new figure shows at once.
  {
    fill();
    const before = await open();
    table.set("oct2", [{ id: 10, v: 100 }, { id: 11, v: 7 }]);
    stamps = new Map(stamps).set("oct2", "2");
    const after = await open();
    assert.deepEqual(asked[1], ["oct2"], "only the sheet that changed is read again");
    assert.deepEqual(after?.rows, right());
    assert.notEqual(after?.source, before?.source, "nothing worked out from the old rows is reused");
    assert.equal((await open())?.cache, "hit");
  }

  // A write that lands while a sheet is being read: those rows are never taken for the changed sheet.
  {
    fill();
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => (finish = resolve));
    const slow = open(everything, { read: async (ids) => { const answer = await read(ids); await waiting; return answer; } });
    table.set("nov", [{ id: 20, v: 222 }]);
    finish();
    await slow;
    stamps = new Map(stamps).set("nov", "2");
    assert.deepEqual((await open())?.rows, right(), "the next open reads that sheet again");
    assert.deepEqual(asked[1], ["nov"]);
  }

  // A sheet that was removed is let go, and one added after the stamps were asked for is shown but not trusted.
  {
    fill();
    await open();
    table.delete("oct");
    stamps = new Map(stamps);
    stamps.delete("oct");
    assert.deepEqual((await open(["nov", "oct2"]))?.rows, right(["nov", "oct2"]), "a removed sheet's rows are in no figure");
    table.set("oct", [{ id: 40, v: 4 }]);
    assert.deepEqual((await open())?.rows, right(), "a sheet with no stamp yet is read, not left out");
    table.set("oct", [{ id: 40, v: 4 }, { id: 41, v: 44 }]);
    assert.deepEqual((await open())?.rows, right(), "and read again on the next open, because nothing says it stayed the same");
  }

  // Together: two managers share one read, and a rep's month never waits for the whole history on its way.
  {
    fill();
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => (finish = resolve));
    const slowly = async (ids: string[]) => { const answer = await read(ids); await waiting; return answer; };
    const manager = open(everything, { read: slowly });
    const another = open(everything, { read: slowly });
    const month = await open(["oct2"]);
    assert.deepEqual(month?.rows, right(["oct2"]), "answered while the whole history is still being read");
    finish();
    assert.deepEqual((await another)?.rows, (await manager)?.rows);
    assert.deepEqual(asked, [everything.slice().sort(), ["oct2"]], "the second manager asked for nothing");
  }

  // A failed read fails that open only. A distributor pick is cut from memory, or left to the caller's own small read.
  {
    fill();
    await assert.rejects(open(everything, { read: async () => { throw new Error("database away"); } }), /database away/);
    assert.equal(await open(everything, { distributorCodes: ["RM"] }), null, "whole sheets are not fetched to show one distributor");
    assert.deepEqual((await open())?.rows, right(), "a failure is never remembered");
    const picked = await open(everything, { distributorCodes: ["RM"], key: weeklyRowCacheKey({ batches, batchIds: everything, distributorCodes: ["RM"] }) });
    assert.deepEqual(picked?.rows, right(["oct2"]));
    const none = await open(everything, { distributorCodes: [], key: "an empty pick" });
    assert.deepEqual(none?.rows, right(), "an empty list narrows nothing, as in the read itself");
  }

  // Bounded: past the row budget the sheets used longest ago are let go.
  {
    fill();
    const half = Array.from({ length: Math.floor(WEEKLY_ROW_CACHE_MAX_ROWS_TOTAL / 2) + 1 }, (_, i) => ({ id: i, v: i }));
    for (const id of everything) table.set(id, half);
    for (const id of ["nov", "oct", "oct2"]) await open([id]);
    asked = [];
    await open(["oct2"], { key: "asked another way" });
    assert.deepEqual(asked, [], "the newest is still held");
    await open(["nov"], { key: "asked another way" });
    assert.deepEqual(asked, [["nov"]], "the oldest was let go");
  }

  // The question itself: shared for a moment, asked again after a write here, and never shared when it failed.
  {
    _resetWeeklyRowCache();
    let clock = 1_000;
    let questions = 0;
    const ask = async () => ({ a: `s${(questions += 1)}` });
    const now = () => clock;
    assert.equal((await readWeeklyUploadStamps(ask, now))?.get("a"), "s1");
    clock += WEEKLY_STAMPS_SHARED_MS - 1;
    assert.equal((await readWeeklyUploadStamps(ask, now))?.get("a"), "s1");
    bumpWeeklyRowsGeneration("test");
    assert.equal((await readWeeklyUploadStamps(ask, now))?.get("a"), "s2", "whoever uploads sees it on his next screen");
    clock += WEEKLY_STAMPS_SHARED_MS;
    assert.equal((await readWeeklyUploadStamps(ask, now))?.get("a"), "s3");
    clock += WEEKLY_STAMPS_SHARED_MS;
    assert.equal(await readWeeklyUploadStamps(async () => { throw new Error("away"); }, now), null);
    assert.equal((await readWeeklyUploadStamps(ask, now))?.get("a"), "s4", "a failed answer is not kept");
    clock += WEEKLY_STAMPS_SHARED_MS;
    assert.equal(await readWeeklyUploadStamps(async () => null, now), null, "an empty answer is not 'nothing changed'");
    assert.ok(WEEKLY_STAMPS_SHARED_MS <= 5_000, "a change made elsewhere is on screen within seconds");
  }

  // One memory for the whole server: a second copy of the module, as another page or route has, reads the same one.
  {
    fill();
    await open();
    const copyUrl = new URL("../src/lib/sales/weekly/row-cache.ts", import.meta.url);
    copyUrl.search = "?another-route";
    const copy = (await import(copyUrl.href)) as typeof import("../src/lib/sales/weekly/row-cache.ts");
    assert.notEqual(copy.getOrReadWeeklyUploads, getOrReadWeeklyUploads, "it really is another copy");
    const key = weeklyRowCacheKey({ batches, batchIds: everything, distributorCodes: null });
    assert.equal((await copy.getOrReadWeeklyUploads<Row>({ key, batchIds: everything, distributorCodes: null, stamps, read }))?.cache, "hit");
    _resetWeeklyRowCache();
  }
}

/** The loader with the stamps answered: the same figures from memory as from the database, and only a changed sheet is read. */
async function testLoaderReadsOnlyWhatChanged() {
  const months = ["2026-10-01", "2026-11-01"];
  const uploads = Array.from({ length: 16 }, (_, i) => ({
    id: `sheet-${String(i).padStart(2, "0")}`,
    cycle_month: months[i % 2],
    week_number: (Math.floor(i / 2) % 4) + 1,
    week_start: `${months[i % 2].slice(0, 8)}${String((Math.floor(i / 2) % 4) * 7 + 1).padStart(2, "0")}`,
    distributor_code: `D${Math.floor(i / 8)}`,
    distributor_name: `Distributor ${Math.floor(i / 8)}`,
    file_name: "sheet.xlsx",
    status: "validated",
    total_rows: 12,
  }));
  const lines = uploads.flatMap((upload, i) =>
    Array.from({ length: 12 }, (_, r) => ({
      id: 5_000 - (i * 12 + r),
      batch_id: upload.id,
      week_start: upload.week_start,
      cycle_month: upload.cycle_month,
      week_number: upload.week_number,
      distributor_code: upload.distributor_code,
      distributor_name: upload.distributor_name,
      region_code: "CA",
      region_name: "Cairo",
      area_code: "CA1",
      branch_code: `B${r % 3}`,
      branch_name: `Depot ${r % 3}`,
      product_code: `P${r % 4}`,
      product_name: `Product ${r % 4}`,
      official_line: "CNS",
      sales_value: upload.week_number * 10 + r * 0.1,
      sales_qty: upload.week_number * 2,
      net_qty: upload.week_number * 2,
      stock_qty: r,
    })),
  );
  const writes = new Map(uploads.map((upload) => [upload.id, 1]));
  let answers = true;
  const database: StandIn = {
    tables: { weekly_sales_batches: uploads, weekly_sales_rows: lines },
    rpc: {
      phx_weekly_sales_upload_stamps: () =>
        answers ? Object.fromEntries([...writes].map(([id, n]) => [id, `12:${n}`])) : { body: { code: "57014", message: "too slow" }, status: 500 },
    },
  };
  const accessScope = { tier: "full", canViewRestricted: true, canViewHeadOffice: true } as const;
  const open = async () => JSON.stringify(await loadWeeklyDashboard({ accessScope, allWeeks: true, includeFactRows: true, factRowsFullPrecision: true }));
  const same = (got: string, wanted: string, message: string) => assert.ok(got === wanted, message);
  await withPostgrestStandIn(
    database,
    async (seen) => {
      const sheetsRead = () => seen.filter((entry) => entry.table === "weekly_sales_rows").map((entry) => entry.params.get("batch_id") ?? "");
      const fresh = async () => {
        _resetWeeklyRowCache();
        const answer = await open();
        return answer;
      };
      const first = await fresh();
      assert.ok(first.includes("Depot 1"), "the dashboard holds the rows it was given");
      seen.length = 0;
      same(await open(), first, "from memory, every figure is identical");
      assert.deepEqual(sheetsRead(), [], "and no row was read");

      // Changed by hand in the database, with nothing in the app told about it.
      const changed = lines.find((line) => line.batch_id === "sheet-03")!;
      changed.sales_value += 1_000;
      changed.net_qty += 50;
      writes.set("sheet-03", 2);
      bumpWeeklyRowsGeneration("the shared answer is two seconds old at most; the test does not wait");
      seen.length = 0;
      const after = await open();
      assert.ok(sheetsRead().length > 0 && sheetsRead().every((asked) => asked === "in.(sheet-03)"), `only the changed sheet is read (${sheetsRead().join(" | ")})`);
      assert.notEqual(after, first, "the change shows");
      same(after, await fresh(), "and every figure is what reading everything again gives");

      // The question fails: the page still opens, on the sixty-second memory.
      answers = false;
      same(await fresh(), after, "no stamps, the same figures");
    },
    { resets: [_resetWeeklyRowCache] },
  );
}

/** The start-up read runs on the page server of a Railway release, once, and never stops the server. */
async function testWarmUp() {
  const website = { NODE_ENV: "production", RAILWAY_ENVIRONMENT_NAME: "production", PHOENIX_PROCESS_ROLE: "web" };
  assert.equal(weeklyWarmUpRefusal(website), null);
  assert.equal(weeklyWarmUpRefusal({ ...website, PHOENIX_PROCESS_ROLE: undefined }), null, "one process that does everything answers pages too");
  assert.match(weeklyWarmUpRefusal({ ...website, NODE_ENV: "development" }) ?? "", /production build/);
  assert.match(weeklyWarmUpRefusal({ ...website, RAILWAY_ENVIRONMENT_NAME: "" }) ?? "", /Railway/, "a laptop's own build reads production's database");
  for (const role of ["worker", "robot"]) assert.match(weeklyWarmUpRefusal({ ...website, PHOENIX_PROCESS_ROLE: role }) ?? "", /no pages/);

  _resetWeeklyRowsWarmUp();
  let reads = 0;
  let done!: () => void;
  const ran = new Promise<void>((resolve) => (done = resolve));
  const read = async () => {
    reads += 1;
    setImmediate(done);
    throw new Error("the database is away: the server must not care");
  };
  assert.deepEqual(startWeeklyRowsWarmUp(website, read, 0), { started: true });
  assert.equal(startWeeklyRowsWarmUp(website, read, 0).started, false, "once per server");
  const alive = setTimeout(() => {}, 2_000);
  await ran;
  clearTimeout(alive);
  assert.equal(reads, 1);
  _resetWeeklyRowsWarmUp();

  const instrumentation = stripComments(readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8"));
  const at = instrumentation.indexOf('await import("@/lib/sales/weekly/warm-rows")');
  assert.ok(at > instrumentation.indexOf('process.env.NODE_ENV === "production"') && at < instrumentation.indexOf("[schedulers] not started"), "started inside the production-build block");
  assert.ok(instrumentation.includes("startWeeklyRowsWarmUp()"));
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
      /const rowsKey = weeklyRowCacheKey\(\{ batches, batchIds: batchIdsForRows, distributorCodes: distributorCodesForQuery \}\);[\s\S]*?getOrReadWeeklyUploads<FactRow>\(\{\s*key: rowsKey,[\s\S]*?getOrLoadWeeklyRows\(\s*rowsKey,/,
      "the dashboard's row read must go through the cache with the exact batches and distributor narrowing as its key",
    );
  }

  await testShortLanesAndCuts();
  await testKeptUntilChanged();
  await testLoaderReadsOnlyWhatChanged();
  await testWarmUp();

  _resetWeeklyRowCache();
}
