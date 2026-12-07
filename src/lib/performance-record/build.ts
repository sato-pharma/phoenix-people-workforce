/**
 * Performance Record — the figures turned into the paper's words. PURE.
 *
 * Every sentence the record prints is decided here, by rule, from `PerformanceRecordInputs`. The
 * rules are written so that one record reads the same whoever it is about:
 *
 *   - A heading or sentence that says something FELL is only used when it fell. A district that
 *     grew reads "Sales by territory", never "Where the sales fell".
 *   - A figure is never stretched: a share phrase ("two in every three") is chosen from the share
 *     itself, and a comparison against a line is left out for a month whose line target is
 *     incomplete rather than printed against a smaller target.
 *   - "Read with these facts" is part of the record, not an appendix. A part month, exits in the
 *     first weeks, a rising target and anything that is level with the other managers of the same
 *     line are stated beside the figures they qualify.
 *   - A section the system could not read is named as not read. It is never a zero.
 */

import type {
  PerformanceRecordInputs,
  PerformanceRecordView,
  RecordCustomersView,
  RecordDoubleVisitsView,
  RecordKpiMonth,
  RecordKpiPeer,
  RecordKpiView,
  RecordSalesMonth,
  RecordSalesUnit,
  RecordSalesView,
  RecordStat,
  RecordUnitsView,
} from "./model";
import { capitalised, recordPronouns, type RecordPronouns } from "./pronouns";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

// ── Small formatters ────────────────────────────────────────────────────────────────────────

