import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { isBulkAllocatedRow } from "../src/lib/sales/bulk-allocation-channel.ts";
import { buildBulkAllocation, epdaUnitsLanded, type BulkAllocationRow } from "../src/lib/sales/closing-bulk-allocation.ts";
import { applyCreditedAreaView, EPDA_SHARE_LABEL, isEpdaShareRow } from "../src/lib/sales/closing-main-stores.ts";
import { isStoreCustomerForPeriod } from "../src/lib/sales/customer-channel.ts";
import {
  EPDA_OWNER_EXCEPTION_CLIENT_NAME,
  EPDA_OWNER_EXCEPTIONS,
  epdaOwnerExceptionFor,
  epdaOwnerExceptionLines,
  isEpdaOwnerExceptionRow,
  withEpdaOwnerException,
} from "../src/lib/sales/epda-owner-exception.ts";
import { computeBrickCoverage } from "../src/lib/sales/import-coverage.ts";
import type { assertNotADuplicateUpload } from "../src/lib/sales/import-duplicate-guard.ts";
import { applyEpdaBonusDeduction } from "../src/lib/sales/import-epda-bonus-deduction.ts";
import { applyImportStoreRules, type PeriodLockReader } from "../src/lib/sales/import-store-rules.ts";
import { productPeriodPricesFromRows } from "../src/lib/sales/product-period-price.ts";
import { classifyRowKind, type PharmacyActionRow } from "../src/lib/sales/sos-pharmacy-actions.ts";
import { areaProductKey, isSplitEligible } from "../src/lib/sales/store-sales-city-split.ts";

// ─────────────────────────────────────────────────────────────────────────────
// THE OWNER'S EPDA FLAT ADDITIONS (epda-owner-exception.ts; owner, 2026-12-04).
//
// "add 1400 Saginkgo flat w 1200 royafloxacin flat onbly novemeber as exception" — then, by multiple
// choice, "Equal per rep area" counted in full on top of EPDA's own boxes, and "Equal per rep": 38 equal
// shares, the Suez and Ismailia rep's one share divided between his two areas. This file pins:
//   1. the split: 1,400 and 1,200 whole boxes over 38 seats, EGP 311,568 at November's prices;
//   2. it reaches EPDA-BULK's November and nothing else;
//   3. the one import door adds the rows on both writers, after the deduction, and the duplicate check
//      compares them only in the month that carries them;
//   4. rule 2 neither moves nor weighs them, the EPDA tab and a viewer's rows keep them where they stand;
//   5. they read as EPDA share rows — no customer code, "EPDA share" for a name — so the exported Details
//      sheet prints no made-up code, no customer list ranks them, no rep's action list calls them a
//      pharmacy, the rep ranking never carves them as a store, and the brick coverage never counts them;
//   6. only the import door adds them.
// ─────────────────────────────────────────────────────────────────────────────

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PERIOD = "2026-11";
const BULK = "EP-BK";
const LINE = "Anti Infective";

const prices = productPeriodPricesFromRows(
  [
    { productCode: "SA001", factoryPrice: 111.15 },
    { productCode: "RO001", factoryPrice: 60.7 },
  ],
  [{ productCode: "SA001", effectivePeriod: "2026-10", factoryPrice: 170.52 }],
);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const money = (value: number) => Math.round(value * 100) / 100;

