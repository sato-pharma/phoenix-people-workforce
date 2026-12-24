import assert from "node:assert/strict";
import {
  aggregatePublishedClosingSales,
  closingProducts,
  companyPublishedPeriods,
  managerLinkageByMonth,
  type LinkagePerson,
  type PublishedClosingSales,
} from "../src/lib/ceo/published-closing-sales.ts";
import { productOwnerOf } from "../src/lib/sales/product-owner.ts";
import type { SalesRecordInput } from "../src/lib/sales/types.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";

// Compile-time half of "no units on the overview": CI's typecheck refuses this file if any unit or
// quantity field is ever added to the result type. The runtime walk below is the half this runner sees.
type KeysDeep<T> = T extends Array<infer U> ? KeysDeep<U> : T extends object ? { [K in keyof T]: K | KeysDeep<T[K]> }[keyof T] : never;
type UnitLikeKey = Extract<KeysDeep<PublishedClosingSales>, `${string}${"unit" | "Unit" | "qty" | "Qty" | "quantity" | "Quantity"}${string}`>;
const noUnitKeyOnTheType: [UnitLikeKey] extends [never] ? true : false = true;

function row(partial: Partial<AchievementRow> & Pick<AchievementRow, "period" | "lineCode" | "actualValue">): AchievementRow {
  return {
    regionCode: "CA",
    areaCode: "CA1",
    areaState: null,
    isOther: false,
    repSeatId: null,
    repHrId: null,
    dmSeatId: null,
    dmHrId: null,
    productCode: "P001",
    actualUnits: 10,
    targetUnits: null,
    targetValue: null,
    achievementValue: null,
    achievementUnits: null,
    hasTarget: false,
    hasActual: true,
    ...partial,
  };
}

function keysDeep(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((item) => keysDeep(item, out));
  else if (value && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      out.push(key);
      keysDeep(inner, out);
    }
  }
  return out;
}

const NOW = new Date("2026-11-27T10:00:00Z");
const keysFor = (lines: string[], periods: string[]) => new Set(lines.flatMap((line) => periods.map((period) => `${line}|${period}`)));

function person(hrId: string, line: string, extra: Partial<LinkagePerson> = {}): LinkagePerson {
  return {
    hr_id: hrId, crm_id: null, crm_username: null, display_name: hrId, full_name: hrId,
    job_title: "District Sales Manager", line, manager_hr_id: null, position_title: null,
    region: null, area: null, employment_status: "active", hire_date: "2025-01-01", last_working_date: null,
    ...extra,
  };
}

function named(managerHrId: string, line: string, periods: string[]): SalesRecordInput[] {
  return periods.map((period) => ({ managerHrId, employeeHrId: null, employeeLookupKey: null, employeeName: null, line, period }) as unknown as SalesRecordInput);
}