/** "2026-09" or "2026-09-12" → "September". */
export function monthName(iso: string): string {
  return MONTHS[Number(iso.slice(5, 7)) - 1] ?? iso;
}
const monthShort = (iso: string) => monthName(iso).slice(0, 3);
const dayOf = (iso: string) => Number(iso.slice(8, 10));
/** "2026-09-12" → "12 September 2026". */
export function longDate(iso: string): string {
  return `${dayOf(iso)} ${monthName(iso)} ${iso.slice(0, 4)}`;
}
const dayMonth = (iso: string) => `${dayOf(iso)} ${monthName(iso)}`;
/** Whole pounds with thousands separators. */
export function egp(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}
/** The total of figures that each print in whole pounds: the sum of the printed figures. PURE. */
export function printedTotal(values: readonly number[]): number {
  return values.reduce((total, value) => total + Math.round(value), 0);
}
const count = (value: number) => Math.round(value).toLocaleString("en-US");
const pct1 = (value: number) => `${value.toFixed(1)}%`;
const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null);
/** 3 → "three"; past twenty the figure itself. */
export function numberWord(value: number): string {
  return Number.isInteger(value) && value >= 0 && value < NUMBER_WORDS.length ? NUMBER_WORDS[value] : count(value);
}
const NumberWord = (value: number) => capitalised(numberWord(value));
/** 12 → "12th". */
export function ordinal(value: number): string {
  const tail = value % 100;
  if (tail >= 11 && tail <= 13) return `${value}th`;
  const last = value % 10;
  return `${value}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}
/** ["a"], ["a","b"], ["a","b","c"] → "a", "a and b", "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
const plural = (value: number, one: string, many: string = `${one}s`) => (value === 1 ? one : many);
const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);

/** "16 and 30 September, 4, 6 and 17 October" — the days of each month together, months in order. */
export function dateList(dates: readonly string[]): string {
  const byMonth = new Map<string, number[]>();
  for (const iso of [...dates].sort()) {
    const key = iso.slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), dayOf(iso)]);
  }
  return [...byMonth.entries()].map(([key, days]) => `${joinAnd(days.map(String))} ${monthName(key)}`).join(", ");
}

/** "+69%" or "−47%"; blank when there is nothing to measure from. */
export function changeLabel(from: number, to: number): string {
  if (!(from > 0)) return "";
  return `${to >= from ? "+" : "−"}${Math.abs(((to - from) / from) * 100).toFixed(0)}%`;
}
const monthSpan = (months: readonly { period: string }[]) =>
  months.length === 0
    ? ""
    : months.length === 1
      ? monthName(months[0].period)
      : `${monthName(months[0].period)} to ${monthName(months[months.length - 1].period)}`;

/**
 * A share as the words a reader would use for it. Null below about half, where no one phrase is
 * honest and the figure is given instead.
 */
export function sharePhrase(value: number): string | null {
  if (value >= 87.5) return "Nearly all";
  if (value >= 71) return "Three in every four";
  if (value >= 60) return "Two in every three";
  if (value >= 45) return "About half";
  return null;
}

// ── The KPI board ───────────────────────────────────────────────────────────────────────────

type KpiMeasureKey = Exclude<keyof RecordKpiPeer, "hrId" | "name" | "hireDate">;

const whole = (value: number) => String(Math.round(value));
const wholePct = (value: number) => `${Math.round(value)}%`;
const twoPlaces = (value: number) => value.toFixed(2);

const KPI_MEASURES: Array<{ key: KpiMeasureKey; label: string; format: (value: number) => string }> = [
  { format: whole, key: "overallPct", label: "Overall KPI score" },
  { format: wholePct, key: "coveragePct", label: "Planned customers visited" },
  { format: wholePct, key: "frequencyPct", label: "Visit frequency kept" },
  { format: wholePct, key: "amAttainmentPct", label: "Morning calls against target" },
  { format: wholePct, key: "pmAttainmentPct", label: "Evening calls against target" },
  { format: twoPlaces, key: "amRate", label: "Morning calls a day, each rep" },
  { format: twoPlaces, key: "pmRate", label: "Evening calls a day, each rep" },
];

const sameHrId = (left: string | null, right: string | null) =>
  String(left ?? "").trim().toLowerCase() === String(right ?? "").trim().toLowerCase();

/**
 * Where one manager stands on one measure: 1 is the best, and everyone level shares the place.
 * Managers the board did not measure that month are not in the count. PURE.
 */
export function kpiRank(
  peers: readonly RecordKpiPeer[],
  subjectHrId: string,
  key: KpiMeasureKey,
): { value: number; rank: number; of: number } | null {
  const measured = peers.filter((peer) => peer[key] != null);
  const own = measured.find((peer) => sameHrId(peer.hrId, subjectHrId));
  if (!own) return null;
  const value = own[key] as number;
  return { of: measured.length, rank: 1 + measured.filter((peer) => (peer[key] as number) > value).length, value };
}

/** The middle manager's figure: the median of everyone the board measured. PURE. */
export function kpiMiddle(peers: readonly RecordKpiPeer[], key: KpiMeasureKey): number | null {
  const values = peers
    .map((peer) => peer[key])
    .filter((value): value is number => value != null)
    .sort((a, b) => a - b);
  if (values.length === 0) return null;
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

// ── The record ──────────────────────────────────────────────────────────────────────────────

type Wording = {
  p: RecordPronouns;
  /** "district" · "line" — what the subject runs. */
  unit: string;
  Unit: string;
  /** "territory" · "district" — a row of the breakdown. */
  part: string;
  parts: string;
  /** "rep" · "manager" — who holds a row of the breakdown. */
  holder: string;
  /** "district managers" · "national sales managers". */
  levelPlural: string;
  /** "the Pedia line" · "all lines together". */
  compareIn: string;
  /** "the line" · "all lines". */
  compareShort: string;
  /** True when the period opens on the hiring date. */
  sinceHire: boolean;
};

function wordingOf(inputs: PerformanceRecordInputs): Wording {
  const district = inputs.subject.level === "district";
  return {
    Unit: district ? "District" : "Line",
    compareIn: district ? `the ${inputs.compareLabel}` : "all lines together",
    compareShort: district ? "the line" : "all lines",
    holder: district ? "rep" : "manager",
    levelPlural: district ? "district managers" : "national sales managers",
    p: recordPronouns(inputs.subject.gender),
    part: district ? "territory" : "district",
    parts: district ? "territories" : "districts",
    sinceHire: inputs.subject.hireDate != null && inputs.subject.hireDate === inputs.fromIso,
    unit: district ? "district" : "line",
  };
}

const sum = <T>(rows: readonly T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);

function salesView(inputs: PerformanceRecordInputs, w: Wording): RecordSalesView | null {
  const sales = inputs.sales;
  if (!sales || sales.months.length === 0) return null;
  const hire = inputs.subject.hireDate;
  const compareCell = (row: RecordSalesMonth) => {
    const value = share(row.compareSales, row.compareTarget);
    return value == null || row.compareDistrictsWithoutTarget.length > 0 ? "left out" : pct1(value);
  };
  // One year on the sheet is said once, in the column head. Rows that cross a year each carry theirs.
  const years = new Set([...sales.baseline, ...sales.months].map((month) => month.period.slice(0, 4)));
  const oneYear = years.size === 1;
  const row = (month: RecordSalesMonth, before: boolean, index: number) => {
    const reached = share(month.sales, month.target);
    let tag = "";
    if (before) tag = w.sinceHire ? `before ${w.p.subject} started` : "before the period";
    else if (index === 0 && month.period === inputs.fromIso.slice(0, 7) && dayOf(inputs.fromIso) > 1) {
      tag =
        w.sinceHire && hire
          ? `started on the ${ordinal(dayOf(hire))}`
          : `from the ${ordinal(dayOf(inputs.fromIso))}`;
    }
    return {
      bar: Math.max(0, Math.min(100, reached ?? 0)),
      before,
      compare: compareCell(month),
      month: oneYear ? monthName(month.period) : `${monthName(month.period)} ${month.period.slice(0, 4)}`,
      reached: reached == null ? "no target" : pct1(reached),
      sales: egp(month.sales),
      tag,
      target: egp(month.target),
    };
  };

  // The total is the sum of the rows AS THEY PRINT, so the column adds up on the sheet to the pound.
  // Summing the fractions first and rounding once can leave the total a pound off its own rows.
  const totalSales = printedTotal(sales.months.map((month) => month.sales));
  const totalTarget = printedTotal(sales.months.map((month) => month.target));
  const totalReached = share(totalSales, totalTarget);

  // Against the comparison, month by month, on the months whose comparison is whole.
  const measured = sales.months
    .filter((month) => month.compareDistrictsWithoutTarget.length === 0)
    .map((month) => ({ compare: share(month.compareSales, month.compareTarget), month, own: share(month.sales, month.target) }))
    .filter((entry): entry is { compare: number; month: RecordSalesMonth; own: number } => entry.compare != null && entry.own != null);
  const below = measured.filter((entry) => entry.own < entry.compare).map((entry) => `**${monthName(entry.month.period)}**`);
  const above = measured.filter((entry) => entry.own >= entry.compare).map((entry) => `**${monthName(entry.month.period)}**`);
  const inMonths = (names: string[]) => names.map((name) => `in ${name}`).join(names.length > 2 ? ", " : " and ").replace(/, (in \*\*[^*]+\*\*)$/, " and $1");
  let note = "";
  if (below.length > 0 && above.length === 0) note = `The ${w.unit} was below ${w.compareIn} ${inMonths(below)}`;
  else if (above.length > 0 && below.length === 0) note = `The ${w.unit} was above ${w.compareIn} ${inMonths(above)}`;
  else if (below.length > 0) note = `The ${w.unit} was below ${w.compareIn} ${inMonths(below)} and above it ${inMonths(above)}`;

  const reachedSeries = sales.months.map((month) => share(month.sales, month.target));
  const allKnown = reachedSeries.every((value): value is number => value != null);
  const direction = (series: number[]) =>
    series.length < 2
      ? null
      : series.every((value, index) => index === 0 || value < series[index - 1])
        ? "fell"
        : series.every((value, index) => index === 0 || value > series[index - 1])
          ? "rose"
          : null;
  const trend = allKnown ? direction(reachedSeries as number[]) : null;
  if (trend) {
    const span = `each of ${w.sinceHire ? `${w.p.possessive} ` : "the "}${numberWord(sales.months.length)} months`;
    note = note ? `${note}, and its share of target ${trend} in ${span}` : `The ${w.unit}'s share of target ${trend} in ${span}`;
  }

  const leftOut = sales.months.filter((month) => month.compareDistrictsWithoutTarget.length > 0);
  const fine = leftOut
    .map((month) => {
      const names = month.compareDistrictsWithoutTarget;
      return `The ${w.compareShort.replace(/^the /, "")} figure for ${monthName(month.period)} is left out because ${joinAnd(names)} ${plural(names.length, "carries", "carry")} no ${monthName(month.period)} target in the closing.`;
    })
    .join(" ");

  return {
    compareHead: inputs.compareLabel,
    fine: fine || null,
    heading: "Sales against target · published Monthly Closing",
    monthHead: oneYear ? `Month, ${[...years][0]}` : "Month",
    note: note ? `${note}.` : null,
    rows: [...sales.baseline.map((month, index) => row(month, true, index)), ...sales.months.map((month, index) => row(month, false, index))],
    total: {
      label: w.sinceHire ? `Since ${w.p.subject} started` : "In the period",
      reached: totalReached == null ? "no target" : pct1(totalReached),
      sales: egp(totalSales),
      target: egp(totalTarget),
    },
  };
}