function testTheSplit() {
  const exception = epdaOwnerExceptionFor(BULK, PERIOD);
  assert.ok(exception, "EPDA-BULK's November carries the owner's exception");
  assert.equal(EPDA_OWNER_EXCEPTIONS.length, 1, "one month, one entry — a new one is his word for another month");
  assert.equal(exception.seats.length, 38, "38 Anti Infective rep seats");
  assert.equal(sum(exception.seats.map((seat) => seat.areas.length)), 39, "on 39 areas: one rep holds Suez and Ismailia");

  const lines = epdaOwnerExceptionLines(exception);
  const units = (product: string, where?: (line: (typeof lines)[number]) => boolean) =>
    sum(lines.filter((line) => line.productCode === product && (!where || where(line))).map((line) => line.qty));
  // HEADLINE: exactly the boxes he named, in whole boxes.
  assert.equal(units("SA001"), 1400, "1,400 Saginko");
  assert.equal(units("RO001"), 1200, "1,200 Royafloxacin");
  assert.ok(lines.every((line) => Number.isInteger(line.qty) && line.qty > 0), "whole boxes only");
  assert.ok(lines.every((line) => line.officialLine === LINE), "on Anti Infective");
  assert.equal(lines.length, 78, "one row per area and product");

  // Equal per rep: 36 or 37 Saginko, 31 or 32 Royafloxacin, and the extra boxes at opposite ends.
  const perSeat = (product: string) => exception.seats.map((seat) => units(product, (line) => line.seat === seat.seat));
  const saginko = perSeat("SA001");
  const royafloxacin = perSeat("RO001");
  assert.deepEqual(saginko, [...Array(32).fill(37), ...Array(6).fill(36)], "Saginko's 32 extra boxes go to the first 32 seats");
  assert.deepEqual(royafloxacin, [...Array(16).fill(31), ...Array(22).fill(32)], "Royafloxacin's 22 go to the last 22");
  assert.ok(saginko.every((value, index) => value + royafloxacin[index] >= 68), "no rep misses both extra boxes");

  // The rep with two areas: his one share, divided first area first.
  const at = (product: string, area: string) => units(product, (line) => line.areaCode === area);
  assert.deepEqual([at("SA001", "OT2"), at("SA001", "OT9")], [19, 18], "Suez and Ismailia share one Saginko share");
  assert.deepEqual([at("RO001", "OT2"), at("RO001", "OT9")], [16, 16], "and one Royafloxacin share");
  assert.equal(at("SA001", "AB1"), 37, "Alex East, first seat, takes an extra Saginko box");
  assert.equal(at("RO001", "UE9"), 32, "Beni Suef, last seat, takes an extra Royafloxacin box");
  assert.equal(lines.find((line) => line.areaCode === "UE9")?.regionName, "Giza", "Beni Suef wears its catalogue region, as EPDA's rows do");

  // And the money, at November's prices: 238,728.00 + 72,840.00.
  const rows = withEpdaOwnerException([templateRow()], BULK, PERIOD, prices.priceFor).slice(1);
  assert.equal(money(sum(rows.filter((row) => row.productCode === "SA001").map((row) => row.value))), 238728);
  assert.equal(money(sum(rows.filter((row) => row.productCode === "RO001").map((row) => row.value))), 72840);
  assert.equal(money(sum(rows.map((row) => row.value))), 311568, "EGP 311,568 added to Anti Infective's November");
}

function templateRow() {
  return {
    areaCode: "D21",
    clientCode: "P-1",
    clientName: "صيدلية النور",
    distributorCode: BULK,
    invoiceDate: PERIOD,
    invoiceDay: `${PERIOD}-14`,
    productCode: "SA001",
    qty: 100,
    value: 17052,
  };
}

function testItReachesEpdaBulkNovemberOnly() {
  for (const [distributor, period] of [
    ["EP-PHS", PERIOD],
    ["EP", PERIOD],
    [BULK, "2026-10"],
    [BULK, "2026-12"],
    [BULK, null],
  ] as const) {
    assert.equal(epdaOwnerExceptionFor(distributor, period), null, `${distributor} ${period} carries no exception`);
    const rows = [templateRow()];
    assert.equal(withEpdaOwnerException(rows, distributor, period, prices.priceFor), rows, `${distributor} ${period} is stored untouched`);
  }
  assert.ok(epdaOwnerExceptionFor(" ep-bk ", "2026-11-30"), "a day of the month and any spelling of the code reach it");
  assert.deepEqual(withEpdaOwnerException([], BULK, PERIOD, prices.priceFor), [], "an empty batch gets nothing");
  assert.throws(
    () => withEpdaOwnerException([templateRow()], BULK, PERIOD, () => null),
    /no price for SA001/,
    "an unpriced product refuses the batch rather than storing boxes worth nothing",
  );
}

type GuardInput = Parameters<typeof assertNotADuplicateUpload>[0];

