// ─────────────────────────────────────────────────────────────────────────────
// The Super Admin / CEO overview's sales figures — read from the PUBLISHED Monthly Closing.
//
// 🔒 THE MONTHLY-CLOSING SOURCE-OF-TRUTH GOLDEN RULE (AGENTS.md §4). Every sales and target figure
// equals the published closing. This module invents no reader of its own: it takes the closing
// engine's rows through `loadVsTargetRange` — the same rows Sales vs Target, the portal's team boards
// and the manager incentive tab total — and keeps only (line, month) pairs that are published
// (`loadSalesReleaseKeys` / `isRowPublished`). Measured on production 27 Nov 2026, those rows for
// October equal the publication's frozen `snapshot_breakdown` to the piastre on every line
// (CNS 10,108,214.06 · Pedia 2,890,887.60 · Anti Infective 1,711,454.41 = 14,710,556.07).
//
// WHY THE ENGINE ROWS AND NOT THE SNAPSHOT. The snapshot (`monthly_closing_publications.
// snapshot_breakdown`) is the drift detector's BASELINE, not a reader's source: it carries area,
// product, units and value only — no target and no region — and it is built from the fact rollup,
// so it is blind to the wholesaler city split (see closing-publication-drift.ts). Nothing in the
// app reads it for figures, and a second reader of it here would be a second definition of the
// published month. The engine rows carry the target and the period-aware organogram region the
// closing itself groups by.
//
// THE THREE LOCKED RULES THIS FILE OBEYS.
//   1. VALUE ONLY. Units of different products are never added, so the result has no unit or
//      quantity field anywhere — every aggregate here is EGP.
//   2. HEAD OFFICE IS IN NO CLOSING. Only the three tracked lines (`SALES_LINES`: CNS, Pedia,
//      Anti Infective) are read; any other line — Head Office included — is dropped before a sum.
//      The loader already drops rows with no line (RY001 Royanoxicam is Head Office), and this
//      file filters again so the rule holds even if that changes.
//   3. NEVER A MONTH STILL RUNNING. A publication row for the current Cairo month should not exist
//      (publishClosing refuses it), and if one ever did this file would not show it.
//
// A MONTH PUBLISHED ON SOME LINES BUT NOT ALL. The overview ADDS the three lines together, so a
// month only one or two lines have published would carry a fraction of the company and read as a
// collapse (lines publish one at a time, minutes to days apart — July 2026 spread over four days).
//   - The headline month (`period`, `totalValue`, `byLine`, `byRegion`) is the newest month that
//     EVERY tracked line has published — the same rule as the CEO card's
//     `newestCompanyPublishedPeriod` (owner, 2026-11-04).
//   - `monthly[]` and `achievement` use the same rule per month: a month missing a line's
//     publication is LEFT OUT whole, never shown with the published lines alone. So a gap is a gap
//     in the series, not a short bar.
//
// THE YEAR OF `monthly[]` is the headline month's year, not the Cairo calendar's, so on 2 January
// the chart still shows the year whose December closing is the headline rather than going empty.
// The engine's floor (SALES_VS_TARGET_FLOOR, 2026-07) bounds it from below; publications begin
// there.
//
// ACHIEVEMENT is graded PER LINE, as the Monthly Closing grades a line (owner ruling 2026-09-26,
// the Business Review's rule): each line counts only the months in which IT carries a target
// (`gradedPeriodsOf`), its sales in those months over its target in those months; the lines are
// then summed. A month with zero target contributes neither sales nor target. `rate` is null when
// the summed target is 0 — "no target set" is not "achieved 0%".
//
// REGION NAMES are the closing's own: the engine row's region is the line's organogram (operational)
// region as of that month — so Delta (3), Upper Egypt 1 / 2 and Sharkia appear as the closing
// matrix shows them — named from `au_v_regions` through `loadOperationalRegionResolver`. They are
// deliberately NOT the geographic `code_region_code` of the area, which merges Upper Egypt and
// has no Delta (3).
// ─────────────────────────────────────────────────────────────────────────────