/** The months the breakdown prints: the month before the period, then the period's last three. */
function breakdownPeriods(inputs: PerformanceRecordInputs): string[] {
  const sales = inputs.sales;
  if (!sales) return [];
  const reference = sales.baseline[sales.baseline.length - 1];
  const periods = sales.months.map((month) => month.period);
  return reference ? [reference.period, ...periods.slice(-3)] : periods.slice(-4);
}

const unitValue = (unit: RecordSalesUnit, period: string) => unit.byPeriod[period]?.sales ?? 0;

function unitsView(inputs: PerformanceRecordInputs, w: Wording): RecordUnitsView | null {
  const sales = inputs.sales;
  const periods = breakdownPeriods(inputs);
  // No published month of the period: the month before it alone is not the period's breakdown.
  if (!sales || sales.months.length === 0 || periods.length === 0 || sales.units.length === 0) return null;
  const first = periods[0];
  const last = periods[periods.length - 1];
  const measured = periods.length > 1;
  const all = [...sales.baseline, ...sales.months];
  const totalOf = (period: string) => all.find((month) => month.period === period);

  const holderLabel = (unit: RecordSalesUnit) => {
    if (unit.bucket) return `Outside the ${w.parts}`;
    if (unit.holderName) return unit.holderSince ? `${unit.holderName}, from ${dayMonth(unit.holderSince)}` : unit.holderName;
    return unit.vacantSince ? `No ${w.holder} since ${dayMonth(unit.vacantSince)}` : `No ${w.holder}`;
  };
  const movement = (unit: RecordSalesUnit) => {
    const from = unitValue(unit, first);
    return from > 0 ? (unitValue(unit, last) - from) / from : Number.POSITIVE_INFINITY;
  };
  const ordered = [...sales.units].sort((a, b) => movement(a) - movement(b) || a.name.localeCompare(b.name));

  const firstTotal = totalOf(first)?.sales ?? 0;
  const lastTotal = totalOf(last)?.sales ?? 0;
  const fell = measured && lastTotal < firstTotal;

  let note: string | null = null;
  if (measured) {
    // The line's "Others" bucket is sales, not a place anyone holds: it prints, and no sentence counts it.
    const places = ordered.filter((unit) => !unit.bucket);
    const staffed = places.filter((unit) => unit.holderName);
    const vacant = places.filter((unit) => !unit.holderName);
    const rose = places.filter((unit) => unitValue(unit, last) > unitValue(unit, first));
    if (staffed.length > 0 && vacant.length > 0) {
      // The printed rows, added: a reader who adds the column gets the figure this sentence gives.
      const before = sum(staffed, (unit) => Math.round(unitValue(unit, first)));
      const after = sum(staffed, (unit) => Math.round(unitValue(unit, last)));
      const moved = before > 0 ? Math.abs(((after - before) / before) * 100).toFixed(0) : null;
      note =
        `The ${numberWord(staffed.length)} ${plural(staffed.length, w.part, w.parts)} that ${plural(staffed.length, "has", "have")} a ${w.holder} sold **EGP ${egp(after)}** in ${monthName(last)} against **EGP ${egp(before)}** in ${monthName(first)}` +
        (moved == null ? "." : `, a ${after < before ? "fall" : "rise"} of **${moved}%**.`);
      if (rose.length === 1 && !rose[0].holderName && vacant.length === 1) {
        note += ` The only ${w.part} that rose is the one with no ${w.holder}.`;
      }
    } else {
      const less = places.filter((unit) => unitValue(unit, last) < unitValue(unit, first)).length;
      note =
        places.length === 0
          ? null
          : less === places.length
          ? `Every ${w.part} sold less in ${monthName(last)} than in ${monthName(first)}.`
          : less === 0
            ? `No ${w.part} sold less in ${monthName(last)} than in ${monthName(first)}.`
            : `${NumberWord(less)} of the ${numberWord(places.length)} ${w.parts} sold less in ${monthName(last)} than in ${monthName(first)}.`;
    }
  }

  const ofTarget = (salesValue: number, targetValue: number) => {
    const value = share(salesValue, targetValue);
    return value == null ? "no target" : pct1(value);
  };
  return {
    changeHead: measured ? `${monthShort(first)} to ${monthShort(last)}` : "",
    firstHead: `${capitalised(w.part)} and ${w.holder}`,
    footLabel: capitalised(w.parts),
    heading: fell ? `Where the sales fell · by ${w.part}, EGP` : `Sales by ${w.part} · EGP`,
    monthHeads: periods.map(monthShort),
    note,
    ofTargetHead: `Of ${monthShort(last)} target`,
    rows: ordered.map((unit) => ({
      change: measured ? changeLabel(unitValue(unit, first), unitValue(unit, last)) || "new" : "",
      holder: holderLabel(unit),
      name: unit.name,
      ofTarget: ofTarget(unitValue(unit, last), unit.byPeriod[last]?.target ?? 0),
      values: periods.map((period) => egp(unitValue(unit, period))),
    })),
    total: {
      change: measured ? changeLabel(firstTotal, lastTotal) : "",
      label: w.Unit,
      ofTarget: ofTarget(lastTotal, totalOf(last)?.target ?? 0),
      values: periods.map((period) => egp(totalOf(period)?.sales ?? 0)),
    },
  };
}