const openMonth = {
  from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) }) }),
} as unknown as PeriodLockReader;

/** EPDA-BULK's November sheet: Saginko and Royafloxacin in two areas. */
const SHEET = [
  { productCode: "SA001", areaCode: "D21", qty: 100, value: 17052 },
  { productCode: "SA001", areaCode: "D21", qty: 40, value: 6820.8 },
  { productCode: "RO001", areaCode: "UE5", qty: 20, value: 1214 },
];

async function storeThroughBothWriters() {
  const seen: GuardInput[] = [];
  const seams = { lockReader: openMonth, loadPrices: async () => prices, assertNotADuplicate: async (input: GuardInput) => void seen.push(input) };
  // Monthly Import's rows carry the day in invoiceDate and the month in invoicePeriod.
  const monthlySheet = SHEET.map((line, index) => ({
    ...line,
    blockCode: "B1",
    bonusQty: 0,
    brickId: "B-1",
    clientCode: `P-${index}`,
    clientName: "صيدلية النور",
    discount: 0,
    distributorCode: BULK,
    invoiceDate: `${PERIOD}-14`,
    invoicePeriod: PERIOD,
    isDirect: false,
    rawRow: { sheet: index },
    rowNumber: index + 2,
    validationIssues: [] as string[],
    validationState: "valid",
  }));
  const monthly = await applyImportStoreRules(
    {
      period: PERIOD,
      distributorCode: BULK,
      fileName: "epda-bulk-november.xlsx",
      sheetRows: monthlySheet,
      countsAsSales: true,
      deductionMonthOf: (row) => row.invoicePeriod ?? PERIOD,
      priceMonthOf: (row) => row.invoicePeriod,
      priceDistributorOf: (row) => row.distributorCode,
      totalRows: monthlySheet.length,
      sheetTotals: { totalQty: 160, totalValue: 25086.8 },
    },
    seams,
  );
  // The Normalizer's rows carry the month in invoiceDate and the day in invoiceDay.
  const normalizerSheet = SHEET.map((line, index) => ({
    ...line,
    bonusQty: 0,
    brickId: "B-1",
    clientCode: `P-${index}`,
    clientName: "صيدلية النور",
    discount: 0,
    distributorCode: BULK,
    invoiceDate: PERIOD,
    invoiceDay: `${PERIOD}-14`,
    isDirect: false,
    rawRow: { sheet: index },
  }));
  const normalizer = await applyImportStoreRules(
    {
      period: PERIOD,
      distributorCode: BULK,
      fileName: "epda-bulk-november.xlsx",
      sheetRows: normalizerSheet,
      countsAsSales: true,
      deductionMonthOf: (row) => row.invoiceDate,
      priceMonthOf: (row) => row.invoiceDate,
      priceDistributorOf: () => BULK,
      totalRows: normalizerSheet.length,
    },
    seams,
  );
  return { monthly, monthlySheet, normalizer, normalizerSheet, seen };
}