import type { AccessContext } from "@/lib/auth/permissions";
import type { EmployeeDirectoryRow, SalesRecordInput } from "@/lib/sales/types";
import { isClosingPeriodComplete } from "@/lib/sales/closing-period-gate";
import { loadOperationalRegionResolver, OTHERS_REGION_CODE } from "@/lib/sales/closing-organogram-regions";
import { getEmployeeDirectoryRows, type EmployeeDirectoryRow as DirectoryPerson } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { hasDsmRole, hasLineMatch, hasNsmRole } from "@/lib/sales/employees";
import { isSalesOthersBucket } from "@/lib/sales/others";
import {
  SALES_LINES,
  lineName,
  regionName as fixedRegionName,
  type AchievementRow,
} from "@/lib/sales/monthly-targets";
import { packSpelling } from "@/lib/sales/closing-film/film";
import { productOwnerOf, type ProductOwner } from "@/lib/sales/product-owner";
import { loadProductMasterRows } from "@/lib/sales/product-period-price";
import { isSalesPeriodReleasedCompanyWide, loadSalesReleaseKeys } from "@/lib/sales/unpublished-sales-access";
import {
  SALES_VS_TARGET_FLOOR,
  gradedPeriodsOf,
  isRowPublished,
  loadVsTargetRange,
  totalRows,
} from "@/lib/sales/vs-target";
import { resolveVsTargetBound } from "@/lib/sales/vs-target-scope";

/** One side of the product split: Sato's own products, another company's, or the ones no side is recorded for. */
export type ClosingSide = {
  owner: ProductOwner | null;
  /** EGP, the headline month. */
  value: number;
  target: number;
  /** The product families of the headline month, sorted by value, largest first. */
  products: Array<{ name: string; value: number; target: number }>;
  /** The same months as `monthly`, so a side can be read beside the company. */
  monthly: Array<{ period: string; value: number; target: number }>;
};

/** What the product master says about one product code. */
export type ClosingProduct = { family: string; owner: ProductOwner | null };

export type PublishedClosingSales = {
  /** Newest month published on EVERY tracked line, "YYYY-MM". */
  period: string;
  /** EGP, that month, all tracked lines. */
  totalValue: number;
  /** Share 0..1 of totalValue, sorted by value, largest first. `target` is the same month's, 0 when none is set. */
  byLine: Array<{ name: string; value: number; share: number; target: number }>;
  /** Sorted by value, largest first; region names as the closing shows them. */
  byRegion: Array<{ name: string; value: number; share: number; target: number }>;
  /**
   * Each line with its OWN regions, in `byLine`'s order. A percentage of target is only ever read here, never
   * from `byRegion`: the lines cut the country differently and one line may sell in a region where it has no
   * target, so the lines added together gave Upper Egypt 1 "130%" for November 2026 while the one line with a
   * target there was at 58% (owner, 24 Dec 2026: "100% means 100%").
   */
  regionsByLine: Array<{
    name: string;
    value: number;
    target: number;
    /**
     * `sato` is the part of value that is Sato's own products; left out when the product master was not read.
     * `others` marks the line's Others bucket, which is no region of anybody's.
     */
    regions: Array<{ name: string; value: number; target: number; others: boolean; sato?: number }>;
  }>;
  /**
   * Sato's own products and the outsource ones, apart (owner, 24 Dec 2026). The sides add up to
   * `totalValue`: a product whose master names neither gets a third side, owner null, and is never
   * put on one of the two. Null when the product master could not be read.
   */
  bySide?: ClosingSide[] | null;
  /** Every month of the headline month's year published on every tracked line, ascending. */
  monthly: Array<{ period: string; value: number; target: number }>;
  /** Over the published months that carry a target, graded per line; rate null when target 0. */
  achievement: { sales: number; target: number; rate: number | null; fromPeriod: string; toPeriod: string } | null;
  /**
   * The overview's "Sales linkage" bar: of the district managers the published months name, the
   * share who are that line's district manager AND, if they have left, were still employed on the
   * last day of every month that names them (managerLinkageByMonth). Null when no manager is named.
   * Set by loadPublishedClosingSales only; the pure aggregation leaves it out.
   *
   * Judged by the month, not by today (owner, 18 Dec 2026, "Fix the linkage bar"): against today's
   * staff list every manager who resigned after his months read "not linked", so the bar fell with
   * each resignation. On production it read 18 of 23, and all five were district managers who had
   * left, each named only for the months he held the seat. Someone still here passes for every
   * month: under au.f_seat_occupant_asof arm 1 today's holder inherits the seat's whole history, so
   * the five managers hired since July are named from July by design.
   *
   * It used to come from the platform metrics' sales section, which builds the whole sales
   * dashboard (every closing row since January, six lookup tables, every aggregation) for this one
   * figure: 3.2 to 4.1 s of the CEO top band's ~7.6 s, measured 18 Dec 2026. Read from the rows
   * this file already loads it gave the same figure, 18 of 23, with the same five managers unmatched.
   */
  managerLinkageRate?: number | null;
};