function kpiView(inputs: PerformanceRecordInputs, w: Wording): RecordKpiView | null {
  const months = inputs.kpiMonths;
  if (!months || months.length === 0) return null;
  const last = months[months.length - 1];
  const hrId = inputs.subject.hrId;
  if (!last.peers.some((peer) => sameHrId(peer.hrId, hrId))) return null;

  const rows = KPI_MEASURES.map((measure) => {
    const middle = kpiMiddle(last.peers, measure.key);
    return {
      cells: months.map((month) => {
        const standing = kpiRank(month.peers, hrId, measure.key);
        return standing
          ? { rank: `${standing.rank} of ${standing.of}`, value: measure.format(standing.value) }
          : { rank: "", value: "not measured" };
      }),
      measure: measure.label,
      middle: middle == null ? "" : measure.format(middle),
    };
  });

  // The people who started the same day, when the record opens on that day: the fairest comparison there is.
  let note: string | null = null;
  const hire = inputs.subject.hireDate;
  if (w.sinceHire && hire) {
    const cohort = last.peers.filter((peer) => peer.hireDate === hire && peer.overallPct != null);
    const own = cohort.find((peer) => sameHrId(peer.hrId, hrId));
    if (own && cohort.length >= 2) {
      const others = cohort
        .filter((peer) => peer !== own)
        .sort((a, b) => (b.overallPct as number) - (a.overallPct as number));
      const scoreOf = (peer: RecordKpiPeer) => {
        const path = months.map((month) => month.peers.find((entry) => sameHrId(entry.hrId, peer.hrId))?.overallPct ?? null);
        if (path.some((value) => value == null)) return whole(peer.overallPct as number);
        return path.map((value) => whole(value as number)).join(" to ");
      };
      const lowest = others.every((peer) => (peer.overallPct as number) > (own.overallPct as number));
      const highest = others.every((peer) => (peer.overallPct as number) < (own.overallPct as number));
      const verb = w.p.plural ? "are" : "is";
      note =
        `${NumberWord(cohort.length)} ${w.levelPlural} started on ${dayMonth(hire)}. ` +
        `Overall score, ${months.length > 1 ? `${monthName(months[0].month)} to ${monthName(last.month)}` : monthName(last.month)}: ` +
        `${[...others, own].map((peer) => `${peer.name} **${scoreOf(peer)}**`).join(", ")}.` +
        (lowest
          ? ` ${capitalised(w.p.subject)} ${verb} now the lowest of the ${numberWord(cohort.length)}.`
          : highest
            ? ` ${capitalised(w.p.subject)} ${verb} now the highest of the ${numberWord(cohort.length)}.`
            : "");
    }
  }

  return {
    heading: `KPIs · ${w.p.possessive} team on the KPI board, ranked among all ${w.levelPlural}`,
    middleHead: `Middle ${w.unit}, ${monthShort(last.month)}`,
    monthHeads: months.map((month) => monthName(month.month)),
    note,
    rows,
  };
}

const customerTotals = (month: RecordKpiMonth) => ({
  planned: sum(month.customers, (row) => row.planned),
  visited: sum(month.customers, (row) => row.visited),
});
const roundedShare = (part: number, whole_: number) => (whole_ > 0 ? Math.round((part / whole_) * 100) : null);
const sharePct = (part: number, whole_: number) => {
  const value = roundedShare(part, whole_);
  return value == null ? "no plan" : `${value}%`;
};

function customersView(inputs: PerformanceRecordInputs, w: Wording): RecordCustomersView | null {
  const months = inputs.kpiMonths;
  if (!months || months.length === 0) return null;
  const last = months[months.length - 1];
  if (last.customers.length === 0) return null;
  const totals = customerTotals(last);

  let note = "";
  if (last.compare && last.compare.planned > 0) {
    note = `Across ${w.compareIn}, ${count(last.compare.visited)} of ${count(last.compare.planned)} planned customers were visited, **${sharePct(last.compare.visited, last.compare.planned)}**.`;
  }
  const previous = months.length > 1 ? months[0] : null;
  if (previous && previous.customers.length > 0) {
    const before = customerTotals(previous);
    if (before.planned > 0) {
      note +=
        `${note ? " " : ""}In ${monthName(previous.month)} ${w.p.possessive} ${w.unit} visited **${count(before.visited)} of ${count(before.planned)}**, ${sharePct(before.visited, before.planned)}` +
        (previous.compare && previous.compare.planned > 0
          ? `, against ${sharePct(previous.compare.visited, previous.compare.planned)} for ${w.compareShort}.`
          : ".");
    }
  }

  const board = last.peers.find((peer) => sameHrId(peer.hrId, inputs.subject.hrId))?.coveragePct ?? null;
  const counted = roundedShare(totals.visited, totals.planned);
  const fine =
    board != null && counted != null && Math.round(board) !== counted
      ? `The KPI board's ${Math.round(board)}% is the average of the ${numberWord(last.customers.length)} ${inputs.subject.level === "district" ? "reps'" : "districts'"} rates. Counted customer by customer it is ${count(totals.visited)} of ${count(totals.planned)}.`
      : null;

  return {
    fine,
    firstHead: inputs.subject.level === "district" ? "Rep and territory" : "District manager",
    heading: `Customer counts · planned customers against customers visited, ${monthName(last.month)}`,
    note: note || null,
    rows: last.customers.map((row) => ({
      name: row.name,
      notVisited: count(row.planned - row.visited),
      note: row.note ?? "",
      pct: sharePct(row.visited, row.planned),
      planned: count(row.planned),
      visited: count(row.visited),
    })),
    total: {
      label: w.Unit,
      notVisited: count(totals.planned - totals.visited),
      pct: sharePct(totals.visited, totals.planned),
      planned: count(totals.planned),
      visited: count(totals.visited),
    },
  };
}

/** The partner a share phrase can be said about, and that partner's own territory when the district has one. */
function leadPartner(inputs: PerformanceRecordInputs) {
  const visits = inputs.doubleVisits;
  if (!visits || visits.total === 0) return null;
  const lead = [...visits.partners].sort((a, b) => b.count - a.count)[0];
  if (!lead) return null;
  const leadShare = (lead.count / visits.total) * 100;
  const periods = breakdownPeriods(inputs);
  const unit =
    inputs.subject.level === "district" && lead.hrId
      ? inputs.sales?.units.find((entry) => sameHrId(entry.holderHrId, lead.hrId)) ?? null
      : null;
  return { first: periods[0] ?? null, last: periods[periods.length - 1] ?? null, lead, leadShare, measured: periods.length > 1, unit };
}