async function testTheDoorAddsThemOnBothWriters() {
  const { monthly, monthlySheet, normalizer, normalizerSheet, seen } = await storeThroughBothWriters();

  for (const [name, stored, sheet] of [
    ["Monthly Import", monthly, monthlySheet],
    ["the Normalizer", normalizer, normalizerSheet],
  ] as const) {
    const added = stored.rows.slice(sheet.length) as Record<string, unknown>[];
    // HEADLINE: the sheet's rows are deducted exactly as before, and the flat rows follow them in full.
    assert.deepEqual(
      stored.rows.slice(0, sheet.length),
      applyEpdaBonusDeduction(sheet as never[], () => PERIOD),
      `${name}: the sheet's own rows take the 15% deduction, untouched by the addition`,
    );
    assert.equal(added.length, 78, `${name}: 78 flat rows added`);
    assert.ok(
      added.every((row) => isEpdaOwnerExceptionRow(row as { clientCode?: string | null; clientName?: string | null })),
      `${name}: every added row carries the owner's mark`,
    );
    assert.equal(sum(added.filter((row) => row.productCode === "SA001").map((row) => Number(row.qty))), 1400, `${name}: 1,400 Saginko, no 15% off`);
    assert.equal(sum(added.filter((row) => row.productCode === "RO001").map((row) => Number(row.qty))), 1200, `${name}: 1,200 Royafloxacin`);
    assert.equal(money(sum(added.map((row) => Number(row.value)))), 311568, `${name}: valued at November's prices`);
    assert.equal(
      stored.totalQty,
      sum(stored.rows.slice(0, sheet.length).map((row) => row.qty)) + 2600,
      `${name}: the batch total holds the deducted sheet plus 2,600 boxes`,
    );
    assert.equal(stored.deducted, true, `${name}: the stored rows differ from the sheet`);
    for (const row of added) {
      // NULL, never "": `phx_closing_customers` keeps `client_code is not null`, so a blank string would
      // put "EPDA share" in the Top 10 as a customer worth EGP 311,568.
      assert.equal(row.clientCode, null, `${name}: no customer code`);
      assert.equal(row.clientName, EPDA_SHARE_LABEL, `${name}: named as an EPDA share, as rule 2's own share rows are`);
      assert.equal(row.brickId, "", `${name}: no brick — the boxes are the area's, not a pharmacy's`);
      assert.equal(row.distributorCode, BULK, `${name}: on EPDA-BULK's own batch`);
      assert.equal(row.isDirect, false, `${name}: never a direct order`);
      assert.ok(Object.keys(sheet[0]).every((key) => key in row), `${name}: every field the writer's row carries`);
      assert.deepEqual(Object.keys(row).filter((key) => !(key in sheet[0])).sort(), ["officialLine", "productName"], `${name}: and only the line and product name besides`);
    }
  }
  // Each writer's own date fields: Monthly Import's day and month, the Normalizer's month and day.
  const monthlyAdded = monthly.rows.slice(monthlySheet.length)[0] as Record<string, unknown>;
  const normalizerAdded = normalizer.rows.slice(normalizerSheet.length)[0] as Record<string, unknown>;
  assert.deepEqual([monthlyAdded.invoiceDate, monthlyAdded.invoicePeriod], ["2026-11-30", PERIOD], "Monthly Import: the month's last day, and the month");
  assert.deepEqual([normalizerAdded.invoiceDate, normalizerAdded.invoiceDay], [PERIOD, "2026-11-30"], "the Normalizer: the month, and its last day");
  assert.equal(monthlyAdded.validationState, "valid");
  assert.equal(monthlyAdded.rowNumber, monthlySheet.length + 1, "numbered after the sheet's rows");

  // Both writers store the same flat rows.
  const flat = (rows: readonly { productCode: string; areaCode: string | null; qty: number; value: number }[], from: number) =>
    rows.slice(from).map(({ productCode, areaCode, qty, value }) => ({ productCode, areaCode, qty, value }));
  assert.deepEqual(flat(normalizer.rows, normalizerSheet.length), flat(monthly.rows, monthlySheet.length), "the same rows through either writer");

  // The duplicate check compares the addition only in the month that carries it.
  assert.equal(seen.length, 2);
  for (const input of seen) {
    assert.equal(input.totalQty, monthly.totalQty, "the check compares what is stored");
    assert.equal(input.totalQtyAt?.(PERIOD), monthly.totalQty, "stored in November, the file carries the 2,600 boxes");
    assert.equal(input.totalQtyAt?.("2026-10"), monthly.totalQty - 2600, "stored in October, it never did");
  }
}