// THE SALES LINKAGE BAR JUDGES A MANAGER BY HIS OWN MONTHS (owner, 18 Dec 2026, "Fix the linkage bar").
// Against today's staff list, every district manager who resigned after his months read "not linked":
// on production all five of the bar's misses were exactly that. Each case below is a real shape.
function testManagerLinkageByMonth() {
  const people = [
    // Left on the last day of November, named July to November: every month is his.
    person("B-117", "CNS", { employment_status: "resigned", last_working_date: "2026-11-30" }),
    // Left on 23 November and named for November: the closing would have credited a month he did not finish.
    person("B-76", "Anti Infective", { employment_status: "resigned", last_working_date: "2026-11-23" }),
    // Hired 1 November, named from July: today's holder inherits the seat's history (arm 1), by design.
    person("AI-0030", "Anti Infective", { hire_date: "2026-11-01" }),
    // A district manager of another line.
    person("PD-9001", "Pedia"),
    // A rep, not a district manager.
    person("CN-0013", "CNS", { job_title: "Medical Representative" }),
    // A national sales manager is not counted at all, as in summarizeSalesLinkage.
    person("NSM-1", "CNS", { job_title: "National Sales Manager" }),
  ];
  const records = [
    ...named("B-117", "CNS", ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]),
    ...named("b-76", "Anti Infective", ["2026-10", "2026-11"]),
    ...named("AI-0030", "Anti Infective", ["2026-07", "2026-11"]),
    ...named("PD-9001", "CNS", ["2026-10"]),
    ...named("CN-0013", "CNS", ["2026-10"]),
    ...named("NSM-1", "CNS", ["2026-10"]),
    ...named("ZZ-404", "CNS", ["2026-10"]),
  ];
  assert.deepEqual(
    managerLinkageByMonth(records, people),
    { linked: 2, total: 6, notLinked: ["B-76", "CN-0013", "PD-9001", "ZZ-404"] },
  );

  // The same leaver named only for the months he finished is linked.
  assert.equal(managerLinkageByMonth(named("B-76", "Anti Infective", ["2026-07", "2026-10"]), people).linked, 1);
  // A last working day still ahead counts as still here.
  const leaving = [person("B-9", "CNS", { last_working_date: "2026-12-31" })];
  assert.equal(managerLinkageByMonth(named("B-9", "CNS", ["2026-07"]), leaving).linked, 1);
  // Against today's staff list alone (the old reading) the leaver who finished his months would fail.
  assert.equal(managerLinkageByMonth(named("B-117", "CNS", ["2026-11"]), people.filter((p) => !p.last_working_date)).linked, 0);
  assert.deepEqual(managerLinkageByMonth([], people), { linked: 0, total: 0, notLinked: [] });
}

/**
 * Sato's own products and the outsource ones, apart (owner, 24 Dec 2026). Whose a product is comes from the product
 * master's source, never from the line, because Pedia sells both; and the sides always add up to the closing.
 */
function testSides() {
  assert.deepEqual(
    ["Sato", "Marcyl", "Marcyrl", " lacto ", "pre_launch", "system", "", null].map(productOwnerOf),
    ["sato", "outsource", "outsource", "outsource", null, null, null, null],
    "a source that names neither is nobody's, never a side by default",
  );
  const products = closingProducts([
    { family: "Tebofortin", product_code: "te001", source: "Marcyl" },
    { family: "Tebofortin", product_code: "TE002", source: "Marcyl" },
    { family: "Lacto Advanced", product_code: "LA001", source: "Lacto" },
    { family: "Guamusin", product_code: "GU001", source: "Sato" },
    { family: "Saginko", product_code: "SA001", source: "Sato" },
    { family: "Tigogrow", product_code: "TG001", source: "pre_launch" },
  ]);
  const month = { hasTarget: true, period: "2026-10" };
  const rows = [
    row({ ...month, lineCode: "cns", regionCode: "D1", productCode: "TE001", actualValue: 600, targetValue: 700 }),
    row({ ...month, lineCode: "cns", regionCode: "D1", productCode: "TE002", actualValue: 100, targetValue: 200 }),
    row({ ...month, lineCode: "pedia", regionCode: "D1", productCode: "LA001", actualValue: 90, targetValue: 400 }),
    row({ ...month, lineCode: "pedia", regionCode: "D1", productCode: "GU001", actualValue: 30, targetValue: 600 }),
    row({ ...month, lineCode: "pedia", regionCode: "D3", productCode: "TG001", actualValue: 5 }),
    row({ ...month, lineCode: "anti_infective", regionCode: "D3", productCode: "SA001", actualValue: 70, targetValue: 100 }),
    row({ period: "2026-08", lineCode: "anti_infective", productCode: "SA001", actualValue: 11, targetValue: 22, hasTarget: true }),
    row({ ...month, lineCode: null, productCode: "SA001", actualValue: 1_000_000 }),
  ];
  const publishedKeys = new Set(keysFor(["cns", "pedia", "anti_infective"], ["2026-08", "2026-10"]));
  const result = aggregatePublishedClosingSales({ rows, products, publishedKeys, now: NOW });
  assert.ok(result?.bySide);
  const [sato, outsource, neither] = result.bySide;
  assert.deepEqual(result.bySide.map((side) => side.owner), ["sato", "outsource", null]);
  assert.deepEqual([sato.value, sato.target, outsource.value, outsource.target, neither.value], [100, 700, 790, 1300, 5], "Pedia is on both sides, and Head Office is on none");
  assert.equal(result.bySide.reduce((sum, side) => sum + side.value, 0), result.totalValue, "the sides add up to the closing");
  assert.deepEqual(sato.products, [{ name: "Saginkgo", target: 100, value: 70 }, { name: "Guamusin", target: 600, value: 30 }], "best seller first whatever the target, as the packs spell them");
  assert.deepEqual(outsource.products.map((one) => [one.name, one.value]), [["Tebofortin", 700], ["Lacto Advanced", 90]], "a family is one row by value, its packs never counted");
  assert.deepEqual(sato.monthly, [{ period: "2026-08", target: 22, value: 11 }, { period: "2026-10", target: 700, value: 100 }]);
  assert.deepEqual(outsource.monthly[0], { period: "2026-08", target: 0, value: 0 }, "every side carries the same months");
  assert.deepEqual(result.regionsByLine.map((line) => line.regions.map((region) => region.sato)), [[0], [30, 0], [70]], "each line's region carries its own Sato part");

  const unread = aggregatePublishedClosingSales({ rows, products: null, publishedKeys, now: NOW });
  assert.equal(unread?.bySide, null, "an unreadable product list is a null, never two empty sides");
  assert.equal(unread?.regionsByLine[0].regions[0].sato, undefined);
  assert.equal(unread?.totalValue, result.totalValue, "and the closing itself still reads");
}