function doubleVisitsView(inputs: PerformanceRecordInputs, w: Wording): RecordDoubleVisitsView | null {
  const visits = inputs.doubleVisits;
  if (!visits) return null;
  const sameYear = inputs.fromIso.slice(0, 4) === inputs.toIso.slice(0, 4);
  const heading = `Double visits · ${sameYear ? dayMonth(inputs.fromIso) : longDate(inputs.fromIso)} to ${sameYear ? dayMonth(inputs.toIso) : longDate(inputs.toIso)}`;
  const stats: RecordStat[] = [
    { figure: count(visits.total), label: "Double visits", small: null },
    { figure: count(visits.days), label: "Working days with one", small: `of ${count(visits.workingDays)}` },
    { figure: count(visits.morning), label: "In the morning", small: null },
    { figure: count(visits.evening), label: "In the evening", small: null },
    { figure: count(visits.pharmacy), label: "At a pharmacy", small: null },
  ];

  const sorted = [...visits.partners].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const left = sorted.filter((partner) => partner.lastWorkingDate != null && partner.lastWorkingDate <= inputs.toIso);
  const grouped = left.length >= 2;
  const named = grouped ? sorted.filter((partner) => !left.includes(partner)) : sorted;
  const rowOf = (name: string, isNamed: boolean, value: number, index: number) => ({
    bar: visits.total > 0 ? Math.min(100, (value / visits.total) * 100) : 0,
    count: count(value),
    lead: index === 0,
    name,
    named: isNamed,
    share: visits.total > 0 ? `${Math.round((value / visits.total) * 100)}%` : "",
  });
  const rows = named.map((partner, index) =>
    rowOf(
      !grouped && partner.lastWorkingDate != null && partner.lastWorkingDate <= inputs.toIso
        ? `${partner.name}, left ${dayMonth(partner.lastWorkingDate)}`
        : partner.name,
      true,
      partner.count,
      index,
    ),
  );
  if (grouped) {
    const months = new Set(left.map((partner) => (partner.lastWorkingDate as string).slice(0, 7)));
    const label =
      months.size === 1
        ? `${NumberWord(left.length)} ${w.holder}s who left in ${monthName([...months][0])}`
        : `${NumberWord(left.length)} ${w.holder}s who have left`;
    rows.push(rowOf(label, false, sum(left, (partner) => partner.count), rows.length));
  }

  let note = "";
  const lead = leadPartner(inputs);
  if (lead) {
    const phrase = sharePhrase(lead.leadShare);
    note = phrase
      ? `${phrase} double visits were with **${lead.lead.name}**.`
      : `The most were with **${lead.lead.name}**, ${Math.round(lead.leadShare)}% of them.`;
    if (lead.unit && lead.measured && lead.first && lead.last) {
      const theirs = recordPronouns(lead.lead.gender).possessive;
      note += ` ${capitalised(theirs)} ${w.part}, ${lead.unit.name}, sold **EGP ${egp(unitValue(lead.unit, lead.first))}** in ${monthName(lead.first)} and **EGP ${egp(unitValue(lead.unit, lead.last))}** in ${monthName(lead.last)}.`;
    }
    const newest = sorted
      .filter((partner) => partner.hireDate != null && partner.hireDate > inputs.fromIso && !left.includes(partner))
      .sort((a, b) => String(a.hireDate).localeCompare(String(b.hireDate)));
    if (newest.length >= 2) {
      note += ` The ${numberWord(newest.length)} newest ${w.holder}s, ${joinAnd(newest.map((partner) => partner.name))}, had **${count(sum(newest, (partner) => partner.count))}** between them.`;
    } else if (newest.length === 1 && newest[0] !== lead.lead) {
      note += ` The newest ${w.holder}, ${newest[0].name}, had **${count(newest[0].count)}**.`;
    }
  }

  const validated = visits.morning + visits.evening + visits.pharmacy;
  const waiting = visits.total - validated;
  const fine =
    waiting > 0
      ? `Morning and evening are counted on the ${count(validated)} double visits already validated. ${count(waiting)} more still ${plural(waiting, "waits", "wait")} for validation.`
      : null;

  return {
    fine,
    heading,
    note: note || null,
    rows,
    shareHead: `Share of all ${w.p.possessive} double visits`,
    stats,
    total: { count: count(visits.total), label: "All double visits" },
  };
}

function recordRows(inputs: PerformanceRecordInputs, w: Wording): Array<{ label: string; text: string }> {
  const rows: Array<{ label: string; text: string }> = [];

  if (inputs.morningFlags) {
    // The first day is the day the person joined: it is not listed as a morning nobody accounted for.
    const dates = inputs.morningFlags.dates.filter((iso) => iso !== inputs.subject.hireDate);
    let text = "No day is marked as worked in the afternoon only.";
    if (dates.length > 0) {
      const charged = inputs.morningFlags.charged;
      const outcome =
        charged > 0
          ? `${NumberWord(charged)} ${plural(charged, "was", "were")} deducted.`
          : dates.length === 1
            ? "It has not been decided and nothing was deducted."
            : "None has been decided and nothing was deducted.";
      text = `The system marked ${numberWord(dates.length)} ${plural(dates.length, "day")} as worked in the afternoon only: ${dateList(dates)}. ${outcome}`;
    }
    rows.push({ label: "Morning work", text });
  }

  if (inputs.claims) {
    const claims = inputs.claims;
    let text = "No expense claim in the period.";
    if (claims.length > 0) {
      const rejected = claims.filter((claim) => claim.status === "rejected");
      const approved = claims.filter((claim) => claim.status === "approved");
      const cut = approved.filter((claim) => claim.approved != null && claim.approved < claim.claimed - 0.5);
      const full = approved.length - cut.length;
      const pending = claims.filter((claim) => claim.status === "pending").length;
      const parts: string[] = [];
      if (rejected.length > 0) {
        parts.push(`${numberWord(rejected.length)} ${plural(rejected.length, "was", "were")} rejected (${dateList(rejected.map((claim) => claim.date))})`);
      }
      if (cut.length === 1) parts.push(`one was cut from EGP ${egp(cut[0].claimed)} to EGP ${egp(cut[0].approved as number)}`);
      else if (cut.length > 1) parts.push(`${numberWord(cut.length)} were cut`);
      if (full > 0) parts.push(`${numberWord(full)} ${plural(full, "was", "were")} approved in full`);
      if (pending > 0) parts.push(`${numberWord(pending)} ${plural(pending, "is", "are")} still pending`);
      text = `${count(claims.length)} ${plural(claims.length, "claim")}. ${capitalised(joinAnd(parts))}.`;
    }
    rows.push({ label: "Expense claims", text });
  }

  if (inputs.ownVisits) {
    const own = inputs.ownVisits;
    rows.push({
      label: `${capitalised(w.p.possessive)} own visits`,
      text:
        own.visits === 0
          ? `No visit of ${w.p.possessive} own is recorded in the period.`
          : `${count(own.visits)} ${plural(own.visits, "visit")} of ${w.p.possessive} own on ${numberWord(own.days)} ${plural(own.days, "day")}: ${count(own.morning)} in the morning, ${count(own.evening)} in the evening${own.pharmacy > 0 ? `, ${count(own.pharmacy)} at a pharmacy` : ""}.`,
    });
  }

  if (inputs.probation && (inputs.probation.endDate || inputs.probation.decision)) {
    const probation = inputs.probation;
    let text = "";
    if (probation.endDate) text = `${probation.endDate >= inputs.readOnIso ? "Ends" : "Ended"} on ${longDate(probation.endDate)}.`;
    if (probation.decision) {
      text += `${text ? " " : ""}Decision: ${probation.decision}${probation.decidedOn ? `, on ${longDate(probation.decidedOn)}` : ""}.`;
    } else {
      const feedback = probation.feedbackCount;
      text +=
        feedback === 0
          ? ` No feedback from ${w.p.possessive} manager is recorded on the case yet, and no decision has been taken.`
          : ` ${NumberWord(feedback)} feedback ${plural(feedback, "form")} from ${w.p.possessive} manager ${plural(feedback, "is", "are")} recorded on the case, and no decision has been taken.`;
    }
    rows.push({ label: "Probation", text: text.trim() });
  }

  return rows;
}

