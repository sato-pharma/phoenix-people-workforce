import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildPharmacyActions,
  clampLookback,
  classifyRowKind,
  LOOKBACK_CLOSINGS,
  MAX_LOOKBACK_CLOSINGS,
  findSharedCustomerKeys,
  type PeriodRows,
  type PharmacyActionRow,
} from "../src/lib/sales/sos-pharmacy-actions.ts";
import { linkedPharmaciesOf } from "../src/lib/sales/linked-pharmacies.ts";
import { buildMonthPace } from "../src/lib/sales/sos-month-pace.ts";
import {
  pharmacyActionSheetRows,
  pharmacyListColumns,
  pharmacyProductSheetRows,
  pharmacyActionsFileName,
  periodLabel,
  seatLineKey,
  truncatedPercent,
} from "../src/lib/sales/sos-pharmacy-actions-workbook.ts";
import {
  brickOptionsOf,
  filterBricks,
  filterPharmacyItems,
  foldSearchText,
  hasListFilter,
  listFilterWords,
  readChannel,
} from "../src/lib/sales/sos-pharmacy-actions-filter.ts";

// The portal Source of Sales pharmacy action lists. Every rule here is the owner's own pick
// (2026-09-14): STOPPED = bought in any of the 3 closings before the latest and nothing in the
// latest; DROPPING = latest 30%+ below the 3-closing average; NEW = latest only. Main Stores,
// El Qema, wholesaler city-split shares and code-less rows are never a pharmacy to chase.

function row(overrides: Partial<PharmacyActionRow> & { clientCode: string; salesValue: number }): PharmacyActionRow {
  return {
    distributorCode: "IBN",
    clientName: `Pharmacy ${overrides.clientCode}`,
    clientAddress: "",
    areaCode: "CA1",
    sheetAreaCode: "CA1",
    areaName: "Cairo 1",
    sheetAreaName: "Cairo 1",
    brickId: "B1",
    brickName: "Brick One",
    productCode: "P1",
    productName: "Product One",
    effectiveUnits: 10,
    isDirect: false,
    evenSplitApplied: false,
    ...overrides,
  };
}

const LATEST = "2026-08";
const P1 = "2026-07";
const P2 = "2026-06";
const P3 = "2026-05";

function periods(byPeriod: Record<string, PharmacyActionRow[]>): PeriodRows[] {
  return Object.entries(byPeriod).map(([period, rows]) => ({ period, rows }));
}