/**
 * "100% means 100%" (owner, 24 Dec 2026). A region is read inside its own line: the lines cut the country differently,
 * and a line's sales where it has no target must never lift another line's percentage of target.
 */
function testRegionsStayInsideTheirLine() {
  const publishedKeys = new Set(keysFor(["cns", "pedia", "anti_infective"], ["2026-10"]));
  const month = { hasTarget: true, period: "2026-10" };
  const names: Record<string, string> = { D1: "Delta (1)", OT: "Others", UE: "Upper Egypt", "UE-1": "Upper Egypt 1" };
  const result = aggregatePublishedClosingSales({
    rows: [
      row({ ...month, lineCode: "cns", regionCode: "UE", actualValue: 700, targetValue: 1000 }),
      row({ ...month, lineCode: "cns", regionCode: "D1", actualValue: 200, targetValue: 400 }),
      row({ ...month, lineCode: "cns", regionCode: "OT", actualValue: 50 }),
      row({ ...month, lineCode: "pedia", regionCode: "UE-1", actualValue: 170, targetValue: 0 }),
      row({ ...month, lineCode: "pedia", regionCode: "D1", actualValue: 60, targetValue: 120 }),
      row({ ...month, lineCode: "anti_infective", regionCode: "UE-1", actualValue: 130, targetValue: 230 }),
    ],
    publishedKeys,
    regionNameOf: (code) => names[code],
    now: NOW,
  });
  assert.ok(result);
  assert.deepEqual(result.regionsByLine, [
    { name: "CNS", target: 1400, value: 950, regions: [
      { name: "Upper Egypt", others: false, target: 1000, value: 700 }, { name: "Delta (1)", others: false, target: 400, value: 200 }, { name: "Others", others: true, target: 0, value: 50 }] },
    { name: "Pedia", target: 120, value: 230, regions: [{ name: "Upper Egypt 1", others: false, target: 0, value: 170 }, { name: "Delta (1)", others: false, target: 120, value: 60 }] },
    { name: "Anti Infective", target: 230, value: 130, regions: [{ name: "Upper Egypt 1", others: false, target: 230, value: 130 }] },
  ], "130 of 230 is Anti Infective's Upper Egypt 1; Pedia's 170 without a target stays on Pedia");
  for (const line of result.regionsByLine) {
    assert.equal(line.regions.reduce((sum, region) => sum + region.value, 0), line.value, `${line.name}'s regions add up to the line`);
  }
}