const withinRange = (value: number, others: readonly number[]) =>
  others.length > 0 && value >= Math.min(...others) && value <= Math.max(...others);

/** "Read with these facts": everything that qualifies a figure above, stated by rule. */
function fairness(inputs: PerformanceRecordInputs, w: Wording): string[] {
  const notes: string[] = [];
  const sales = inputs.sales;
  const hire = inputs.subject.hireDate;

  if (w.sinceHire && hire && dayOf(hire) > 1 && sales?.months[0]?.period === hire.slice(0, 7)) {
    notes.push(
      `${monthName(hire)} is a part month for ${w.p.object}. ${capitalised(w.p.subject)} started on the ${ordinal(dayOf(hire))} and the closing counts the whole month for the ${w.unit}.`,
    );
  }

  if (w.sinceHire) {
    const early = inputs.team.leavers
      .filter((person) => daysBetween(inputs.fromIso, person.lastWorkingDate) <= 30)
      .sort((a, b) => a.lastWorkingDate.localeCompare(b.lastWorkingDate));
    if (early.length > 0) {
      const weeks = Math.max(1, Math.ceil(daysBetween(inputs.fromIso, early[early.length - 1].lastWorkingDate) / 7));
      const who = inputs.subject.level === "district" ? plural(early.length, "rep") : plural(early.length, "person", "people");
      let note =
        `${NumberWord(early.length)} ${who} left in ${w.p.possessive} first ${numberWord(weeks)} ${plural(weeks, "week")}, on ${dateList(early.map((person) => person.lastWorkingDate))}, ` +
        `so ${early.length === 1 ? "that exit is" : `those ${numberWord(early.length)} exits are`} not ${w.p.independent}.`;
      const dates = new Set(early.map((person) => person.lastWorkingDate));
      const empty = (sales?.units ?? []).filter((unit) => !unit.bucket && !unit.holderName && unit.vacantSince != null && dates.has(unit.vacantSince));
      if (empty.length > 0) {
        note += ` ${joinAnd(empty.map((unit) => unit.name))} ${plural(empty.length, "has", "have")} had no ${w.holder} since.`;
      }
      notes.push(note);
    }
  }

  if (sales && sales.months.length >= 2) {
    const months = sales.months;
    const first = months[0];
    const last = months[months.length - 1];
    const before = months[months.length - 2];
    const targetRose = months.every((month, index) => index === 0 || month.target > months[index - 1].target);
    const compareFell = inputs.subject.level === "district" && last.compareSales < before.compareSales;
    const lineWord = inputs.subject.lineName ?? "Line";
    const parts: string[] = [];
    if (targetRose) parts.push(`The target rose every month, from EGP ${egp(first.target)} to EGP ${egp(last.target)}`);
    if (compareFell) {
      parts.push(`${parts.length > 0 ? "and " : ""}${lineWord} sales fell across the whole line in ${monthName(last.period)}`);
    }
    if (parts.length > 0) notes.push(`${parts.join(", ")}. Read the sales value and the share of target together.`);
  }

  // A district is read beside the districts of its own line; a line beside the other lines' managers.
  const peers = `the other ${inputs.subject.level === "district" && inputs.subject.lineName ? `${inputs.subject.lineName} ` : ""}${w.levelPlural}`;
  const visitsLevel = inputs.doubleVisits != null && withinRange(inputs.doubleVisits.total, inputs.doubleVisits.peerTotals);
  const planPct = inputs.planKept?.pct ?? null;
  const planLevel = planPct != null && withinRange(planPct, inputs.planKept?.peerPcts ?? []);
  if (visitsLevel && planLevel) {
    notes.push(
      `The number of ${w.p.possessive} double visits and the share of ${w.p.possessive} own weekly plan that ${w.p.subject} kept (${Math.round(planPct as number)}%) are level with ${peers}. Neither is counted against ${w.p.object} here.`,
    );
  } else if (visitsLevel) {
    notes.push(`The number of ${w.p.possessive} double visits is level with ${peers}. It is not counted against ${w.p.object} here.`);
  } else if (planLevel) {
    notes.push(
      `The share of ${w.p.possessive} own weekly plan that ${w.p.subject} kept (${Math.round(planPct as number)}%) is level with ${peers}. It is not counted against ${w.p.object} here.`,
    );
  }
  return notes;
}