/** The tracked lines' codes — Head Office has none and is never one of them. */
const TRACKED_LINE_CODES: ReadonlySet<string> = new Set(SALES_LINES.map((line) => line.code));

const UNASSIGNED_REGION = "Unassigned region";

/** Money to the piastre, so a sum of fractional engine cells never prints 0.000000002. */
function toPiastre(value: number): number {
  return Math.round(value * 100) / 100;
}

function periodOfKey(key: string): string {
  return key.slice(key.indexOf("|") + 1);
}

/** Months published on every tracked line and already over in Cairo, ascending. */
export function companyPublishedPeriods(publishedKeys: ReadonlySet<string>, now: Date = new Date()): string[] {
  const periods = new Set<string>();
  for (const key of publishedKeys) {
    const period = periodOfKey(key);
    if (!period || period < SALES_VS_TARGET_FLOOR) continue;
    if (!isClosingPeriodComplete(period, now)) continue;
    if (!isSalesPeriodReleasedCompanyWide(period, publishedKeys)) continue;
    periods.add(period);
  }
  return [...periods].sort();
}

function shareRows(
  sums: Map<string, number>,
  targets: ReadonlyMap<string, number>,
  total: number,
): Array<{ name: string; value: number; share: number; target: number }> {
  return [...sums.entries()]
    .map(([name, value]) => ({
      name,
      value: toPiastre(value),
      share: total !== 0 ? value / total : 0,
      target: toPiastre(targets.get(name) ?? 0),
    }))
    .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name));
}

/** The published rows split by whose product each one is. The sides always add up to the rows' own total. */
function sidesOf(
  rows: readonly AchievementRow[],
  products: ReadonlyMap<string, ClosingProduct>,
  period: string,
  months: readonly string[],
): ClosingSide[] {
  const productOf = (row: AchievementRow) => products.get(row.productCode.trim().toUpperCase());
  return (["sato", "outsource", null] as const).flatMap((owner) => {
    const own = rows.filter((row) => (productOf(row)?.owner ?? null) === owner);
    if (own.length === 0) return [];
    const month = (key: string) => own.filter((row) => row.period === key);
    const sum = (some: readonly AchievementRow[]) => ({
      value: toPiastre(some.reduce((total, row) => total + row.actualValue, 0)),
      target: toPiastre(some.reduce((total, row) => total + (row.targetValue ?? 0), 0)),
    });
    const families = new Map<string, AchievementRow[]>();
    for (const row of month(period)) {
      const name = packSpelling(productOf(row)?.family || row.productCode);
      families.set(name, [...(families.get(name) ?? []), row]);
    }
    return [{
      owner,
      ...sum(month(period)),
      products: [...families].map(([name, some]) => ({ name, ...sum(some) }))
        .filter((one) => one.value !== 0 || one.target !== 0)
        .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name)),
      monthly: months.map((key) => ({ period: key, ...sum(month(key)) })),
    }];
  });
}

/** The product master as the split reads it. */
export function closingProducts(
  rows: ReadonlyArray<{ product_code: unknown; family: unknown; source: unknown }>,
): Map<string, ClosingProduct> {
  return new Map(rows.map((row) => [
    String(row.product_code ?? "").trim().toUpperCase(),
    { family: String(row.family ?? "").trim(), owner: productOwnerOf(row.source) },
  ]));
}