export function runCeoPublishedClosingSalesTests() {
  assert.equal(noUnitKeyOnTheType, true);
  testManagerLinkageByMonth();
  testSides();
  testRegionsStayInsideTheirLine();

  // Published: Jul–Oct on all three lines; November on CNS only (and it is the running month);
  // Head Office keyed too, as a hostile publication row would be.
  const publishedKeys = new Set([
    ...keysFor(["cns", "pedia", "anti_infective"], ["2026-07", "2026-08", "2026-09", "2026-10"]),
    "cns|2026-11",
    "head_office|2026-10",
  ]);
  // September is published on two lines only — it must vanish whole.
  publishedKeys.delete("pedia|2026-09");

  const rows: AchievementRow[] = [
    // July: sales, NO target anywhere → never graded.
    row({ period: "2026-07", lineCode: "cns", actualValue: 500 }),
    // August: targeted.
    row({ period: "2026-08", lineCode: "cns", actualValue: 800, targetValue: 1000, hasTarget: true }),
    row({ period: "2026-08", lineCode: "pedia", actualValue: 300, targetValue: 600, hasTarget: true }),
    // September: partly published (Pedia missing) — excluded from everything.
    row({ period: "2026-09", lineCode: "cns", actualValue: 9_999, targetValue: 1000, hasTarget: true }),
    // October: the headline.
    row({ period: "2026-10", lineCode: "cns", regionCode: "D1", actualValue: 600, targetValue: 1000, hasTarget: true }),
    row({ period: "2026-10", lineCode: "cns", regionCode: "UE", actualValue: 400.004 }),
    row({ period: "2026-10", lineCode: "pedia", regionCode: "UE-1", actualValue: 250, targetValue: 500, hasTarget: true }),
    row({ period: "2026-10", lineCode: "anti_infective", regionCode: "D3", actualValue: 150, targetValue: 0 }),
    row({ period: "2026-10", lineCode: "anti_infective", regionCode: null, actualValue: 90 }),
    // Head Office: no line code, and a stray code that is not a tracked line.
    row({ period: "2026-10", lineCode: null, regionCode: "CA", actualValue: 1_000_000 }),
    row({ period: "2026-10", lineCode: "head_office", regionCode: "CA", actualValue: 2_000_000, targetValue: 5, hasTarget: true }),
    // November: CNS only, and the running month — never shown.
    row({ period: "2026-11", lineCode: "cns", actualValue: 77_777, targetValue: 1, hasTarget: true }),
  ];

  const names: Record<string, string> = { D1: "Delta (1)", D3: "Delta (3)", UE: "Upper Egypt", "UE-1": "Upper Egypt 1" };
  const result = aggregatePublishedClosingSales({ rows, publishedKeys, regionNameOf: (code) => names[code], now: NOW });
  assert.ok(result, "something is published on every line, so there is a result");

  // Headline: the newest month EVERY tracked line has published and that is over.
  assert.equal(result.period, "2026-10", "November is CNS-only and still running; October is the headline");
  assert.equal(result.totalValue, 1490, "October = 600 + 400.004 + 250 + 150 + 90, to the piastre; Head Office excluded");

  // Head Office never appears, by name or by money.
  assert.deepEqual(result.byLine.map((line) => line.name), ["CNS", "Pedia", "Anti Infective"], "sorted by value, Head Office absent");
  assert.ok(!JSON.stringify(result).toLowerCase().includes("head"), "no Head Office anywhere in the result");
  assert.equal(result.byLine.reduce((sum, line) => sum + line.value, 0), result.totalValue, "the lines add to the total");

  // Shares sum to 1, by line and by region.
  const lineShare = result.byLine.reduce((sum, line) => sum + line.share, 0);
  const regionShare = result.byRegion.reduce((sum, region) => sum + region.share, 0);
  assert.ok(Math.abs(lineShare - 1) < 1e-9, `line shares sum to 1, got ${lineShare}`);
  assert.ok(Math.abs(regionShare - 1) < 1e-9, `region shares sum to 1, got ${regionShare}`);

  // Regions as the closing names them; a row with no region is named, never dropped.
  assert.deepEqual(
    result.byRegion.map((region) => region.name),
    ["Delta (1)", "Upper Egypt", "Upper Egypt 1", "Delta (3)", "Unassigned region"],
  );

  // No unit or quantity field anywhere in what the overview receives.
  const unitKeys = keysDeep(result).filter((key) => /unit|qty|quantit/i.test(key));
  assert.deepEqual(unitKeys, [], "units of different products are never added — the result is value only");

  // monthly[]: fully published months only, ascending — September (Pedia unpublished) and November left out.
  assert.deepEqual(result.monthly, [
    { period: "2026-07", value: 500, target: 0 },
    { period: "2026-08", value: 1100, target: 1600 },
    { period: "2026-10", value: 1490, target: 1500 },
  ]);

  // Achievement: July (zero target) is ignored; each line graded on its own targeted months.
  assert.ok(result.achievement, "targeted months exist");
  assert.equal(result.achievement.fromPeriod, "2026-08", "July carries no target, so it is not graded");
  assert.equal(result.achievement.toPeriod, "2026-10");
  // CNS: Aug 800 + Oct (600 + 400.004) over 2000. Pedia: Aug 300 + Oct 250 over 1100.
  // Anti Infective: no month with a target → contributes nothing.
  assert.equal(result.achievement.sales, 2350, "July's 500 and Anti Infective's untargeted 240 stay out of the numerator");
  assert.equal(result.achievement.target, 3100);
  assert.ok(Math.abs((result.achievement.rate ?? 0) - 2350.004 / 3100) < 1e-12);

  // Zero target everywhere → achievement null, never a 0% or an Infinity.
  const untargeted = aggregatePublishedClosingSales({
    rows: rows.filter((candidate) => candidate.period === "2026-07"),
    publishedKeys,
    now: NOW,
  });
  assert.equal(untargeted?.achievement, null, "no month with a target means no achievement");

  // Nothing published on every line → null.
  assert.equal(
    aggregatePublishedClosingSales({ rows, publishedKeys: new Set(["cns|2026-10", "pedia|2026-10"]), now: NOW }),
    null,
    "a month published on two of three lines is never a headline",
  );
  assert.equal(aggregatePublishedClosingSales({ rows, publishedKeys: new Set(), now: NOW }), null);

  // Never a month still running, even if every line has a publication row for it.
  const allNovember = keysFor(["cns", "pedia", "anti_infective"], ["2026-10", "2026-11"]);
  assert.deepEqual(companyPublishedPeriods(allNovember, NOW), ["2026-10"], "November 2026 is still running in Cairo");

  // monthly[] is the headline month's year: a December headline read in January keeps its year.
  const decemberKeys = keysFor(["cns", "pedia", "anti_infective"], ["2026-11", "2026-12"]);
  const january = aggregatePublishedClosingSales({
    rows: [row({ period: "2026-12", lineCode: "cns", actualValue: 10 })],
    publishedKeys: decemberKeys,
    now: new Date("2027-01-02T10:00:00Z"),
  });
  assert.equal(january?.period, "2026-12");
  assert.deepEqual(january?.monthly.map((point) => point.period), ["2026-11", "2026-12"]);
}