function inShort(inputs: PerformanceRecordInputs, w: Wording): Array<{ label: string; text: string }> {
  const rows: Array<{ label: string; text: string }> = [];
  const sales = inputs.sales;
  if (sales && sales.months.length > 0) {
    const values = sales.months.map((month) => month.sales);
    const lower = values.length >= 2 && values.every((value, index) => index === 0 || value < values[index - 1]);
    const higher = values.length >= 2 && values.every((value, index) => index === 0 || value > values[index - 1]);
    rows.push({
      label: "Sales",
      text:
        `EGP ${egp(printedTotal(sales.months.map((month) => month.sales)))} sold against a target of EGP ${egp(printedTotal(sales.months.map((month) => month.target)))}.` +
        (lower ? " Each month was lower than the month before it." : higher ? " Each month was higher than the month before it." : ""),
    });
  }

  const months = inputs.kpiMonths ?? [];
  const standings = months
    .map((month) => ({ month, standing: kpiRank(month.peers, inputs.subject.hrId, "overallPct") }))
    .filter((entry): entry is { month: RecordKpiMonth; standing: { value: number; rank: number; of: number } } => entry.standing != null);
  if (standings.length > 0) {
    const team = `${capitalised(w.p.possessive)} team`;
    const when = standings.length > 1 ? (standings.length === 2 ? "both measured months" : "every measured month") : monthName(standings[0].month.month);
    const wide = standings.every((entry) => entry.standing.of >= 10);
    const bottom = wide && standings.every((entry) => entry.standing.of - entry.standing.rank + 1 <= 5);
    const top = wide && standings.every((entry) => entry.standing.rank <= 5);
    const latest = standings[standings.length - 1];
    const earlier = standings.length > 1 ? standings[0] : null;
    rows.push({
      label: "KPIs",
      text: bottom
        ? `${team} scored in the bottom five of all ${w.levelPlural} in ${when}.`
        : top
          ? `${team} scored in the top five of all ${w.levelPlural} in ${when}.`
          : `${team} ranked ${latest.standing.rank} of ${latest.standing.of} ${w.levelPlural} in ${monthName(latest.month.month)}` +
            (earlier ? `, and ${earlier.standing.rank} of ${earlier.standing.of} in ${monthName(earlier.month.month)}.` : "."),
    });
  }

  const lastMonth = months[months.length - 1];
  if (lastMonth && lastMonth.customers.length > 0) {
    const totals = customerTotals(lastMonth);
    if (totals.planned > 0) {
      rows.push({
        label: "Customers",
        text: `${count(totals.planned - totals.visited)} of the ${count(totals.planned)} customers ${w.p.possessive} ${inputs.subject.level === "district" ? "reps" : "teams"} planned for ${monthName(lastMonth.month)} were not visited once.`,
      });
    }
  }

  const visits = inputs.doubleVisits;
  const lead = leadPartner(inputs);
  if (visits && lead) {
    const phrase = sharePhrase(lead.leadShare);
    let text: string;
    if (phrase) {
      text = `${phrase} were with one ${w.holder}, ${lead.lead.name}`;
      const from = lead.unit && lead.first ? unitValue(lead.unit, lead.first) : 0;
      const to = lead.unit && lead.last ? unitValue(lead.unit, lead.last) : 0;
      const lost = lead.measured && from > 0 ? ((from - to) / from) * 100 : 0;
      text += lost >= 20 ? `, whose ${w.part} lost ${lost.toFixed(0)}% of its sales.` : ".";
    } else {
      text = `${count(visits.total)} on ${count(visits.days)} of ${count(visits.workingDays)} working days, with ${numberWord(visits.partners.length)} ${plural(visits.partners.length, w.holder)}.`;
    }
    rows.push({ label: "Double visits", text });
  } else if (visits) {
    rows.push({ label: "Double visits", text: `None is recorded on ${count(visits.workingDays)} working days.` });
  }
  return rows;
}

function headlineStats(inputs: PerformanceRecordInputs, w: Wording): RecordStat[] {
  const stats: RecordStat[] = [];
  const sales = inputs.sales;
  if (sales && sales.months.length > 0) {
    const reached = share(sum(sales.months, (month) => month.sales), sum(sales.months, (month) => month.target));
    stats.push({
      figure: reached == null ? "no target" : pct1(reached),
      label: `Of ${w.p.possessive} sales target reached, ${monthSpan(sales.months)}`,
      small: null,
    });
    stats.push({
      figure: String(sales.months.filter((month) => month.target > 0 && month.sales >= month.target).length),
      label: "Months on target",
      small: `of ${sales.months.length}`,
    });
    const periods = breakdownPeriods(inputs);
    if (periods.length > 1) {
      const all = [...sales.baseline, ...sales.months];
      const first = all.find((month) => month.period === periods[0]);
      const last = all.find((month) => month.period === periods[periods.length - 1]);
      const moved = first && last ? changeLabel(first.sales, last.sales) : "";
      if (moved) {
        stats.push({ figure: moved, label: `${w.Unit} sales, ${monthName(periods[0])} to ${monthName(periods[periods.length - 1])}`, small: null });
      }
    }
  }
  const months = inputs.kpiMonths ?? [];
  const lastMonth = months[months.length - 1];
  const standing = lastMonth ? kpiRank(lastMonth.peers, inputs.subject.hrId, "overallPct") : null;
  if (lastMonth && standing) {
    stats.push({
      figure: String(standing.rank),
      label: `${capitalised(w.levelPlural)}, ${monthName(lastMonth.month)} KPI score`,
      small: `of ${standing.of}`,
    });
  }
  return stats;
}