/** The rows the overview counts: a tracked line, a month of the headline year, published. */
function publishedYearRows(
  rows: readonly AchievementRow[],
  publishedKeys: ReadonlySet<string>,
  yearPeriods: ReadonlySet<string>,
): AchievementRow[] {
  return rows.filter(
    (row) =>
      row.lineCode != null
      && TRACKED_LINE_CODES.has(row.lineCode)
      && yearPeriods.has(row.period)
      && isRowPublished(row, publishedKeys),
  );
}

/**
 * The published rows as the records summarizeSalesLinkage reads: the rep, the district manager
 * (upper-cased, as the dashboard's canonical records carry them) and the line's name.
 */
export function publishedManagerLinkageRecords(input: {
  rows: readonly AchievementRow[];
  publishedKeys: ReadonlySet<string>;
  now?: Date;
}): SalesRecordInput[] {
  const periods = companyPublishedPeriods(input.publishedKeys, input.now ?? new Date());
  const period = periods[periods.length - 1];
  if (!period) return [];
  const year = period.slice(0, 4);
  const yearPeriods = new Set(periods.filter((candidate) => candidate.startsWith(`${year}-`)));
  return publishedYearRows(input.rows, input.publishedKeys, yearPeriods).map((row, index) => ({
    employeeHrId: String(row.repHrId ?? "").trim().toUpperCase() || null,
    managerHrId: String(row.dmHrId ?? "").trim().toUpperCase() || null,
    employeeLookupKey: null,
    employeeName: null,
    line: lineName(row.lineCode),
    period: row.period,
    product: row.productCode,
    factoryPrice: 0,
    family: "",
    month: Number(row.period.slice(5, 7)),
    year: Number(row.period.slice(0, 4)),
    rowNumber: index + 1,
    salesType: "",
    salesUnits: row.actualUnits,
    salesValue: row.actualValue,
    targetUnits: row.targetUnits ?? 0,
    targetValue: row.targetValue ?? 0,
    territory: row.areaCode ?? "",
    validationNotes: [],
    validationState: "valid",
  }));
}

/** A person as the linkage check reads him: the sales directory's row plus his dates. */
export type LinkagePerson = EmployeeDirectoryRow & { hire_date: string | null; last_working_date: string | null };

export function linkagePersonOf(person: DirectoryPerson): LinkagePerson {
  return {
    hr_id: person.hrId,
    crm_id: person.crmId,
    crm_username: person.crmUsername,
    display_name: person.displayName,
    full_name: person.fullName,
    job_title: person.jobTitle,
    line: person.lineName,
    manager_hr_id: person.managerHrId,
    position_title: person.positionTitle,
    region: person.regionName,
    area: person.areaName,
    employment_status: person.employmentStatus,
    hire_date: person.hireDate,
    last_working_date: person.lastWorkingDate,
  };
}

/** "2026-11" → "2026-11-30". */
function lastDayOf(period: string): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/**
 * A leaver's month counts when he was still employed on its last day, the day the closing credits a
 * seat's month to its holder. His hire date is not read: a seat's earlier months are his by design.
 */
function employedOnLastDayOf(person: LinkagePerson, period: string): boolean {
  const left = String(person.last_working_date ?? "").slice(0, 10);
  return !left || left >= lastDayOf(period);
}

/**
 * Of the district managers the records name, how many are that line's district manager and, when
 * they have LEFT, were still employed on the last day of EVERY month that names them. `people` must
 * include those who have left, or every one of them reads "not linked" for months he really held.
 *
 * Someone still here passes for every month, including months before his hire date: today's holder
 * inherits the seat's whole history (au.f_seat_occupant_asof arm 1, the sales-attribution rule), so
 * a manager hired in November is named from July by design. What fails is an HR id the directory
 * does not hold, a person who is not a district manager of that line, and a leaver named for a
 * month that ended after his last working day.
 *
 * The candidates are summarizeSalesLinkage's: a named manager who is not a national sales manager
 * and not the Others bucket. The role and line are today's title and line; the directory keeps no
 * title history.
 */