function testRuleTwoLeavesThemAlone() {
  const row = (over: Partial<BulkAllocationRow>): BulkAllocationRow => ({
    areaCode: "D21",
    clientCode: "C-1",
    clientName: "صيدلية النور",
    distributorCode: "PS",
    effectiveUnits: 0,
    includedInClosing: true,
    isDirect: false,
    officialLine: LINE,
    productCode: "SA001",
    qty: 0,
    salesValue: 0,
    ...over,
  });
  const retail = (areaCode: string, productCode: string, qty: number) => row({ areaCode, effectiveUnits: qty, productCode, qty, salesValue: qty * 10 });
  const epda = (areaCode: string, productCode: string, qty: number) =>
    row({ areaCode, clientCode: "W-1", clientName: "مخزن الحجاز فارما", distributorCode: BULK, effectiveUnits: qty, productCode, qty, salesValue: qty * 30 });

  const exception = epdaOwnerExceptionFor(BULK, PERIOD);
  assert.ok(exception);
  // As the closing reads a stored row back: a NULL code is "" (monthly-closing-details.ts, `text`).
  const owner = epdaOwnerExceptionLines(exception).map((line) =>
    row({
      areaCode: line.areaCode,
      clientCode: line.clientCode ?? "",
      clientName: line.clientName,
      distributorCode: BULK,
      effectiveUnits: line.qty,
      productCode: line.productCode,
      qty: line.qty,
      salesValue: line.qty * 30,
    }),
  );
  const book = [retail("D21", "SA001", 90), retail("D15", "SA001", 10), epda("AB1", "SA001", 100), epda("AB1", "RO001", 10)];
  const without = buildBulkAllocation(book, PERIOD, LINE);
  const withThem = buildBulkAllocation([...book, ...owner], PERIOD, LINE);

  // HEADLINE: EPDA's own boxes spread exactly as if the additions were not there.
  assert.deepEqual(withThem.movements, without.movements, "the additions are neither moved nor a weight");
  assert.deepEqual([...withThem.net], [...without.net], "and the net is the same");
  assert.equal(withThem.movedQty, 100, "only EPDA's own 100 Saginko move");
  assert.ok(owner.every((added) => !isBulkAllocatedRow(added, PERIOD)), "an added row is never an allocated row");
  assert.equal(isBulkAllocatedRow(book[2], PERIOD), true, "EPDA's own Saginko still is");
  assert.ok(owner.every((added) => !isSplitEligible(added, PERIOD)), "nor does the city rule share it");

  // The EPDA tab: the spread where it landed, the additions where they stand — spread product or not.
  const landed = epdaUnitsLanded(withThem, PERIOD, [...book, ...owner]);
  const landedOf = (product: string) => sum([...landed].filter(([key]) => key.endsWith(`|${product}`)).map(([, units]) => units));
  assert.equal(landedOf("SA001"), 100 + 1400, "EPDA's 100 Saginko and the 1,400");
  assert.equal(landedOf("RO001"), 10 + 1200, "EPDA's 10 Royafloxacin, never spread, and the 1,200");
  assert.equal(landed.get(areaProductKey("D21", "SA001")), 90 + 37, "Dakahlia 1: its 90% of EPDA's and its flat 37");
  assert.equal(landed.get(areaProductKey("OT9", "RO001")), 16, "Ismailia: its half of the shared Royafloxacin share");

  // A viewer's rows keep every added row on its own area, at its own boxes, beside rule 2's own share
  // rows for EPDA's spread boxes — and both read "EPDA share", so his file names neither apart.
  const label = (code: string) => ({ areaName: `Area ${code}`, regionCode: "R1", regionName: "Region 1" });
  const viewed = applyCreditedAreaView([...book, ...owner] as never[], { areaLabelOf: label, line: LINE, period: PERIOD }) as BulkAllocationRow[];
  const shares = viewed.filter((added) => isEpdaShareRow(added));
  const spreadLegs = withThem.movements.filter((leg) => leg.inQty > 0).map((leg) => `${leg.areaCode}|${leg.productCode}|${leg.inQty}`);
  assert.equal(spreadLegs.length, 2, "EPDA's own Saginko lands on two areas");
  assert.deepEqual(
    shares.map((added) => `${added.areaCode}|${added.productCode}|${added.qty}`).sort(),
    [...owner.map((added) => `${added.areaCode}|${added.productCode}|${added.qty}`), ...spreadLegs].sort(),
    "every added row stays where it was stored, beside the spread, and no added row is dropped",
  );
  assert.equal(sum(shares.map((added) => added.qty)), 2600 + 100, "his 2,600 boxes and EPDA's 100 spread Saginko");
}