export function runSosPharmacyActionsTests() {
  // ── DURATION: "compare with the N months before" (owner, 2026-11-20) ──────────────────────────
  // One month back is exactly his "did not buy in October, bought in September": a pharmacy that
  // bought only two months back is NOT stopped against one month, and IS against three.
  {
    const byPeriod = {
      [LATEST]: [row({ clientCode: "KEEP", salesValue: 50 })],
      [P1]: [row({ clientCode: "KEEP", salesValue: 50 }), row({ clientCode: "SEPT", salesValue: 80 })],
      [P2]: [row({ clientCode: "KEEP", salesValue: 50 }), row({ clientCode: "AUG", salesValue: 70 })],
      [P3]: [row({ clientCode: "KEEP", salesValue: 50 })],
    };
    const one = buildPharmacyActions({ periods: periods(byPeriod), lookback: 1 });
    assert.deepEqual(one.priorPeriods, [P1], "one month back compares with the month before only");
    assert.deepEqual(one.stopped.map((item) => item.name), ["Pharmacy SEPT"], "bought in the month before, nothing now");
    assert.equal(one.historyComplete, true, "one month asked, one month there");
    const three = buildPharmacyActions({ periods: periods(byPeriod) });
    assert.deepEqual(three.priorPeriods, [P1, P2, P3], "the default stays three");
    assert.deepEqual(three.stopped.map((item) => item.name).sort(), ["Pharmacy AUG", "Pharmacy SEPT"]);
    const six = buildPharmacyActions({ periods: periods(byPeriod), lookback: 6 });
    assert.equal(six.priorPeriods.length, 3, "a longer look-back reads only what is published");
    assert.equal(six.historyComplete, false, "and says the history is short");
    assert.equal(clampLookback(undefined), LOOKBACK_CLOSINGS);
    assert.equal(clampLookback("nonsense"), LOOKBACK_CLOSINGS);
    assert.equal(clampLookback("0"), 1);
    assert.equal(clampLookback(99), MAX_LOOKBACK_CLOSINGS);
    assert.equal(clampLookback("2"), 2);
  }

  // ── ADVANCED FILTERS: brick, bought through, search — they only narrow ──────────────────────
  {
    const byPeriod = {
      [LATEST]: [row({ clientCode: "KEEP", salesValue: 50 })],
      [P1]: [
        row({ clientCode: "A", salesValue: 80, clientName: "صيدلية الأمل", clientAddress: "شارع النصر", brickName: "Shubra" }),
        row({ clientCode: "B", salesValue: 60, brickName: "Shubra", isDirect: true }),
        row({ clientCode: "C", salesValue: 40, brickName: "Maadi", areaCode: "CA2", sheetAreaCode: "CA2", areaName: "Cairo 2", sheetAreaName: "Cairo 2" }),
      ],
    };
    const result = buildPharmacyActions({ periods: periods(byPeriod), lookback: 1, listLimit: Number.POSITIVE_INFINITY });
    const names = (items: { name: string }[]) => items.map((item) => item.name).sort();
    assert.equal(result.stopped.length, 3);
    assert.equal(hasListFilter({}), false);
    assert.equal(hasListFilter({ areaCode: "CA1" }), false, "the area pick is the screen's scope switch, not an advanced filter");
    assert.equal(hasListFilter({ search: "  " }), false);
    assert.equal(hasListFilter({ brickName: "Shubra" }), true);
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { brickName: "shubra" })), ["Pharmacy B", "صيدلية الأمل"], "brick by name, case folded");
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { channel: "direct" })), ["Pharmacy B"]);
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { channel: "distributor" })), ["Pharmacy C", "صيدلية الأمل"]);
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { areaCode: "ca2" })), ["Pharmacy C"]);
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { search: "صيدليه الامل" })), ["صيدلية الأمل"], "Arabic letter forms fold: ة/ه and أ/ا");
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { search: "النصر" })), ["صيدلية الأمل"], "search reads the address");
    assert.deepEqual(names(filterPharmacyItems(result.stopped, { search: "maadi" })), ["Pharmacy C"], "search reads the brick");
    assert.deepEqual(filterPharmacyItems(result.stopped, { brickName: "Shubra", channel: "direct", search: "pharmacy" }).length, 1, "filters combine");
    assert.equal(foldSearchText("  أحمد   إبراهيم  "), "احمد ابراهيم");
    assert.equal(readChannel("direct"), "direct");
    assert.equal(readChannel("DROP TABLE"), null, "an unknown channel is no filter, never an error");

    const bricks = [
      { brickId: "B7", brickName: "Shubra", areaCode: "CA1", areaName: "Cairo 1" },
      { brickId: "B8", brickName: "Maadi", areaCode: "CA2", areaName: "Cairo 2" },
    ];
    assert.deepEqual(filterBricks(bricks, { search: "maa" }).map((entry) => entry.brickId), ["B8"]);
    assert.deepEqual(filterBricks(bricks, { channel: "direct" }), [], "an untapped brick has no channel to match");
    assert.deepEqual(brickOptionsOf([result.stopped, bricks]), ["Maadi", "Shubra"], "each brick once, A to Z");
    assert.equal(listFilterWords({ brickName: "Shubra", channel: "direct", search: "amal" }), "brick Shubra · direct orders only · matching “amal”");
    assert.equal(listFilterWords({}), "");
  }

  // ── THE SHEET DOWNLOAD (owner, 2026-11-20): uncapped, each pharmacy's month-by-month history ──
  // "Did not buy in October, bought in September" is a filter on the sheet's month columns, so the
  // history must carry a 0 for a month with no purchase, newest first, and the cap must not apply.
  {
    const many = Array.from({ length: 205 }, (_, index) => row({ clientCode: `S${index}`, salesValue: 10 + index }));
    const byPeriod = {
      [LATEST]: [row({ clientCode: "KEEP", salesValue: 50 })],
      [P1]: [...many, row({ clientCode: "KEEP", salesValue: 300 }), row({ clientCode: "SEPT", salesValue: 30, productCode: "P9", productName: "Zeta", effectiveUnits: 7 }), row({ clientCode: "SEPT", salesValue: 5, productCode: "P2", productName: "Alpha" })],
      [P2]: [row({ clientCode: "JUNE", salesValue: 20 })],
      [P3]: [],
    };
    const screen = buildPharmacyActions({ periods: periods(byPeriod) });
    assert.equal(screen.stopped.length, 200, "the screen keeps its cap");
    assert.equal(screen.stopped[0].history, undefined, "the screen never carries the history");

    const sheet = buildPharmacyActions({ periods: periods(byPeriod), listLimit: Number.POSITIVE_INFINITY, includeHistory: true });
    assert.equal(sheet.stopped.length, 207, "the sheet lists every stopped pharmacy (205 + SEPT + JUNE)");
    assert.equal(sheet.counts.stopped, screen.counts.stopped, "the same rule decides both");
    const sept = sheet.stopped.find((item) => item.key === "IBN|SEPT");
    assert.deepEqual(sept?.history, [
      { period: LATEST, value: 0 },
      { period: P1, value: 35 },
      { period: P2, value: 0 },
      { period: P3, value: 0 },
    ]);
    assert.deepEqual(sept?.productsBought, ["Alpha", "Zeta"], "products by name, sorted");
    const keep = sheet.dropping.find((item) => item.key === "IBN|KEEP");
    assert.ok(keep, "a pharmacy that kept buying less is dropping, not stopped");

    const rows = pharmacyActionSheetRows({
      items: [sept!, ...sheet.stopped.filter((item) => item.key === "IBN|JUNE")],
      periods: [LATEST, P1, P2, P3],
      peopleByArea: new Map([["CA1", { repName: "Mona Adel", managerName: "Hafez Shehata" }]]),
      distributorNameOf: (code) => (code === "IBN" ? "Ibn Sina" : "Unnamed distributor"),
    });
    assert.equal(rows[0].distributor, "Ibn Sina", "the distributor by name, never its code");
    assert.deepEqual(
      rows.map((entry) => [entry.pharmacy, entry.product]),
      [["Pharmacy SEPT", "Alpha"], ["Pharmacy SEPT", "Zeta"], ["Pharmacy JUNE", "Product One"]],
      "one row per pharmacy AND product",
    );
    assert.equal(rows[0].rep, "Mona Adel");
    assert.equal(rows[0].manager, "Hafez Shehata");
    assert.deepEqual(
      rows.slice(0, 2).map((entry) => [entry[`u_${P1}`], entry[`v_${P1}`], entry[`u_${LATEST}`], entry[`v_${LATEST}`]]),
      [[10, 5, 0, 0], [7, 30, 0, 0]],
      "each product's own units beside its own EGP — a unit count is never a sum of two products (never 17)",
    );
    assert.equal(rows[0].lastBought, "Jul 2026", "last bought, per product");
    assert.deepEqual(
      sept?.productHistory?.map((product) => [product.productName, product.months.map((month) => month.units)]),
      [["Alpha", [0, 10, 0, 0]], ["Zeta", [0, 7, 0, 0]]],
      "each product's units per closing, newest first, 0 for a month it bought none",
    );
    assert.equal(screen.stopped[0].productHistory, undefined, "the screen never carries the units");
    const columns = pharmacyListColumns([LATEST, P1]);
    const monthLabels = columns.filter((column) => /^[uv]_/.test(column.key)).map((column) => column.label);
    assert.deepEqual(
      monthLabels,
      [`${periodLabel(P1)} units`, `${periodLabel(P1)} (EGP)`, `${periodLabel(LATEST)} units`, `${periodLabel(LATEST)} (EGP)`],
      "oldest first, each month's units directly beside its EGP",
    );
    assert.ok(
      columns.filter((column) => column.key.startsWith("u_")).every((column) => column.numeric && column.excludeFromTotal),
      "units are numbers to filter on, and the total row never adds them",
    );
    assert.ok(
      columns.filter((column) => column.key.startsWith("v_")).every((column) => column.numeric && !column.excludeFromTotal),
      "EGP is the one figure the total row adds",
    );
    const boxes = pharmacyProductSheetRows({
      lists: [
        { label: "Stopped buying", items: [sept!] },
        { label: "Dropping 30%+", items: [keep!] },
      ],
      periods: [LATEST, P1],
      peopleByArea: new Map(),
    });
    assert.deepEqual(
      boxes.map((entry) => [entry.list, entry.pharmacy, entry.product, entry[`u_${P1}`], entry[`v_${P1}`]]),
      [
        ["Stopped buying", "Pharmacy SEPT", "Alpha", 10, 5],
        ["Stopped buying", "Pharmacy SEPT", "Zeta", 7, 30],
        ["Dropping 30%+", "Pharmacy KEEP", "Product One", 10, 300],
      ],
      "the Boxes by product tab: every list on one sheet, a List column, one row per pharmacy and product",
    );
    const bare = pharmacyActionSheetRows({ items: [{ ...sept!, productHistory: undefined }], periods: [LATEST, P1], peopleByArea: new Map() });
    assert.deepEqual(
      bare.map((entry) => [entry.product, entry[`u_${P1}`], entry[`v_${P1}`]]),
      [["", null, 35]],
      "without product detail: one row, the pharmacy's EGP, units blank (never a made-up 0)",
    );
    assert.ok(!Object.values(rows[0]).includes("CA1"), "geography by name, never by code");
    const vacant = pharmacyActionSheetRows({ items: [sept!], periods: [LATEST], peopleByArea: new Map() });
    assert.equal(vacant[0].rep, "Vacant", "an area with no rep says so");

    assert.equal(truncatedPercent(-0.2996), -29.9, "cut toward zero, never rounded across a line");
    assert.equal(truncatedPercent(null), null);
    assert.equal(seatLineKey("Anti Infective"), seatLineKey("anti_infective"), "the closing line meets the seat model's line code");
    assert.equal(pharmacyActionsFileName("Anti Infective", "2026-10"), "anti-infective-pharmacies-stopped-dropping-new-2026-10.xlsx");
  }

  // ── PER AREA: every tile's count and money come from one area-scoped set ─────
  // A rep with two areas picked one and saw that area's COUNTS beside every area's EGP, and a
  // "Buying pharmacies" figure that never narrowed (2026-09-25). byArea is computed from the
  // uncapped lists, so its counts, its money and its top list agree, and the areas sum to the whole.
  {
    const cairo2 = { areaCode: "CA2", sheetAreaCode: "CA2", areaName: "Cairo 2", sheetAreaName: "Cairo 2", brickId: "B2" };
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [
          row({ clientCode: "A1", salesValue: 100 }),
          row({ clientCode: "A2", salesValue: 40 }),
          row({ clientCode: "B1", salesValue: 700, ...cairo2 }),
          row({ clientCode: "BNEW", salesValue: 60, ...cairo2 }),
          row({ clientCode: "", salesValue: 30, ...cairo2 }),
        ],
        [P1]: [
          row({ clientCode: "A1", salesValue: 100 }),
          row({ clientCode: "A2", salesValue: 100 }),
          row({ clientCode: "AGONE", salesValue: 90 }),
          row({ clientCode: "B1", salesValue: 700, ...cairo2 }),
          row({ clientCode: "BGONE", salesValue: 300, ...cairo2 }),
        ],
      }),
    });
    const ca1 = result.byArea.CA1;
    const ca2 = result.byArea.CA2;
    assert.ok(ca1 && ca2, "each area with sales gets a summary");

    const inAreaOf = (code: string) => <T extends { areaCode: string }>(list: T[]) => list.filter((item) => item.areaCode === code);
    for (const [code, summary] of Object.entries(result.byArea)) {
      const inArea = inAreaOf(code);
      assert.equal(summary.counts.stopped, inArea(result.stopped).length, `${code}: stopped count = its list`);
      assert.equal(summary.counts.dropping, inArea(result.dropping).length, `${code}: dropping count = its list`);
      assert.equal(summary.counts.newPharmacies, inArea(result.newPharmacies).length, `${code}: new count = its list`);
      assert.equal(summary.valueAtStake.stopped, inArea(result.stopped).reduce((t, i) => t + i.priorAverage, 0), `${code}: stopped EGP = its own pharmacies`);
      assert.equal(summary.valueAtStake.newPharmacies, inArea(result.newPharmacies).reduce((t, i) => t + i.latestValue, 0), `${code}: new EGP = its own pharmacies`);
      assert.equal(summary.counts.activePharmacies, summary.top.length, `${code}: buying count = its top list (under the cap)`);
      assert.equal(summary.latestTotals.pharmacies, summary.top.reduce((t, i) => t + i.latestValue, 0), `${code}: buying EGP = its buying pharmacies`);
      assert.ok(summary.top.every((item) => item.areaCode === code), `${code}: top list holds only its own pharmacies`);
      assert.deepEqual(summary.stopped.map((item) => item.key), inArea(result.stopped).map((item) => item.key), `${code}: stopped LIST is its own area's rows, not the count alone`);
      assert.deepEqual(summary.dropping.map((item) => item.key), inArea(result.dropping).map((item) => item.key), `${code}: dropping LIST is its own area's rows`);
      assert.deepEqual(summary.newPharmacies.map((item) => item.key), inArea(result.newPharmacies).map((item) => item.key), `${code}: new LIST is its own area's rows`);
      assert.deepEqual(summary.crossSell.map((item) => item.key), inArea(result.crossSell).map((item) => item.key), `${code}: cross-sell LIST is its own area's rows`);
      assert.deepEqual(summary.untappedBricks.map((b) => b.brickId), inArea(result.untappedBricks).map((b) => b.brickId), `${code}: untapped-bricks LIST is its own area's rows`);
    }

    assert.equal(ca1.counts.activePharmacies, 2, "Cairo 1 has two buying pharmacies, not the four across both areas");
    assert.equal(ca1.latestTotals.pharmacies, 140, "Cairo 1's buying EGP is its own 140, not 900");
    assert.equal(ca1.valueAtStake.stopped, 90, "Cairo 1's stopped EGP is AGONE only");
    assert.equal(ca1.valueAtStake.dropping, 60, "Cairo 1's dropping EGP is A2 only (100 before, 40 latest)");
    assert.equal(ca2.valueAtStake.stopped, 300, "Cairo 2's stopped EGP is BGONE only");
    assert.equal(ca2.latestTotals.noCustomerCode, 30, "a code-less row lands in its own area's tie-back");
    assert.equal(ca2.latestTotals.total, 790);
    assert.equal(ca1.top[0].share, 100 / 140, "an area's top share is of that area's pharmacy value");

    const sumOf = (pick: (summary: (typeof result.byArea)[string]) => number) =>
      Object.values(result.byArea).reduce((total, summary) => total + pick(summary), 0);
    assert.equal(sumOf((a) => a.latestTotals.total), result.latestTotals.total, "the areas add back to the whole closing");
    assert.equal(sumOf((a) => a.latestTotals.pharmacies), result.latestTotals.pharmacies);
    assert.equal(sumOf((a) => a.counts.activePharmacies), result.counts.activePharmacies);
    assert.equal(sumOf((a) => a.valueAtStake.stopped), result.valueAtStake.stopped);

    // The screen reads byArea for every figure AND every list, never the whole result's globally
    // capped list filtered to an area — that undercounts once a line passes ACTION_LIST_LIMIT
    // (caught in review on this PR: only "top" read the per-area list at first).
    const screen = readFileSync(new URL("../src/components/sales/portal/portal-sos-pharmacy-actions.tsx", import.meta.url), "utf8");
    assert.ok(screen.includes("actions.byArea?.[area]"), "the screen scopes its figures through byArea");
    for (const whole of ["actions.valueAtStake", "actions.counts", "actions.latestTotals"]) {
      assert.ok(!screen.includes(whole), `the screen never renders ${whole} directly — it would stay all-areas when an area is picked`);
    }
    for (const capped of ["inArea(actions.crossSell)", "inArea(actions.untappedBricks)", "inArea(actions[tab])"]) {
      assert.ok(!screen.includes(capped), `the screen never filters ${capped} to an area — that list is already globally capped`);
    }
    for (const scoped of ["scope?.crossSell", "scope?.untappedBricks", "scope?.["]) {
      assert.ok(screen.includes(scoped), `the screen reads ${scoped} for its list, not the capped whole-result array`);
    }
  }

  // ── The global cap can hide an area's own rows behind bigger rows from OTHER areas: byArea's
  // lists must be capped PER AREA, not filtered out of the whole result's already-capped list ──
  {
    const big = { areaCode: "CA9", sheetAreaCode: "CA9", areaName: "Cairo 9", sheetAreaName: "Cairo 9", brickId: "B9" };
    const latestRows = [row({ clientCode: "SMALL", salesValue: 0 })];
    const priorRows = [row({ clientCode: "SMALL", salesValue: 10 })];
    for (let i = 0; i < 204; i += 1) {
      latestRows.push(row({ clientCode: `BIG${i}`, salesValue: 0, ...big }));
      priorRows.push(row({ clientCode: `BIG${i}`, salesValue: 1000, ...big }));
    }
    const result = buildPharmacyActions({ periods: periods({ [LATEST]: latestRows, [P1]: priorRows }) });
    assert.equal(result.stopped.length, 200, "the whole-result list is capped at ACTION_LIST_LIMIT");
    assert.ok(!result.stopped.some((item) => item.name === "Pharmacy SMALL"), "SMALL's tiny average sorts past the global cap, out of the whole list");
    assert.equal(result.byArea.CA1.counts.stopped, 1, "CA1's tile count still finds SMALL");
    assert.deepEqual(result.byArea.CA1.stopped.map((item) => item.name), ["Pharmacy SMALL"], "CA1's own LIST still shows SMALL — capped per area, not filtered out of the global 200");
  }

  // ── STOPPED ────────────────────────────────────────────────────────────────
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "ACTIVE", salesValue: 500 })],
        [P1]: [row({ clientCode: "ACTIVE", salesValue: 500 })],
        [P2]: [row({ clientCode: "GONE", salesValue: 900 }), row({ clientCode: "ACTIVE", salesValue: 500 })],
        [P3]: [row({ clientCode: "ACTIVE", salesValue: 500 })],
      }),
    });
    assert.deepEqual(result.stopped.map((item) => item.name), ["Pharmacy GONE"], "bought in one of the 3 prior closings, nothing in the latest = stopped");
    assert.equal(result.stopped[0].priorAverage, 300, "the average counts the months it did not buy as zeros");
    assert.equal(result.stopped[0].lastBoughtPeriod, P2);
    assert.equal(result.valueAtStake.stopped, 300);
    assert.equal(result.latestPeriod, LATEST);
    assert.deepEqual(result.priorPeriods, [P1, P2, P3]);
    assert.equal(result.historyComplete, true);
  }

  // A closing older than the look-back is outside the rule: bought 4 closings ago only is not "stopped".
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "A", salesValue: 1 })],
        [P1]: [row({ clientCode: "A", salesValue: 1 })],
        [P2]: [row({ clientCode: "A", salesValue: 1 })],
        [P3]: [row({ clientCode: "A", salesValue: 1 })],
        "2026-04": [row({ clientCode: "OLD", salesValue: 5000 })],
      }),
    });
    assert.equal(result.stopped.length, 0, "only the 3 closings before the latest are looked back over");
  }

  // ── DROPPING: at or beyond 30% below the 3-closing average ─────────────────
  {
    const history = (code: string) => [P1, P2, P3].map((period) => [period, row({ clientCode: code, salesValue: 1000 })] as const);
    const byPeriod: Record<string, PharmacyActionRow[]> = { [LATEST]: [], [P1]: [], [P2]: [], [P3]: [] };
    for (const code of ["AT70", "AT71", "HALF"]) for (const [period, entry] of history(code)) byPeriod[period].push(entry);
    byPeriod[LATEST].push(row({ clientCode: "AT70", salesValue: 700 }));
    byPeriod[LATEST].push(row({ clientCode: "AT71", salesValue: 701 }));
    byPeriod[LATEST].push(row({ clientCode: "HALF", salesValue: 500 }));
    const result = buildPharmacyActions({ periods: periods(byPeriod) });
    assert.deepEqual(
      result.dropping.map((item) => item.name),
      ["Pharmacy HALF", "Pharmacy AT70"],
      "exactly 30% below is dropping, 29.9% is not; the biggest money gap is listed first",
    );
    assert.equal(Math.round((result.dropping[0].change ?? 0) * 100), -50);
    assert.equal(result.valueAtStake.dropping, 800);
  }

  // ── NEW ────────────────────────────────────────────────────────────────────
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "FRESH", salesValue: 250 }), row({ clientCode: "BACK", salesValue: 100 })],
        [P1]: [],
        [P2]: [],
        [P3]: [row({ clientCode: "BACK", salesValue: 100 })],
      }),
    });
    assert.deepEqual(result.newPharmacies.map((item) => item.name), ["Pharmacy FRESH"], "bought in the latest and none of the 3 before = new");
  }

  // With no earlier closing published, nothing can be stopped, dropping or new.
  {
    const result = buildPharmacyActions({ periods: periods({ [LATEST]: [row({ clientCode: "A", salesValue: 10 })] }) });
    assert.equal(result.newPharmacies.length, 0);
    assert.equal(result.historyComplete, false);
    assert.equal(result.top.length, 1, "the top list still works on a single closing");
  }

  // ── What is NOT a pharmacy ─────────────────────────────────────────────────
  {
    const mainStores = row({ clientCode: "", clientName: "Main Stores", distributorCode: "", salesValue: 400 });
    const qema = row({ clientCode: "W1", distributorCode: "QM", salesValue: 900 });
    const noCode = row({ clientCode: "", clientName: "Walk-in", salesValue: 30 });
    const shareA = row({ clientCode: "STORE", distributorCode: "UPA", salesValue: 200, areaCode: "CA1", sheetAreaCode: "CA1" });
    const shareB = row({ clientCode: "STORE", distributorCode: "UPA", salesValue: 200, areaCode: "CA2", sheetAreaCode: "CA2" });
    const fractional = row({ clientCode: "SOLO", distributorCode: "UPA", salesValue: 55, effectiveUnits: 3.25 });
    const registry = row({ clientCode: "EZ", distributorCode: "EZ", salesValue: 70, evenSplitApplied: true });
    const real = row({ clientCode: "REAL", salesValue: 1000 });
    const latest = [mainStores, qema, noCode, shareA, shareB, fractional, registry, real];
    const shared = findSharedCustomerKeys([{ period: LATEST, rows: latest }]);

    assert.equal(classifyRowKind(mainStores, shared), "mainStores");
    assert.equal(classifyRowKind(qema, shared), "mainStores", "El Qema's real rows (Super Admin) are the same warehouse money as Main Stores");
    assert.equal(classifyRowKind(noCode, shared), "noCode");
    assert.equal(classifyRowKind(shareA, shared), "wholesalerShare", "one customer in two closing areas in one month is a city-split share");
    assert.equal(classifyRowKind(fractional, shared), "wholesalerShare", "fractional units are what a split share looks like from one area");
    assert.equal(classifyRowKind(registry, shared), "wholesalerShare", "the even-split registry's customers are shared by the database");
    assert.equal(classifyRowKind(real, shared), "pharmacy");

    const result = buildPharmacyActions({ periods: periods({ [LATEST]: latest }) });
    assert.deepEqual(result.top.map((item) => item.name), ["Pharmacy REAL"], "only a real pharmacy reaches a list");
    assert.equal(result.latestTotals.total, 2855, "every row still counts toward the latest total");
    assert.equal(result.latestTotals.pharmacies, 1000);
    assert.equal(result.latestTotals.mainStores, 1300);
    assert.equal(result.latestTotals.wholesalerShares, 525);
    assert.equal(result.latestTotals.noCustomerCode, 30);
    assert.equal(
      result.latestTotals.pharmacies + result.latestTotals.mainStores + result.latestTotals.wholesalerShares + result.latestTotals.noCustomerCode,
      result.latestTotals.total,
      "the split ties back to the whole closing",
    );
    assert.equal(result.top[0].share, 1);
  }

  // A wholesaler shared in an EARLIER month is a wholesaler in every month, so its absence from the
  // latest is not a "stopped pharmacy".
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "KEEP", salesValue: 10 })],
        [P1]: [
          row({ clientCode: "STORE", distributorCode: "UPA", salesValue: 300, areaCode: "CA1", sheetAreaCode: "CA1" }),
          row({ clientCode: "STORE", distributorCode: "UPA", salesValue: 300, areaCode: "CA2", sheetAreaCode: "CA2" }),
          row({ clientCode: "KEEP", salesValue: 10 }),
        ],
      }),
    });
    assert.equal(result.stopped.length, 0, "a city-split wholesaler never lands on the stopped list");
  }

  // ── A LINKED PHARMACY IS COUNTED ONCE (owner, 28 Dec 2026: "Count it once") ─────────────────
  // It bought through Pharma Overseas until last month and through Ibn Sina now: it used to be stopped
  // under one code and new under the other.
  {
    const shopOf = new Map([["PS|7", "shop-1"], ["IS-S|9", "shop-1"]]);
    const moved = {
      [LATEST]: [row({ clientCode: "9", distributorCode: "IS-S", salesValue: 170, clientName: "Now Name", effectiveUnits: 1 }), row({ clientCode: "KEEP", salesValue: 10 })],
      [P1]: [row({ clientCode: "7", distributorCode: "PS", salesValue: 180, clientName: "Old Name", effectiveUnits: 3 }), row({ clientCode: "KEEP", salesValue: 10 }), row({ clientCode: "GONE", salesValue: 20 })],
    };
    const apart = buildPharmacyActions({ periods: periods(moved) });
    assert.deepEqual(apart.stopped.map((item) => item.name), ["Old Name", "Pharmacy GONE"], "with no link, each account stands alone");
    assert.deepEqual(apart.newPharmacies.map((item) => item.name), ["Now Name"]);

    const once = buildPharmacyActions({ periods: periods(moved), shopOf, listLimit: Number.POSITIVE_INFINITY, includeHistory: true });
    assert.deepEqual(once.stopped.map((item) => item.name), ["Pharmacy GONE"], "bought through a linked distributor = not stopped");
    assert.deepEqual(once.newPharmacies, [], "and not a new buyer either");
    assert.equal(once.counts.activePharmacies, 2, "one pharmacy, counted once");
    assert.equal(once.latestTotals.pharmacies, apart.latestTotals.pharmacies, "no money is added or lost");
    const one = once.top.find((item) => item.name === "Now Name");
    assert.ok(one, "the newest account names it");
    assert.deepEqual(one.history?.slice(0, 2), [{ period: LATEST, value: 170 }, { period: P1, value: 180 }], "both accounts' months in one row");
    assert.deepEqual(one.productHistory?.[0]?.months.slice(0, 2).map((month) => month.units), [1, 3], "units of the SAME product only");
    const names = new Map([["PS", "Pharma Overseas"], ["IS-S", "Ibn Sina"]]);
    const sheet = pharmacyActionSheetRows({ items: [one], periods: [LATEST, P1], peopleByArea: new Map(), distributorNameOf: (code) => names.get(code) ?? "" });
    assert.equal(sheet[0].distributor, "Ibn Sina, Pharma Overseas", "the sheet names every distributor it bought through");
  }

  // Linked accounts whose sum fell 30% are one dropping pharmacy; linked accounts that all went quiet are one stopped.
  {
    const shopOf = new Map([["PS|7", "s1"], ["IS-S|9", "s1"], ["PS|8", "s2"], ["IS-S|10", "s2"]]);
    const result = buildPharmacyActions({
      lookback: 1,
      shopOf,
      periods: periods({
        [LATEST]: [row({ clientCode: "9", distributorCode: "IS-S", salesValue: 100 })],
        [P1]: [
          row({ clientCode: "7", distributorCode: "PS", salesValue: 100 }),
          row({ clientCode: "9", distributorCode: "IS-S", salesValue: 100 }),
          row({ clientCode: "8", distributorCode: "PS", salesValue: 30 }),
          row({ clientCode: "10", distributorCode: "IS-S", salesValue: 30 }),
        ],
      }),
    });
    assert.deepEqual(result.dropping.map((item) => [item.priorAverage, item.latestValue]), [[200, 100]], "200 before, 100 now");
    assert.deepEqual(result.stopped.map((item) => item.priorAverage), [60], "stopped at every distributor is listed once");
  }

  // Across two areas each area keeps its own money, and the pharmacy is still not stopped, even for a viewer who
  // sees only the area it left.
  {
    const cairo2 = { areaCode: "CA2", sheetAreaCode: "CA2", areaName: "Cairo 2", sheetAreaName: "Cairo 2" };
    const shopOf = new Map([["PS|7", "s1"], ["IS-S|9", "s1"]]);
    const was = row({ clientCode: "7", distributorCode: "PS", salesValue: 100 });
    const now = row({ clientCode: "9", distributorCode: "IS-S", salesValue: 100, ...cairo2 });
    const both = buildPharmacyActions({ periods: periods({ [LATEST]: [now], [P1]: [was] }), shopOf });
    assert.equal(both.counts.stopped, 0);
    assert.equal(both.counts.newPharmacies, 0);
    assert.equal(both.byArea.CA2.latestTotals.pharmacies, 100, "the money stays in the area the closing booked it to");
    const rep = buildPharmacyActions({ shopOf, periods: [{ period: LATEST, rows: [], widerRows: [now] }, { period: P1, rows: [was], widerRows: [was] }] });
    assert.equal(rep.counts.stopped, 0, "the rows outside his areas say it still buys");
    assert.equal(rep.latestTotals.total, 0, "and add nothing to his figures");
    assert.equal(rep.counts.activePharmacies, 0, "nor a pharmacy to his lists");
  }

  // Which accounts are one pharmacy: the records Potential vs sales reads, never a rule of this page's own.
  {
    const account = (key: string, distributorCode: string, codeKey: string) =>
      ({ customerId: key, pharmacyKey: key, pharmacyName: key, waiting: false, pairs: [{ distributorCode, codeKey, brickId: null }] });
    const code = (distributorCode: string, customerCode: string) => ({ distributorCode, customerCode, brickId: "B1", name: "الاوقاف", address: null, brickName: null });
    const links = [account("PS|0007", "PS", "7"), account("IS|9", "IS", "9"), account("PS|11", "PS", "11")];
    const groups = [{ kind: "register" as const, id: "1", codes: [code("PS", "0007"), code("IS", "9")] }];
    const linked = linkedPharmaciesOf(links, groups);
    assert.deepEqual([...linked.keys()].sort(), ["IS|9", "PS|0007"], "an account nothing links stands alone");
    assert.equal(linked.get("IS|9"), linked.get("PS|0007"));
    assert.equal(linkedPharmaciesOf(links, []).size, 0);
    const loader = readFileSync(new URL("../src/lib/sales/sos-pharmacy-actions-loader.ts", import.meta.url), "utf8");
    assert.ok(loader.includes("shopOf: await loadLinkedPharmacies("), "the lists are built with the links");
  }

  // The same code at two distributors is two pharmacies.
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "100", distributorCode: "IBN", salesValue: 5 })],
        [P1]: [row({ clientCode: "100", distributorCode: "SOF", salesValue: 5 }), row({ clientCode: "100", distributorCode: "IBN", salesValue: 5 })],
      }),
    });
    assert.equal(result.stopped.length, 1, "a pharmacy is keyed by distributor AND customer code");
  }

  // ── Cross-sell gaps ────────────────────────────────────────────────────────
  {
    const latest: PharmacyActionRow[] = [];
    // Five pharmacies buy P1; four also buy P2 → both are core (≥40%). P3 has one buyer → not core.
    for (const code of ["A", "B", "C", "D", "E"]) latest.push(row({ clientCode: code, salesValue: 100, productCode: "P1", productName: "Alpha" }));
    for (const code of ["A", "B", "C", "D"]) latest.push(row({ clientCode: code, salesValue: 100, productCode: "P2", productName: "Beta" }));
    latest.push(row({ clientCode: "A", salesValue: 100, productCode: "P3", productName: "Gamma" }));
    const result = buildPharmacyActions({ periods: periods({ [LATEST]: latest }) });
    assert.deepEqual(result.coreProducts.map((product) => product.name), ["Alpha", "Beta"]);
    assert.deepEqual(result.crossSell.map((item) => item.name), ["Pharmacy E"], "E buys Alpha but never Beta");
    assert.deepEqual(result.crossSell[0].missingProducts.map((product) => product.name), ["Beta"]);
  }

  // A product bought earlier in the window is not a gap.
  {
    const latest: PharmacyActionRow[] = [];
    for (const code of ["A", "B", "C", "D", "E"]) {
      latest.push(row({ clientCode: code, salesValue: 100, productCode: "P1", productName: "Alpha" }));
      if (code !== "E") latest.push(row({ clientCode: code, salesValue: 100, productCode: "P2", productName: "Beta" }));
    }
    const result = buildPharmacyActions({
      periods: periods({ [LATEST]: latest, [P1]: [row({ clientCode: "E", salesValue: 50, productCode: "P2", productName: "Beta" })] }),
    });
    assert.equal(result.crossSell.length, 0, "E bought Beta last month, so it is not a gap");
  }

  // ── Untapped bricks ────────────────────────────────────────────────────────
  {
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [row({ clientCode: "A", salesValue: 100, brickId: "B1" })],
        [P2]: [row({ clientCode: "B", salesValue: 100, brickId: "B2" })],
        // A Main Stores share on brick B3 is not a pharmacy buying there.
        [P1]: [row({ clientCode: "", clientName: "Main Stores", distributorCode: "", salesValue: 100, brickId: "B3" })],
      }),
      brickUniverse: [
        { brickId: "B1", brickName: "One", areaCode: "CA1", areaName: "Cairo 1" },
        { brickId: "B2", brickName: "Two", areaCode: "CA1", areaName: "Cairo 1" },
        { brickId: "B3", brickName: "Three", areaCode: "CA1", areaName: "Cairo 1" },
        { brickId: "B4", brickName: "Four", areaCode: "CA1", areaName: "Cairo 1" },
      ],
    });
    assert.deepEqual(result.untappedBricks.map((brick) => brick.brickName), ["Four", "Three"], "no pharmacy bought in the brick across the whole window");
    assert.deepEqual(result.areas, [{ code: "CA1", name: "Cairo 1" }]);
  }

  // ── Value only: no unit total is ever produced ─────────────────────────────
  {
    const result = buildPharmacyActions({ periods: periods({ [LATEST]: [row({ clientCode: "A", salesValue: 100 })] }) });
    const serialized = JSON.stringify(result);
    assert.ok(!/units/i.test(serialized), "the action lists carry EGP only — units of different products are never added");
  }

  // ── Direct orders are pharmacies to chase, like any distributor customer ───
  {
    const direct = (overrides: Partial<PharmacyActionRow> & { clientCode: string; salesValue: number }) =>
      row({ distributorCode: "DirectReq", isDirect: true, ...overrides });
    const result = buildPharmacyActions({
      periods: periods({
        [LATEST]: [direct({ clientCode: "DOP-000053", salesValue: 3450, effectiveUnits: 2.5 }), direct({ clientCode: "DOP-000054", salesValue: 100 })],
        [P1]: [direct({ clientCode: "DOP-000077", salesValue: 800 }), direct({ clientCode: "DOP-000054", salesValue: 500 })],
      }),
    });
    assert.deepEqual(result.newPharmacies.map((item) => item.key), ["DIRECTREQ|DOP-000053"], "a direct-order pharmacy counts as new");
    assert.equal(result.newPharmacies[0].isDirect, true, "the item says it is a direct order");
    assert.deepEqual(result.stopped.map((item) => item.key), ["DIRECTREQ|DOP-000077"], "a direct-order pharmacy counts as stopped");
    assert.deepEqual(result.dropping.map((item) => item.key), ["DIRECTREQ|DOP-000054"], "a direct-order pharmacy counts as dropping");
    assert.equal(result.latestTotals.pharmacies, 3550, "a direct order is never mistaken for a wholesaler's split share");
    assert.equal(result.latestTotals.wholesalerShares, 0);
    assert.equal(buildPharmacyActions({ periods: periods({ [LATEST]: [row({ clientCode: "A", salesValue: 100 })] }) }).top[0].isDirect, false);
  }

  // ── Month pace (weekly, approximate — never an official number) ────────────
  {
    const pace = buildMonthPace({
      period: "2026-09",
      dayOfMonth: 15,
      daysInMonth: 30,
      targets: [
        { areaCode: "CA1", targetValue: 1000 },
        { areaCode: "ca2", targetValue: 600 },
        { areaCode: "CA2", targetValue: 400 },
      ],
      weekly: [
        { areaCode: "CA1", areaName: "Cairo 1", value: 600, allocatedValue: 300 },
        { areaCode: "CA2", areaName: "Cairo 2", value: 200, allocatedValue: 0 },
        { areaCode: "CA3", areaName: "Cairo 3", value: 50, allocatedValue: 0 },
      ],
    });
    assert.deepEqual(pace.rows.map((entry) => entry.areaName), ["Cairo 2", "Cairo 1", "Cairo 3"], "furthest behind first; no-target areas last");
    const cairo2 = pace.rows[0];
    assert.equal(cairo2.targetValue, 1000, "one area's product targets add up by VALUE");
    assert.equal(cairo2.expectedByToday, 500, "halfway through the month, half the target is expected");
    assert.equal(cairo2.onPace, false);
    assert.equal(pace.rows[1].onPace, true);
    assert.equal(pace.rows[2].targetValue, null, "weekly sales with no target are shown, never measured");
    assert.equal(pace.rows[2].progress, null);
    assert.equal(pace.totals.targetValue, 2000);
    assert.equal(pace.totals.weeklyValue, 850);
    assert.equal(pace.totals.expectedByToday, 1000);
    assert.equal(Math.round((pace.allocatedShare ?? 0) * 1000), 353, "the branch-name allocated part is reported");
    assert.ok(!/units/i.test(JSON.stringify(pace)), "the pace strip is value only");

    // DIRECT ORDERS (owner 2026-09-14: "make the directreq also counts in it"). Booked orders count in
    // progress beside the weekly value; an area selling only through direct orders is not "behind".
    const withDirect = buildMonthPace({
      period: "2026-09",
      dayOfMonth: 15,
      daysInMonth: 30,
      targets: [
        { areaCode: "CA1", targetValue: 1000 },
        { areaCode: "CA4", targetValue: 1000 },
      ],
      weekly: [{ areaCode: "CA1", areaName: "Cairo 1", value: 300, allocatedValue: 0 }],
      direct: [
        { areaCode: "CA1", value: 250 },
        { areaCode: "ca4", value: 400 },
        { areaCode: "CA4", value: 200 },
        { areaCode: "", value: 999 },
      ],
    });
    const ca1 = withDirect.rows.find((entry) => entry.areaCode === "CA1");
    const ca4 = withDirect.rows.find((entry) => entry.areaCode === "CA4");
    assert.equal(ca1?.directValue, 250);
    assert.equal(ca1?.soFarValue, 550, "weekly and direct orders add up by VALUE");
    assert.equal(ca1?.onPace, true, "direct orders lift an area over the expected-by-today line");
    assert.equal(ca4?.weeklyValue, 0);
    assert.equal(ca4?.soFarValue, 600, "an area with direct orders only is still measured");
    assert.equal(ca4?.progress, 0.6);
    assert.equal(withDirect.totals.directValue, 850, "a direct row with no area is never placed");
    assert.equal(withDirect.totals.soFarValue, 1150);
    assert.equal(withDirect.totals.progress, 0.575);
    assert.equal(withDirect.hasDirectOrders, true);

    const weeklyHoldsDirect = buildMonthPace({
      period: "2026-07",
      dayOfMonth: 15,
      daysInMonth: 31,
      targets: [{ areaCode: "CA1", targetValue: 1000 }],
      weekly: [{ areaCode: "CA1", value: 300, allocatedValue: 0 }],
      direct: [{ areaCode: "CA1", value: 250 }],
      directInWeekly: true,
    });
    assert.equal(weeklyHoldsDirect.totals.soFarValue, 300, "a weekly upload that already carries Direct never counts it twice");
    assert.equal(weeklyHoldsDirect.hasDirectOrders, false);

    const empty = buildMonthPace({ period: "2026-09", dayOfMonth: 2, daysInMonth: 30, targets: [], weekly: [] });
    assert.equal(empty.hasTargets, false);
    assert.equal(empty.hasWeeklyData, false);
    assert.equal(empty.totals.progress, null);
  }
}