export function managerLinkageByMonth(
  records: readonly SalesRecordInput[],
  people: readonly LinkagePerson[],
): { linked: number; total: number; notLinked: string[] } {
  const byId = new Map(people.map((person) => [canonicalHrIdKey(person.hr_id) ?? "", person]));
  const named = new Map<string, Array<{ line: string; period: string }>>();
  for (const record of records) {
    const hrId = String(record.managerHrId ?? "").trim();
    if (!hrId) continue;
    // Never null here: hrId is non-empty, and canonicalHrIdKey answers null only for an empty value.
    const key = canonicalHrIdKey(hrId) ?? hrId.toLowerCase();
    if (hasNsmRole(byId.get(key))) continue;
    if (isSalesOthersBucket({ employeeHrId: hrId, employeeLookupKey: record.employeeLookupKey, employeeName: record.employeeName, line: record.line })) continue;
    const months = named.get(key) ?? [];
    months.push({ line: record.line, period: String(record.period ?? "") });
    named.set(key, months);
  }
  const notLinked: string[] = [];
  for (const [key, months] of named) {
    const person = byId.get(key);
    const linked = Boolean(person) && months.every(({ line, period }) =>
      hasDsmRole(person) && hasLineMatch(person, line) && /^\d{4}-\d{2}$/.test(period)
      && employedOnLastDayOf(person!, period));
    if (!linked) notLinked.push(person?.hr_id ?? key.toUpperCase());
  }
  return { linked: named.size - notLinked.length, total: named.size, notLinked: notLinked.sort() };
}

/**
 * The pure half: engine rows + the published (line, period) keys → the overview's figures.
 *
 * Null when no month is published on every tracked line. Rows of an untracked line (Head Office),
 * of an unpublished (line, month), or of a month not published on every line are dropped before
 * any sum.
 */
export function aggregatePublishedClosingSales(input: {
  rows: readonly AchievementRow[];
  publishedKeys: ReadonlySet<string>;
  /** Region code → the closing's display name. Falls back to the fixed table, then the code. */
  regionNameOf?: (regionCode: string) => string | undefined;
  /** Product code (upper case) → its family and whose it is. Left out, the result carries no split. */
  products?: ReadonlyMap<string, ClosingProduct> | null;
  now?: Date;
}): PublishedClosingSales | null {
  const now = input.now ?? new Date();
  const periods = companyPublishedPeriods(input.publishedKeys, now);
  const period = periods[periods.length - 1];
  if (!period) return null;

  const year = period.slice(0, 4);
  const yearPeriods = new Set(periods.filter((candidate) => candidate.startsWith(`${year}-`)));

  const rows = publishedYearRows(input.rows, input.publishedKeys, yearPeriods);

  // ── The headline month ──────────────────────────────────────────────────────
  const headline = rows.filter((row) => row.period === period);
  let total = 0;
  const lineSums = new Map<string, number>();
  const regionSums = new Map<string, number>();
  const lineTargets = new Map<string, number>();
  const regionTargets = new Map<string, number>();
  const lineRegions = new Map<string, Map<string, { value: number; target: number; sato: number; others: boolean }>>();
  for (const row of headline) {
    total += row.actualValue;
    const line = lineName(row.lineCode);
    lineSums.set(line, (lineSums.get(line) ?? 0) + row.actualValue);
    const code = String(row.regionCode ?? "").trim();
    const region = code ? input.regionNameOf?.(code) || fixedRegionName(code) || code : UNASSIGNED_REGION;
    regionSums.set(region, (regionSums.get(region) ?? 0) + row.actualValue);
    lineTargets.set(line, (lineTargets.get(line) ?? 0) + (row.targetValue ?? 0));
    regionTargets.set(region, (regionTargets.get(region) ?? 0) + (row.targetValue ?? 0));
    const own = lineRegions.get(line) ?? new Map<string, { value: number; target: number; sato: number; others: boolean }>();
    const cell = own.get(region) ?? { others: code.toUpperCase() === OTHERS_REGION_CODE, sato: 0, target: 0, value: 0 };
    cell.value += row.actualValue;
    cell.target += row.targetValue ?? 0;
    if (input.products?.get(row.productCode.trim().toUpperCase())?.owner === "sato") cell.sato += row.actualValue;
    lineRegions.set(line, own.set(region, cell));
  }

  // ── The year, one point per fully published month ───────────────────────────
  const monthSums = new Map<string, { value: number; target: number }>();
  for (const month of yearPeriods) monthSums.set(month, { value: 0, target: 0 });
  for (const row of rows) {
    const sum = monthSums.get(row.period);
    if (!sum) continue;
    sum.value += row.actualValue;
    sum.target += row.targetValue ?? 0;
  }
  const monthly = [...monthSums.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([month, sum]) => ({ period: month, value: toPiastre(sum.value), target: toPiastre(sum.target) }));

  // ── Achievement, graded per line over the months that line carries a target ──
  let gradedSales = 0;
  let gradedTarget = 0;
  const gradedMonths = new Set<string>();
  for (const lineCode of TRACKED_LINE_CODES) {
    const lineRows = rows.filter((row) => row.lineCode === lineCode);
    if (lineRows.length === 0) continue;
    const graded = gradedPeriodsOf(lineRows);
    if (graded.size === 0) continue;
    const totals = totalRows(lineRows, graded);
    gradedSales += totals.gradedActualValue;
    gradedTarget += totals.targetValue;
    for (const month of graded) gradedMonths.add(month);
  }
  const graded = [...gradedMonths].sort();
  const achievement = graded.length === 0
    ? null
    : {
      sales: toPiastre(gradedSales),
      target: toPiastre(gradedTarget),
      rate: gradedTarget !== 0 ? gradedSales / gradedTarget : null,
      fromPeriod: graded[0],
      toPeriod: graded[graded.length - 1],
    };

  const byLine = shareRows(lineSums, lineTargets, total);
  return {
    period,
    totalValue: toPiastre(total),
    byLine,
    byRegion: shareRows(regionSums, regionTargets, total),
    regionsByLine: byLine.map((line) => ({
      name: line.name,
      value: line.value,
      target: line.target,
      regions: [...(lineRegions.get(line.name) ?? [])]
        .map(([name, cell]) => ({
          name,
          value: toPiastre(cell.value),
          target: toPiastre(cell.target),
          others: cell.others,
          ...(input.products ? { sato: toPiastre(cell.sato) } : {}),
        }))
        .sort((left, right) => right.value - left.value || left.name.localeCompare(right.name)),
    })),
    bySide: input.products ? sidesOf(rows, input.products, period, monthly.map((month) => month.period)) : null,
    monthly,
    achievement,
  };
}