function testTheyReadAsEpdaShares() {
  assert.equal(EPDA_OWNER_EXCEPTION_CLIENT_NAME, EPDA_SHARE_LABEL, "the added rows carry rule 2's own share label");
  const exception = epdaOwnerExceptionFor(BULK, PERIOD);
  assert.ok(exception);
  // An added row as the closing reads it back: NULL code read as "", no brick, no address.
  const readBack = epdaOwnerExceptionLines(exception).map((line) => ({
    areaCode: line.areaCode,
    brickId: "",
    clientAddress: "",
    clientCode: "",
    clientName: line.clientName,
    distributorCode: BULK,
    isDirect: false,
    productCode: line.productCode,
    qty: line.qty,
  }));
  for (const row of readBack) {
    // HEADLINE: the engine data and the action list read it as the area's EPDA share, never a customer.
    assert.equal(isEpdaShareRow(row), true, "an EPDA share row, as the engine data keys it");
    assert.equal(classifyRowKind(row as unknown as PharmacyActionRow, new Set()), "wholesalerShare", "a share in a rep's action list, never a pharmacy");
    assert.equal(isEpdaOwnerExceptionRow(row), true, "and rule 2 still knows it");
  }
  assert.equal(
    isStoreCustomerForPeriod(EPDA_SHARE_LABEL, "", BULK, PERIOD, LINE),
    false,
    "never carved as a store, so the rep ranking leaves it in the distributor book where it stands",
  );

  // A real buyer is never mistaken for one: a pharmacy with a code, or one whose code is simply missing.
  assert.equal(isEpdaOwnerExceptionRow({ clientCode: "P-1", clientName: EPDA_SHARE_LABEL }), false, "a coded customer is a customer");
  assert.equal(isEpdaOwnerExceptionRow({ clientCode: null, clientName: "صيدلية النور" }), false, "an uncoded pharmacy is a pharmacy");
  assert.equal(isEpdaOwnerExceptionRow({ clientCode: null, clientName: null }), false, "an Office row is Office");

  // The import's brick coverage counts pharmacies missing a brick, never an area's share.
  const sheet = [{ brickId: "B-1", clientCode: "P-1", clientName: "صيدلية النور", isDirect: false, qty: 10 }];
  const coverage = computeBrickCoverage([...sheet, ...readBack.map((row) => ({ ...row, clientCode: null }))]);
  assert.equal(coverage.coveragePct, 100, "every pharmacy found its brick, so the batch reads 100%");
  assert.equal(coverage.rowsNeedingBrick, 1, "the 78 added rows need no brick");
  assert.deepEqual(coverage.unmappedCustomerCodes, [], "and none is listed as an unmapped customer");
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

/** Each call of `name(` outside comments, as `file:enclosing function`. */
function callersOf(name: string): string[] {
  const found: string[] = [];
  for (const file of [...sourceFiles("src"), ...sourceFiles("app")]) {
    const text = readFileSync(join(ROOT, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      const code = line.replace(/\/\/.*$/, "");
      if (!new RegExp(`(?<![\\w.])${name}\\(`).test(code)) return;
      if (new RegExp(`function ${name}\\(`).test(code)) return;
      let owner = "(top level)";
      for (let i = index; i >= 0; i -= 1) {
        const match = lines[i].match(/^export (?:async )?function (\w+)|^(?:async )?function (\w+)/);
        if (match) {
          owner = match[1] ?? match[2];
          break;
        }
      }
      found.push(`${relative(ROOT, join(ROOT, file)).replace(/\\/g, "/")}:${owner}`);
    });
  }
  return [...new Set(found)].sort();
}

function testOnlyTheDoorAddsThem() {
  assert.deepEqual(
    callersOf("withEpdaOwnerException"),
    ["src/lib/sales/import-store-rules.ts:applyImportStoreRules"],
    "the one import door adds the rows; nothing adds them at read time",
  );
}

export async function runEpdaOwnerExceptionTests() {
  testTheSplit();
  testItReachesEpdaBulkNovemberOnly();
  await testTheDoorAddsThemOnBothWriters();
  testRuleTwoLeavesThemAlone();
  testTheyReadAsEpdaShares();
  testOnlyTheDoorAddsThem();
}
