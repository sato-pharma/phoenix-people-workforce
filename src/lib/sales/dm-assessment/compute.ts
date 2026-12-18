// DM Assessment — the arithmetic. PURE: no database, no clock, so tests/dm-assessment.test.ts holds it.
//
// 🔴 EVERY FIGURE IS THE CLOSING'S OWN (the monthly-closing source-of-truth golden rule):
//   • Achievement and the product growth are the closing's achievement rows (`phx_monthly_achievement`,
//     folded by the closing's own area merges) — actual ÷ target, a window summed then divided ONCE,
//     never an average of monthly percentages.
//   • A brick's sales and its customers are the closing's own invoice rows: `includedInClosing`, never a
//     direct order (a direct order carries no brick before 2026-08, so counting it would make "after"
//     look bigger than "before" for no reason), never El Qema's warehouse stock, and only the rows the
//     Pharmacy Actions rules call a PHARMACY (`classifyRowKind`) — a wholesaler's city share is spread
//     across areas and sits in no brick. Customers are counted by the Customer Count rule
//     (`monthBuyingEntries`): one pharmacy is distributor + customer code, and it bought when its net
//     units that month are above zero.
//   • 🔴 BRICKS DO NOT ADD UP TO THE AREA'S CLOSING FIGURE — the screen says so (BRICK_SALES_CAVEAT).
//
// 🔴 THE REP'S BRICKS FOLLOW THE BRICK, NOT THE REP. A brick is the rep's when it sits in one of his areas
// today; its history is read wherever the closing booked it, so a month when the brick was under another
// district (Fayoum and Beni Suef under Giza until Sep 2026) is listed with THAT district's name — owner,
// 28 Nov 2026: "You will find their brick, their sales … even if other region, and list it."
//
// 🔴 UNITS OF DIFFERENT PRODUCTS ARE NEVER ADDED. Units appear only on a one-product row; every total
// across products is by value.

import { foldAreaCodeForLine, getMergedAreaName } from "@/lib/sales/closing-area-merges";
import { monthBuyingEntries, type PharmacyCountRow } from "@/lib/sales/closing-pharmacy-counts";
import { MASKED_SOURCE_DISTRIBUTORS } from "@/lib/sales/closing-source-mask";
import { classifyRowKind, findSharedCustomerKeys } from "@/lib/sales/sos-pharmacy-actions";
import { canonicalHrIdKey } from "@/lib/hr-id";
import type {
  AchievementFigure,
  AchievementMonth,
  BrickAssessment,
  BrickMonth,
  CustomerGridProduct,
  CustomerPivot,
  CustomerRow,
  DmDoubleVisitSummary,
  GrowthBasis,
  GrowthRow,
  OwnVisitLane,
  RepAssessment,
  RepDoubleVisits,
  RepOwnVisits,
  PlanLane,
  RepOwnPlan,
} from "@/lib/sales/dm-assessment/types";
import { planKeptPercent, type PlanCounts, type PlanDay } from "@/lib/phoenix-crm/report-rules";
import { AM_CALL_RATE_TARGET, PM_CALL_RATE_TARGET, type RepCallRate } from "@/lib/crm/call-rate";

const up = (value: string | null | undefined) => String(value ?? "").trim().toUpperCase();
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

// ── Months ───────────────────────────────────────────────────────────────────

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isPeriod(value: string | null | undefined): value is string {
  return typeof value === "string" && PERIOD_RE.test(value);
}