/**
 * The overview's sales figures from the published closing, company-wide.
 *
 * Null when nothing is published on every tracked line — and also for a viewer whose sales reach is
 * not company-wide: these are company totals, and a narrower viewer must not receive them through
 * the overview. Errors from the publication read propagate (an empty set would claim a published
 * month never was — see loadPublishedPeriodKeys); the caller decides how to degrade.
 */
export async function loadPublishedClosingSales(access: AccessContext): Promise<PublishedClosingSales | null> {
  const bound = await resolveVsTargetBound(access);
  if (bound.kind !== "company") return null;

  const publishedKeys = await loadSalesReleaseKeys();
  const periods = companyPublishedPeriods(publishedKeys);
  const period = periods[periods.length - 1];
  if (!period) return null;

  const yearStart = `${period.slice(0, 4)}-01`;
  const from = yearStart > SALES_VS_TARGET_FLOOR ? yearStart : SALES_VS_TARGET_FLOOR;
  const [rows, regions, products] = await Promise.all([
    loadVsTargetRange(from, period),
    loadOperationalRegionResolver(),
    // An unreadable product master leaves the split out (null) rather than failing the sales figures.
    loadProductMasterRows().then(closingProducts).catch(() => null),
  ]);

  const published = aggregatePublishedClosingSales({ rows, products, publishedKeys, regionNameOf: regions.regionName });
  if (!published) return null;
  // An unreadable directory leaves the bar uncomputed (null) rather than failing the sales figures.
  // includeInactive: a manager who has since left is judged against the months he held the seat.
  const linkage = await getEmployeeDirectoryRows({ includeInactive: true })
    .then((people) => managerLinkageByMonth(publishedManagerLinkageRecords({ rows, publishedKeys }), people.map(linkagePersonOf)))
    .catch(() => null);
  const managerLinkageRate = linkage && linkage.total > 0 ? linkage.linked / linkage.total : null;
  return { ...published, managerLinkageRate };
}