/** The whole paper, from the figures. PURE. */
export function buildPerformanceRecord(inputs: PerformanceRecordInputs): PerformanceRecordView {
  const w = wordingOf(inputs);
  const { subject } = inputs;
  const sales = inputs.sales;
  const days = daysBetween(inputs.fromIso, inputs.toIso) + 1;
  const weeks = Math.max(1, Math.round(days / 7));
  const onProbation = w.sinceHire && subject.probationEndDate != null && inputs.toIso <= subject.probationEndDate;
  const eyebrow = onProbation
    ? `Probation period · First ${numberWord(weeks)} ${plural(weeks, "week")}`
    : w.sinceHire
      ? `Since joining · First ${numberWord(weeks)} ${plural(weeks, "week")}`
      : `Period under review · ${NumberWord(weeks)} ${plural(weeks, "week")}`;

  const role =
    subject.lineName == null
      ? `${subject.jobTitle}.`
      : subject.level === "district" && subject.districtName
        ? `${subject.jobTitle} for the ${subject.lineName} line in ${subject.districtName}.`
        : `${subject.jobTitle} for the ${subject.lineName} line.`;
  const span = w.sinceHire
    ? `This record covers ${w.p.possessive} work from ${w.p.possessive} first day, ${longDate(inputs.fromIso)}, to ${longDate(inputs.toIso)}.`
    : `This record covers ${w.p.possessive} work from ${longDate(inputs.fromIso)} to ${longDate(inputs.toIso)}.`;

  const facts: Array<{ label: string; value: string }> = [
    { label: "Full name", value: subject.fullName },
    { label: "Position", value: subject.lineName ? `${subject.jobTitle}, ${subject.lineName}` : subject.jobTitle },
  ];
  if (subject.level === "district" && subject.districtName) facts.push({ label: "District", value: subject.districtName });
  if (subject.managerName) {
    facts.push({ label: "Reports to", value: subject.managerRole ? `${subject.managerName}, ${subject.managerRole}` : subject.managerName });
  }
  facts.push({
    label: "Team",
    value:
      subject.level === "district"
        ? `${NumberWord(inputs.team.reps)} ${plural(inputs.team.reps, "rep")}, ${numberWord(inputs.team.units)} ${plural(inputs.team.units, "territory", "territories")}`
        : `${NumberWord(inputs.team.units)} ${plural(inputs.team.units, "district")}, ${count(inputs.team.reps)} ${plural(inputs.team.reps, "rep")}`,
  });
  if (subject.hireDate) facts.push({ label: "Hired", value: longDate(subject.hireDate) });
  if (subject.probationEndDate && subject.probationEndDate >= inputs.fromIso) {
    facts.push({
      label: subject.probationEndDate >= inputs.readOnIso ? "Probation ends" : "Probation ended",
      value: longDate(subject.probationEndDate),
    });
  }

  const products =
    sales && sales.months.length > 0 && sales.products.some((product) => product.target > 0)
      ? {
          cells: sales.products
            .filter((product) => product.target > 0)
            .slice(0, 3)
            .map((product) => ({
              detail: `EGP ${egp(product.sales)} of ${egp(product.target)}`,
              figure: pct1((product.sales / product.target) * 100),
              label: product.name,
              small: null,
            })),
          heading: `By product · share of target reached, ${monthSpan(sales.months)}`,
        }
      : null;

  const kpis = kpiView(inputs, w);
  const records = recordRows(inputs, w);

  const notRead: string[] = [];
  if (inputs.sales == null) notRead.push("Sales: the Monthly Closing could not be read.");
  else if (inputs.sales.months.length === 0) notRead.push("Sales: no month of the period has a published closing yet.");
  if (inputs.kpiMonths == null) notRead.push("KPIs and customer counts: the KPI board could not be read.");
  else if (inputs.kpiMonths.length === 0) {
    notRead.push("KPIs and customer counts: the period holds no complete month, so the KPI board is not read.");
  } else if (!kpis) notRead.push(`KPIs: the KPI board holds no row for ${subject.name} in ${monthName(inputs.kpiMonths[inputs.kpiMonths.length - 1].month)}.`);
  if (inputs.doubleVisits == null) notRead.push("Double visits: Phoenix CRM visits could not be read.");
  if (inputs.morningFlags == null) notRead.push("Morning work: the half-day review could not be read.");
  if (inputs.claims == null) notRead.push("Expense claims could not be read.");
  if (inputs.planKept == null) notRead.push(`The share of ${w.p.possessive} own weekly plan kept could not be read.`);

  const sourceParts: string[] = [];
  if (sales && sales.months.length > 0) {
    const all = [...sales.baseline, ...sales.months];
    sourceParts.push(`the published Monthly Closing for ${monthName(all[0].period)} to ${monthName(all[all.length - 1].period)} ${all[all.length - 1].period.slice(0, 4)}`);
  }
  if (inputs.kpiMonths && inputs.kpiMonths.length > 0) {
    sourceParts.push(`the KPI board for ${joinAnd(inputs.kpiMonths.map((month) => monthName(month.month)))}`);
  }
  if (inputs.doubleVisits || inputs.ownVisits || inputs.planKept) sourceParts.push("Phoenix CRM visits and plans");
  const tail: string[] = [];
  if (inputs.claims) tail.push("expense claims");
  if (inputs.probation) tail.push("the probation case");
  const sourceList = [...sourceParts, ...(tail.length > 0 ? [joinAnd(tail)] : [])];

  const sameYear = inputs.fromIso.slice(0, 4) === inputs.toIso.slice(0, 4);
  const shortDay = (iso: string, withYear: boolean) => `${dayOf(iso)} ${monthShort(iso)}${withYear ? ` ${iso.slice(0, 4)}` : ""}`;
  const safeName = subject.name.replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim() || "Manager";

  return {
    customers: customersView(inputs, w),
    doubleVisits: doubleVisitsView(inputs, w),
    eyebrow,
    facts,
    fairness: fairness(inputs, w),
    fileName: `Performance Record - ${safeName} - ${shortDay(inputs.fromIso, !sameYear)} to ${shortDay(inputs.toIso, true)}.pdf`,
    heading: "Performance record",
    inShort: inShort(inputs, w),
    kpis,
    lead: `${role} ${span} Every figure is the one the system holds today.`,
    mastheadSubtitle: `Human Resources · Head Office · ${monthName(inputs.readOnIso)} ${inputs.readOnIso.slice(0, 4)}`,
    mastheadTitle: "Performance Record",
    name: subject.name,
    notRead,
    products,
    records: records.length > 0 ? { heading: "Other records on file", rows: records } : null,
    sales: salesView(inputs, w),
    sources:
      sourceList.length > 0
        ? `Sources: ${sourceList.join(", ")}. Read on ${longDate(inputs.readOnIso)}.`
        : `Read on ${longDate(inputs.readOnIso)}.`,
    stats: headlineStats(inputs, w),
    title: `Performance Record — ${subject.name} — ${sameYear ? dayMonth(inputs.fromIso) : longDate(inputs.fromIso)} to ${longDate(inputs.toIso)}`,
    units: unitsView(inputs, w),
  };
}