/** Every month from `from` to `to`, both included, oldest first. Empty when either is malformed. */
export function monthsBetween(from: string, to: string): string[] {
  if (!isPeriod(from) || !isPeriod(to) || to < from) return [];
  const out: string[] = [];
  let [year, month] = from.split("-").map(Number);
  for (let guard = 0; guard < 240; guard += 1) {
    const period = `${year}-${String(month).padStart(2, "0")}`;
    if (period > to) break;
    out.push(period);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthLabel(period: string): string {
  if (!isPeriod(period)) return period;
  const [year, month] = period.split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function spanLabel(months: readonly string[]): string {
  if (months.length === 0) return "";
  if (months.length === 1) return monthLabel(months[0]);
  return `${monthLabel(months[0])} – ${monthLabel(months[months.length - 1])}`;
}

export type MonthSplit = {
  basis: GrowthBasis;
  before: string[];
  after: string[];
  beforeLabel: string;
  afterLabel: string;
};

/**
 * The two sides growth compares.
 *
 * With months before the hire month inside the window: BEFORE HIRE vs SINCE HIRE (the hire month is the
 * rep's — he came that month). With none (hired before the window, or no hire date): the earlier half of
 * the window vs the later half, equal lengths, the middle month left out of an odd window. Fewer than two
 * months, or a rep not yet started inside the window, compares nothing.
 */
export function splitMonths(months: readonly string[], hireDate: string | null): MonthSplit {
  const sorted = [...months].sort();
  const hireMonth = hireDate && isPeriod(hireDate.slice(0, 7)) ? hireDate.slice(0, 7) : null;
  if (hireMonth) {
    const before = sorted.filter((period) => period < hireMonth);
    const after = sorted.filter((period) => period >= hireMonth);
    if (before.length > 0 && after.length > 0) {
      return {
        basis: "hire",
        before,
        after,
        beforeLabel: `Before hire · ${spanLabel(before)}`,
        afterLabel: `Since hire · ${spanLabel(after)}`,
      };
    }
    if (before.length > 0 && after.length === 0) {
      return { basis: "none", before, after: [], beforeLabel: `Before hire · ${spanLabel(before)}`, afterLabel: "Not started in this window" };
    }
  }
  const half = Math.floor(sorted.length / 2);
  if (half === 0) return { basis: "none", before: [], after: sorted, beforeLabel: "", afterLabel: spanLabel(sorted) };
  const before = sorted.slice(0, half);
  const after = sorted.slice(sorted.length - half);
  return {
    basis: "halves",
    before,
    after,
    beforeLabel: `Earlier · ${spanLabel(before)}`,
    afterLabel: `Later · ${spanLabel(after)}`,
  };
}

export function growthOf(before: number, after: number): number | null {
  if (!(before > 0)) return null;
  return after / before - 1;
}

const ratio = (actual: number, target: number): number | null => (target > 0 ? actual / target : null);

// ── One month of the closing's invoice rows → brick facts ───────────────────

/** The fields this module reads off a closing detail row. `ClosingDetailRow` satisfies it. */
export type AssessmentClosingRow = PharmacyCountRow & {
  operationalRegionName?: string;
  regionName?: string;
};

/** One brick's sale of one product in one month, where the closing booked it. */
export type BrickSaleCell = {
  brickId: string;
  brickName: string;
  product: string;
  productName: string;
  value: number;
  units: number;
  bookedAreaName: string;
  region: string;
};

/** One pharmacy that bought one product in one brick in that month. `key` never leaves the server. */
export type BrickBuyer = { key: string; brickId: string; product: string };

/** How many closing invoice lines one product had in one brick that month — returns included, the owner's pivot count. */
export type BrickLineCount = { brickId: string; product: string; lines: number };

export type MonthFacts = { sales: BrickSaleCell[]; buyers: BrickBuyer[]; lines: BrickLineCount[] };

const isMaskedSource = (distributorCode: string | null | undefined) => MASKED_SOURCE_DISTRIBUTORS.has(up(distributorCode));

/**
 * A whole month of ONE line's closing rows → its brick sales and its buying pharmacies. The month is
 * judged whole (a wholesaler is found by trading in several areas, which a brick-filtered slice cannot
 * see), then the caller keeps the bricks it wants.
 */
export function monthFactsOf(rows: readonly AssessmentClosingRow[]): MonthFacts {
  const shared = findSharedCustomerKeys([{ period: "", rows }]);
  const cells = new Map<string, BrickSaleCell>();
  const lineCounts = new Map<string, BrickLineCount>();
  for (const row of rows) {
    if (row.includedInClosing !== true || row.isDirect || isMaskedSource(row.distributorCode)) continue;
    const brickId = String(row.brickId ?? "").trim();
    const product = up(row.productCode);
    if (!brickId || !product) continue;
    if (classifyRowKind(row, shared) !== "pharmacy") continue;
    const lineId = `${brickId}§${product}`;
    const lineCount = lineCounts.get(lineId) ?? { brickId, product, lines: 0 };
    lineCount.lines += 1;
    lineCounts.set(lineId, lineCount);
    const bookedAreaName = String(row.sheetAreaName || row.areaName || "").trim();
    const region = String(row.operationalRegionName || row.regionName || "").trim();
    const id = `${brickId}§${product}§${bookedAreaName}§${region}`;
    const cell = cells.get(id) ?? {
      brickId,
      brickName: String(row.brickName ?? "").trim(),
      product,
      productName: String(row.productName ?? "").trim(),
      value: 0,
      units: 0,
      bookedAreaName,
      region,
    };
    cell.value += num(row.salesValue);
    cell.units += num(row.effectiveUnits);
    cells.set(id, cell);
  }
  const buyers = new Map<string, BrickBuyer>();
  for (const entry of monthBuyingEntries(rows)) {
    if (!entry.brickId || isMaskedSource(entry.key.split("|")[0])) continue;
    const id = `${entry.key}§${entry.brickId}§${entry.product}`;
    if (!buyers.has(id)) buyers.set(id, { key: entry.key, brickId: entry.brickId, product: entry.product });
  }
  return { sales: [...cells.values()], buyers: [...buyers.values()], lines: [...lineCounts.values()] };
}

// ── Achievement ──────────────────────────────────────────────────────────────

/** The fields read off an achievement row, after `applyAchievementAreaMerges`. */
export type AssessmentAchievementRow = {
  period: string;
  lineCode: string | null;
  areaCode: string | null;
  productCode: string;
  actualValue: number;
  actualUnits: number;
  targetValue: number | null;
  repHrId: string | null;
};

/** The closing codes these real areas are reported under in one month (`UE9` → `GZ6` while folded). */
export function foldedCodes(lineCode: string, areaCodes: readonly string[], period: string): string[] {
  return [...new Set(areaCodes.map((code) => foldAreaCodeForLine(lineCode, code, period)).filter(Boolean))];
}

function rowsFor(
  rows: readonly AssessmentAchievementRow[],
  lineCode: string,
  areaCodes: readonly string[],
  period: string,
): AssessmentAchievementRow[] {
  const codes = new Set(foldedCodes(lineCode, areaCodes, period));
  return rows.filter(
    (row) => row.period === period && String(row.lineCode ?? "").toLowerCase() === lineCode.toLowerCase() && codes.has(up(row.areaCode)),
  );
}

function sumFigure(parts: readonly AchievementFigure[]): AchievementFigure {
  const actual = parts.reduce((sum, part) => sum + part.actual, 0);
  const target = parts.reduce((sum, part) => sum + part.target, 0);
  return { actual, target, pct: ratio(actual, target) };
}

/** A set of areas' achievement over the window: summed, then divided once. */
export function achievementOver(
  rows: readonly AssessmentAchievementRow[],
  lineCode: string,
  areaCodes: readonly string[],
  months: readonly string[],
): AchievementFigure {
  let actual = 0;
  let target = 0;
  for (const period of months) {
    for (const row of rowsFor(rows, lineCode, areaCodes, period)) {
      actual += num(row.actualValue);
      target += num(row.targetValue);
    }
  }
  return { actual, target, pct: ratio(actual, target) };
}

// ── One rep ──────────────────────────────────────────────────────────────────

export type RepInput = {
  seatId: string;
  hrId: string | null;
  name: string;
  hireDate: string | null;
  areaCodes: string[];
  areaNames: string[];
  /** The bricks of his areas, any state — a brick that ended still owns its history. */
  bricks: { brickId: string; brickName: string; current: boolean }[];
};

export type AssessRepInput = {
  rep: RepInput;
  lineCode: string;
  /** The district the DM runs today — a month booked under any other is flagged. */
  dmRegionName: string;
  months: readonly string[];
  achievementRows: readonly AssessmentAchievementRow[];
  facts: ReadonlyMap<string, MonthFacts>;
  productName: (code: string) => string;
  areaName: (code: string) => string;
  personName: (hrId: string | null) => string;
  doubleVisits: RepDoubleVisits;
  /** His own field visits, read beside the assessment (null for a vacant seat or a failed read). */
  ownVisits?: RepOwnVisits | null;
  ownPlan?: RepOwnPlan | null;
};

function averageOver(months: readonly string[], valueOf: (period: string) => number): number {
  if (months.length === 0) return 0;
  return months.reduce((sum, period) => sum + valueOf(period), 0) / months.length;
}

function growthRows(
  products: Iterable<string>,
  split: MonthSplit,
  valueOf: (product: string, period: string) => { value: number; units: number },
  productName: (code: string) => string,
): GrowthRow[] {
  const out: GrowthRow[] = [];
  for (const product of products) {
    const beforeValue = averageOver(split.before, (period) => valueOf(product, period).value);
    const afterValue = averageOver(split.after, (period) => valueOf(product, period).value);
    const beforeUnits = averageOver(split.before, (period) => valueOf(product, period).units);
    const afterUnits = averageOver(split.after, (period) => valueOf(product, period).units);
    out.push({
      productCode: product,
      productName: productName(product),
      beforeValue,
      afterValue,
      growth: growthOf(beforeValue, afterValue),
      beforeUnits,
      afterUnits,
    });
  }
  return out.sort((left, right) => right.afterValue + right.beforeValue - (left.afterValue + left.beforeValue));
}

const sameRegion = (left: string, right: string) =>
  left.toLowerCase().replace(/[^a-z0-9]/g, "") === right.toLowerCase().replace(/[^a-z0-9]/g, "");

export function assessRep(input: AssessRepInput): RepAssessment {
  const { rep, lineCode, months } = input;
  const split = splitMonths(months, rep.hireDate);
  const hireMonth = rep.hireDate && isPeriod(rep.hireDate.slice(0, 7)) ? rep.hireDate.slice(0, 7) : null;
  const isBefore = (period: string) => hireMonth != null && period < hireMonth;

  // Achievement, month by month, against the area the closing reported.
  const achievementMonths: AchievementMonth[] = months.map((period) => {
    const rows = rowsFor(input.achievementRows, lineCode, rep.areaCodes, period);
    const actual = rows.reduce((sum, row) => sum + num(row.actualValue), 0);
    const target = rows.reduce((sum, row) => sum + num(row.targetValue), 0);
    const byRep = new Map<string, number>();
    for (const row of rows) {
      const key = String(row.repHrId ?? "").trim();
      if (key) byRep.set(key, (byRep.get(key) ?? 0) + num(row.actualValue) + num(row.targetValue));
    }
    const repThenId = [...byRep.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
    const codes = foldedCodes(lineCode, rep.areaCodes, period);
    return {
      period,
      actual,
      target,
      pct: ratio(actual, target),
      areaLabel: codes.map((code) => getMergedAreaName(lineCode, code, period) ?? input.areaName(code)).join(" · "),
      repThen: input.personName(repThenId),
      beforeHire: isBefore(period),
    };
  });
  const before = achievementMonths.filter((month) => month.beforeHire);
  const since = achievementMonths.filter((month) => !month.beforeHire);

  // Product growth — the closing's area figure, per product.
  const productCell = new Map<string, { value: number; units: number }>();
  const products = new Set<string>();
  for (const period of months) {
    for (const row of rowsFor(input.achievementRows, lineCode, rep.areaCodes, period)) {
      const product = up(row.productCode);
      if (!product) continue;
      products.add(product);
      const key = `${product}§${period}`;
      const cell = productCell.get(key) ?? { value: 0, units: 0 };
      cell.value += num(row.actualValue);
      cell.units += num(row.actualUnits);
      productCell.set(key, cell);
    }
  }
  const productGrowth = growthRows(
    products,
    split,
    (product, period) => productCell.get(`${product}§${period}`) ?? { value: 0, units: 0 },
    input.productName,
  );
  const totalBefore = averageOver(split.before, (period) => achievementMonths.find((month) => month.period === period)?.actual ?? 0);
  const totalAfter = averageOver(split.after, (period) => achievementMonths.find((month) => month.period === period)?.actual ?? 0);

  // Bricks — the closing's invoice rows booked on each of his bricks, wherever they were booked.
  const brickIds = new Set(rep.bricks.map((brick) => brick.brickId));
  const brickName = new Map(rep.bricks.map((brick) => [brick.brickId, brick.brickName]));
  const brickCells = new Map<string, Map<string, { value: number; units: number }>>();
  const brickMonthWhere = new Map<string, { value: number; bookedAreaName: string; region: string }[]>();
  const brickProducts = new Map<string, Set<string>>();
  const productNames = new Map<string, string>();
  for (const period of months) {
    for (const cell of input.facts.get(period)?.sales ?? []) {
      if (!brickIds.has(cell.brickId)) continue;
      if (!brickName.get(cell.brickId) && cell.brickName) brickName.set(cell.brickId, cell.brickName);
      if (cell.productName) productNames.set(cell.product, cell.productName);
      const byKey = brickCells.get(cell.brickId) ?? new Map<string, { value: number; units: number }>();
      const key = `${cell.product}§${period}`;
      const sum = byKey.get(key) ?? { value: 0, units: 0 };
      sum.value += cell.value;
      sum.units += cell.units;
      byKey.set(key, sum);
      brickCells.set(cell.brickId, byKey);
      const where = brickMonthWhere.get(`${cell.brickId}§${period}`) ?? [];
      where.push({ value: cell.value, bookedAreaName: cell.bookedAreaName, region: cell.region });
      brickMonthWhere.set(`${cell.brickId}§${period}`, where);
      const set = brickProducts.get(cell.brickId) ?? new Set<string>();
      set.add(cell.product);
      brickProducts.set(cell.brickId, set);
    }
  }
  const nameProduct = (code: string) => productNames.get(code) || input.productName(code);
  const bricks: BrickAssessment[] = [];
  for (const brick of rep.bricks) {
    const cells = brickCells.get(brick.brickId);
    if (!cells && !brick.current) continue;
    const valueOf = (product: string, period: string) => cells?.get(`${product}§${period}`) ?? { value: 0, units: 0 };
    const monthValue = (period: string) =>
      [...(brickProducts.get(brick.brickId) ?? [])].reduce((sum, product) => sum + valueOf(product, period).value, 0);
    const brickMonths: BrickMonth[] = months.map((period) => {
      const where = brickMonthWhere.get(`${brick.brickId}§${period}`) ?? [];
      const byPlace = new Map<string, { value: number; bookedAreaName: string; region: string }>();
      for (const entry of where) {
        const key = `${entry.bookedAreaName}§${entry.region}`;
        const place = byPlace.get(key) ?? { ...entry, value: 0 };
        place.value += entry.value;
        byPlace.set(key, place);
      }
      const main = [...byPlace.values()].sort((left, right) => right.value - left.value)[0];
      return {
        period,
        value: monthValue(period),
        bookedArea: main?.bookedAreaName ?? "",
        region: main?.region ?? "",
        beforeHire: isBefore(period),
      };
    });
    const beforeValue = averageOver(split.before, monthValue);
    const afterValue = averageOver(split.after, monthValue);
    bricks.push({
      brickId: brick.brickId,
      brickName: brickName.get(brick.brickId) || brick.brickName || "Unnamed brick",
      beforeValue,
      afterValue,
      growth: growthOf(beforeValue, afterValue),
      products: growthRows(brickProducts.get(brick.brickId) ?? [], split, valueOf, nameProduct),
      months: brickMonths,
      movedDistrict: brickMonths.some((month) => month.region !== "" && !sameRegion(month.region, input.dmRegionName)),
    });
  }
  bricks.sort((left, right) => right.afterValue + right.beforeValue - (left.afterValue + left.beforeValue));

  // Customers per product — distinct buying pharmacies on his bricks.
  const windowBuyers = new Map<string, Set<string>>();
  const monthBuyers = new Map<string, number>();
  for (const period of months) {
    const perProduct = new Map<string, Set<string>>();
    for (const buyer of input.facts.get(period)?.buyers ?? []) {
      if (!brickIds.has(buyer.brickId)) continue;
      const set = perProduct.get(buyer.product) ?? new Set<string>();
      set.add(buyer.key);
      perProduct.set(buyer.product, set);
      const all = windowBuyers.get(buyer.product) ?? new Set<string>();
      all.add(buyer.key);
      windowBuyers.set(buyer.product, all);
    }
    for (const [product, set] of perProduct) monthBuyers.set(`${product}§${period}`, set.size);
  }
  const customers: CustomerRow[] = [...windowBuyers.entries()]
    .map(([product, set]) => ({
      productCode: product,
      productName: nameProduct(product),
      windowCustomers: set.size,
      beforeAvg: split.before.length > 0 ? averageOver(split.before, (period) => monthBuyers.get(`${product}§${period}`) ?? 0) : null,
      afterAvg: split.after.length > 0 ? averageOver(split.after, (period) => monthBuyers.get(`${product}§${period}`) ?? 0) : null,
    }))
    .sort((left, right) => right.windowCustomers - left.windowCustomers);

  // The owner's pivot ("Match my sheet", 28 Nov 2026): every pharmacy invoice line of the closing on his
  // bricks, per product, per brick, per month — returns included, exactly like his Excel "Count of Customer".
  const gridIndex = new Map<string, Map<string, number[]>>();
  months.forEach((period, monthIndex) => {
    for (const line of input.facts.get(period)?.lines ?? []) {
      if (!brickIds.has(line.brickId)) continue;
      const perBrick = gridIndex.get(line.product) ?? new Map<string, number[]>();
      const counts = perBrick.get(line.brickId) ?? months.map(() => 0);
      counts[monthIndex] += line.lines;
      perBrick.set(line.brickId, counts);
      gridIndex.set(line.product, perBrick);
    }
  });
  const customerGrid: CustomerGridProduct[] = [...gridIndex.entries()].map(([product, perBrick]) => ({
    productCode: product,
    productName: nameProduct(product),
    bricks: [...perBrick.entries()].map(([brickId, counts]) => ({
      brickId,
      brickName: brickName.get(brickId) || "Unnamed brick",
      counts,
    })),
  }));

  return {
    seatId: rep.seatId,
    hrId: rep.hrId,
    name: rep.name,
    hireDate: rep.hireDate,
    monthsBeforeHire: before.length,
    areaNames: rep.areaNames,
    achievement: {
      months: achievementMonths,
      window: sumFigure(achievementMonths),
      beforeHire: before.length > 0 ? sumFigure(before) : null,
      sinceHire: since.length > 0 && before.length > 0 ? sumFigure(since) : null,
    },
    growth: {
      basis: split.basis,
      beforeLabel: split.beforeLabel,
      afterLabel: split.afterLabel,
      products: productGrowth,
      // Hired after the window ends: every month is "before", nothing is after — no growth, never −100%.
      total: { beforeValue: totalBefore, afterValue: totalAfter, growth: split.basis === "none" ? null : growthOf(totalBefore, totalAfter) },
    },
    bricks,
    customers,
    customerGrid,
    doubleVisits: input.doubleVisits,
    ownVisits: input.ownVisits ?? null,
    ownPlan: input.ownPlan ?? null,
  };
}

// ── Count of customer, per product ───────────────────────────────────────────

const sumCounts = (rows: readonly number[][], width: number): number[] =>
  Array.from({ length: width }, (_, index) => rows.reduce((sum, counts) => sum + (counts[index] ?? 0), 0));
const total = (counts: readonly number[]) => counts.reduce((sum, value) => sum + value, 0);
// Sorted on the server only (Arabic brick names), so the page never re-sorts with the browser's ICU.
const byName = (left: string, right: string) => left.localeCompare(right, "ar");

/**
 * The owner's "Count of Customer for <product>" pivot, one per product: the reps' areas in name order,
 * each a row summing its bricks, the bricks under it in name order, then the Grand Total row. Every
 * total is a SUM of monthly counts, as his pivot adds them. A brick that no pharmacy bought from in the
 * window is left out; an area whose bricks bought nothing stays, at zero (his "Beni Suef 2 0 0 0").
 */
export function buildCustomerPivots(reps: readonly Pick<RepAssessment, "name" | "areaNames" | "customerGrid">[], monthCount: number): CustomerPivot[] {
  const products = new Map<string, string>();
  for (const rep of reps) for (const grid of rep.customerGrid) products.set(grid.productCode, grid.productName);
  const pivots: CustomerPivot[] = [...products.entries()].map(([productCode, productName]) => {
    const areas = reps
      .map((rep) => {
        const grid = rep.customerGrid.find((entry) => entry.productCode === productCode);
        const bricks = (grid?.bricks ?? [])
          .map((brick) => ({ brickName: brick.brickName, counts: brick.counts, total: total(brick.counts) }))
          .filter((brick) => brick.total > 0)
          .sort((left, right) => byName(left.brickName, right.brickName));
        const counts = sumCounts(bricks.map((brick) => brick.counts), monthCount);
        return { label: rep.areaNames.join(" · ") || rep.name, repName: rep.name, counts, total: total(counts), bricks };
      })
      .sort((left, right) => byName(left.label, right.label));
    const counts = sumCounts(areas.map((area) => area.counts), monthCount);
    return { productCode, productName, areas, counts, total: total(counts) };
  });
  return pivots.filter((pivot) => pivot.total > 0).sort((left, right) => right.total - left.total || byName(left.productName, right.productName));
}

// ── Double visits ────────────────────────────────────────────────────────────

/** One manager → rep pair, as `buildManagerMrPairs` returns it. */
export type VisitPair = {
  managerHrId: string;
  mrHrId: string | null;
  mrName: string;
  visits: number;
  days: number;
  firstDate: string | null;
  lastDate: string | null;
};

/**
 * The DM's double visits spread over his roster. Reps he never visited come back with zero — the roster,
 * not the visit log, decides who is on the team. Visits to anybody not on the roster today are listed
 * apart, never dropped.
 */
export function distributeDoubleVisits(input: {
  dmHrId: string | null;
  pairs: readonly VisitPair[];
  rosterHrIds: readonly (string | null)[];
  activeDays: number;
}): { perRep: Map<string, RepDoubleVisits>; summary: DmDoubleVisitSummary } {
  const dmKey = canonicalHrIdKey(input.dmHrId);
  const mine = dmKey ? input.pairs.filter((pair) => canonicalHrIdKey(pair.managerHrId) === dmKey) : [];
  const total = mine.reduce((sum, pair) => sum + pair.visits, 0);
  const roster = new Set(input.rosterHrIds.map((id) => canonicalHrIdKey(id)).filter((id): id is string => Boolean(id)));
  const perRep = new Map<string, RepDoubleVisits>();
  const outside = new Map<string, number>();
  for (const pair of mine) {
    const key = canonicalHrIdKey(pair.mrHrId);
    if (key && roster.has(key)) {
      const existing = perRep.get(key);
      perRep.set(key, {
        visits: (existing?.visits ?? 0) + pair.visits,
        days: (existing?.days ?? 0) + pair.days,
        firstDate: [existing?.firstDate, pair.firstDate].filter(Boolean).sort()[0] ?? null,
        lastDate: [existing?.lastDate, pair.lastDate].filter(Boolean).sort().reverse()[0] ?? null,
        share: null,
      });
    } else {
      outside.set(pair.mrName, (outside.get(pair.mrName) ?? 0) + pair.visits);
    }
  }
  for (const key of roster) {
    const entry = perRep.get(key) ?? { visits: 0, days: 0, firstDate: null, lastDate: null, share: null };
    entry.share = total > 0 ? entry.visits / total : null;
    perRep.set(key, entry);
  }
  const repsVisited = [...roster].filter((key) => (perRep.get(key)?.visits ?? 0) > 0).length;
  return {
    perRep,
    summary: {
      totalVisits: total,
      activeDays: input.activeDays,
      repsVisited,
      teamReps: roster.size,
      coveragePct: roster.size > 0 ? repsVisited / roster.size : null,
      outsideRoster: [...outside.entries()].map(([name, visits]) => ({ name, visits })).sort((left, right) => right.visits - left.visits),
    },
  };
}

/**
 * 🔴 THE VISITS ARE ALWAYS UP TO DATE (owner, 30 Nov 2026: "regarding the visits, make it the most update,
 * even if today"). The sales stop at the published closing; the double visits run from the window's first
 * month to TODAY, whatever month the "To" filter names.
 */
export function visitWindowOf(input: { firstMonth: string; today: string }): { from: string; to: string } {
  return { from: `${input.firstMonth}-01`, to: input.today };
}

/** The first day his own visits count from: the window's first day, or the 1st of the month he was hired in. */
export function ownVisitsStart(windowFrom: string, hireDate: string | null): string {
  const hireMonthStart = hireDate && /^\d{4}-\d{2}/.test(hireDate) ? `${hireDate.slice(0, 7)}-01` : null;
  return hireMonthStart && hireMonthStart > windowFrom ? hireMonthStart : windowFrom;
}

/**
 * One rep's OWN visits from the call-rate board's rows — the rows carrying HIS hr id, so a visit made in
 * his area by anyone else never counts (owner, 30 Nov 2026). A rep can have more than one CRM account
 * (the old vendor's and Phoenix CRM's), each a row of its own: their counts add, and the rate is
 * recomputed once over his own working days — the board's own formula, scoring visits ÷ working days.
 * `countRows` run to TODAY (what he did); `rateRows` to YESTERDAY (the call rate never scores today).
 * AM and PM stay apart and Pharmacies stays out of both — never a combined figure.
 */
export function ownVisitsOf(input: {
  hrId: string | null;
  countRows: readonly RepCallRate[];
  rateRows: readonly RepCallRate[];
  from: string;
  to: string;
  rateTo: string;
  workingDays: number;
  /** Contracted for afternoons only: his AM visits are counted and scored against nothing. */
  amNotAsked?: boolean;
}): RepOwnVisits | null {
  const key = canonicalHrIdKey(input.hrId);
  if (!key) return null;
  const mine = (rows: readonly RepCallRate[]) => rows.filter((row) => canonicalHrIdKey(row.agentHrId) === key);
  const counted = mine(input.countRows);
  const rated = mine(input.rateRows);
  const lane = (session: "am" | "pm", target: number): OwnVisitLane => {
    const visits = counted.reduce((sum, row) => sum + row[session].total, 0);
    if (session === "am" && input.amNotAsked) return { visits, rate: null, target, attainmentPct: null, notAsked: true };
    // The board's own headline per row: a started Phoenix team scores every submitted regular visit, a rep
    // still on the old CRM only the GPS-verified ones (finalizeSlice in crm/call-rate.ts).
    const scoring = rated.reduce(
      (sum, row) => sum + row[session].verified + (row.basis === "submitted" ? row[session].unverified : 0),
      0,
    );
    const rate = input.workingDays > 0 ? scoring / input.workingDays : null;
    return { visits, rate, target, attainmentPct: rate == null ? null : (rate / target) * 100 };
  };
  return {
    from: input.from,
    to: input.to,
    rateTo: input.rateTo,
    workingDays: input.workingDays,
    am: lane("am", AM_CALL_RATE_TARGET),
    pm: lane("pm", PM_CALL_RATE_TARGET),
    pharmacies: counted.reduce((sum, row) => sum + row.pharmacy.total, 0),
    awaitingValidation: counted.reduce((sum, row) => sum + row.awaitingValidation, 0),
  };
}

/**
 * The first day of a rep's PLAN: the window's first day, or the hire date itself when later. Unlike the
 * visits (which carry his own hr id), a plan belongs to the territory, so the days before he held it are
 * somebody else's plan and are left out to the day.
 */
export function ownPlanStart(windowFrom: string, hireDate: string | null): string {
  const hireDay = hireDate && /^\d{4}-\d{2}-\d{2}/.test(hireDate) ? hireDate.slice(0, 10) : null;
  return hireDay && hireDay > windowFrom ? hireDay : windowFrom;
}

/**
 * One rep's plan against actual from his territory's plan days (groupPlanByTerritory, leave already
 * applied), counting only the days from `from` to `to`. AM and PM stay apart; the off-plan visits never
 * enter the kept share (planKeptPercent, the report's own ratio).
 */
export function ownPlanOf(input: { days: readonly PlanDay[]; from: string; to: string }): RepOwnPlan {
  const inRange = input.days.filter((day) => day.date >= input.from && day.date <= input.to);
  const lane = (session: "am" | "pm"): PlanLane => {
    const sum: PlanCounts = { planned: 0, visitedPlanned: 0, plannedWaiting: 0, missed: 0, onLeave: 0, unplanned: 0, unplannedWaiting: 0, unplannedRefused: 0 };
    for (const day of inRange) {
      const counts = day[session];
      sum.planned += counts.planned;
      sum.visitedPlanned += counts.visitedPlanned;
      sum.plannedWaiting += counts.plannedWaiting;
      sum.missed += counts.missed;
      sum.onLeave += counts.onLeave;
      sum.unplanned += counts.unplanned;
      sum.unplannedWaiting += counts.unplannedWaiting;
      sum.unplannedRefused += counts.unplannedRefused;
    }
    return {
      planned: sum.planned,
      kept: sum.visitedPlanned,
      missed: sum.missed,
      onLeave: sum.onLeave,
      waiting: sum.plannedWaiting,
      keptPct: planKeptPercent(sum),
      offPlan: sum.unplanned,
      offPlanWaiting: sum.unplannedWaiting,
      offPlanRefused: sum.unplannedRefused,
    };
  };
  return {
    from: input.from,
    to: input.to,
    planDays: inRange.filter((day) => day.am.planned + day.am.onLeave + day.pm.planned + day.pm.onLeave > 0).length,
    am: lane("am"),
    pm: lane("pm"),
  };
}

export const NO_DOUBLE_VISITS: RepDoubleVisits = { visits: 0, days: 0, firstDate: null, lastDate: null, share: null };

/**
 * Which months of the window the page counts. Before July 2026 a month is history and always shows (his
 * "Add Jan-Jun as history" ruling); from July a month counts only once its line's closing is published.
 */
export function countedMonths(input: {
  months: readonly string[];
  floor: string;
  historyFloor: string;
  currentMonth: string;
  isPublished: (period: string) => boolean;
}): { months: string[]; skipped: { period: string; reason: string }[]; withheld: string[] } {
  const months: string[] = [];
  const skipped: { period: string; reason: string }[] = [];
  // 🔴 An unpublished month is WITHHELD, not dropped: its sales appear nowhere (the closing rule), but the
  // visits and every other non-sales figure of that month still count (owner, 30 Nov 2026: "show me all
  // data of the visits and other things already available").
  const withheld: string[] = [];
  for (const period of input.months) {
    if (period < input.historyFloor) skipped.push({ period, reason: "Before the sales history starts" });
    else if (period > input.currentMonth) skipped.push({ period, reason: "Not started yet" });
    else if (period >= input.floor && !input.isPublished(period)) withheld.push(period);
    else months.push(period);
  }
  return { months, skipped, withheld };
}
