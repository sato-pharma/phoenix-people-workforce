/**
 * THE INCENTIVES BOARD — the shapes and the arithmetic the screen does while it filters.
 *
 * Owner, 24 Dec 2026: every rep's incentive on one page, month by month (sales, target, achievement), the
 * semester so far at the end, the value in EGP, and filters by who earns one, line, area, brick and district
 * manager.
 *
 * TWO SETS OF FIGURES, AND THEY ARE NEVER ADDED TO EACH OTHER:
 *   - a REP's row is the rep's own Incentive tab (incentive-board-score.ts): own months, the whole target;
 *   - a LINE, area or manager figure is the published closing (`closing` below). Adding reps up would count a
 *     target twice wherever a rep joined mid-semester, because the new rep carries the target of the months
 *     the previous rep worked.
 *
 * Client-safe and pure: no clock, no database.
 */

/** A month of one rep's row. */
export type BoardMonthState =
  /** The rep held a seat that month: sales and target are the rep's own. */
  | "own"
  /** Another person's month: no sales are counted, and its target still is (owner, 24 Dec 2026). */
  | "target_only"
  /** The line's closing of that month is not published: its target counts, and its sales are left empty. */
  | "open"
  /** Published, and neither sales nor target belong to this rep. */
  | "none";

export type BoardMonth = {
  /** A fraction, 0.5 for 50%. Null when there is no target to divide by, never 0. */
  achievement: number | null;
  period: string;
  sales: number;
  state: BoardMonthState;
  target: number;
};

export type BoardIncentive = {
  /** Two months of basic salary: what 100% of the scheme is worth to this rep. */
  fullAmount: number;
  payoutEgp: number;
  /** Share of `fullAmount`, as a percentage. */
  payoutPercentage: number;
  /** The Pedia rule's two halves. Null on every other line. */
  split: { satoAchievement: number | null; satoHalf: number; satoHalfWithheld: boolean; totalHalf: number } | null;
};

export type BoardRep = {
  /** Every (line, area) pair of the seat held today, as `line|AREA`. */
  areaPairs: string[];
  areaNames: string[];
  achievement: number | null;
  hasPhoto: boolean;
  hrId: string;
  /** Null when it cannot be worked out: `incentiveMissing` says why. */
  incentive: BoardIncentive | null;
  incentiveMissing: string | null;
  lineCode: string | null;
  lineLabel: string;
  managerKey: string;
  managerLabel: string;
  months: BoardMonth[];
  name: string;
  /** Said under a finished semester only: which salary the figure uses. */
  salaryNote: string | null;
  sales: number;
  target: number;
};

/** One month of one area of the published closing, under the manager the closing credits it to. */
export type ClosingCell = {
  areaCode: string;
  lineCode: string;
  managerKey: string;
  /** The month is not published on this line: this is its target alone. */
  open?: boolean;
  period: string;
  sales: number;
  target: number;
};

export type BoardOption = { label: string; value: string };
export type BoardPlaceOption = BoardOption & { pairs: string[] };
export type BoardManagerOption = BoardOption & { lineCodes: string[] };

export type IncentiveBoardData = {
  areas: BoardPlaceOption[];
  bricks: BoardPlaceOption[];
  closing: ClosingCell[];
  /** People credited with sales this semester who are no longer active reps, so have no row here. */
  formerReps: number;
  lines: BoardOption[];
  managers: BoardManagerOption[];
  months: Array<{ label: string; period: string }>;
  /** Months of the semester still to be published, by name, with the lines when it is not all of them. */
  pendingMonths: string[];
  reps: BoardRep[];
  semester: string;
  semesterFinished: boolean;
  semesterLabel: string;
  semesterOptions: BoardOption[];
};

export type BoardShow = "all" | "earning" | "not_earning";

export type BoardFilters = {
  area: string;
  brick: string;
  line: string;
  manager: string;
  query: string;
  show: BoardShow;
};

export const EMPTY_BOARD_FILTERS: BoardFilters = { area: "", brick: "", line: "", manager: "", query: "", show: "all" };

export const areaPair = (lineCode: string, areaCode: string) =>
  `${lineCode.trim().toLowerCase()}|${areaCode.trim().toUpperCase()}`;

/** The line|area pairs the area and brick filters leave in view. Null = no such filter is on. */
function pairsInView(filters: BoardFilters, data: Pick<IncentiveBoardData, "areas" | "bricks">): Set<string> | null {
  const area = filters.area ? (data.areas.find((option) => option.value === filters.area)?.pairs ?? []) : null;
  const brick = filters.brick ? (data.bricks.find((option) => option.value === filters.brick)?.pairs ?? []) : null;
  if (area && brick) return new Set(area.filter((pair) => brick.includes(pair)));
  if (area) return new Set(area);
  return brick ? new Set(brick) : null;
}

export const earnsIncentive = (rep: Pick<BoardRep, "incentive">) => (rep.incentive?.payoutEgp ?? 0) > 0;

const searchText = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

export function repsInView(data: IncentiveBoardData, filters: BoardFilters): BoardRep[] {
  const pairs = pairsInView(filters, data);
  const words = searchText(filters.query).split(" ").filter(Boolean);
  return data.reps.filter((rep) => {
    if (filters.line && rep.lineCode !== filters.line) return false;
    if (filters.manager && rep.managerKey !== filters.manager) return false;
    if (pairs && !rep.areaPairs.some((pair) => pairs.has(pair))) return false;
    if (filters.show === "earning" && !earnsIncentive(rep)) return false;
    if (filters.show === "not_earning" && earnsIncentive(rep)) return false;
    const name = searchText(rep.name);
    return words.every((word) => name.includes(word));
  });
}

/** The closing cells the line, manager, area and brick filters leave. A name or "earning" filter is about reps only. */
export function closingInView(data: IncentiveBoardData, filters: BoardFilters): ClosingCell[] {
  const pairs = pairsInView(filters, data);
  return data.closing.filter(
    (cell) =>
      (!filters.line || cell.lineCode === filters.line) &&
      (!filters.manager || cell.managerKey === filters.manager) &&
      (!pairs || pairs.has(areaPair(cell.lineCode, cell.areaCode))),
  );
}

export type ClosingFigure = { achievement: number | null; sales: number; target: number };
/** `published` is "some" when the figure adds up lines and only part of them have published the month. */
export type ClosingMonthFigure = ClosingFigure & { published: "all" | "none" | "some" };
export type ClosingSummary = ClosingFigure & { months: Map<string, ClosingMonthFigure> };

/**
 * Closing cells added up the way the Monthly Closing grades them: inside a month every pound over the target;
 * across months only a month that carries a target counts in the percentage. A month still to be published adds its
 * target and no sales, so the semester is over its whole target (owner, 24 Dec 2026). The same rule as `totalRows` in
 * src/lib/sales/vs-target.ts, which cannot be shipped to a browser; tests/incentive-board.test.ts holds the
 * two to one answer.
 */
export function sumClosing(cells: readonly ClosingCell[]): ClosingSummary {
  const months = new Map<string, ClosingMonthFigure>();
  for (const cell of cells) {
    const published = cell.open ? "none" : "all";
    const month: ClosingMonthFigure = months.get(cell.period) ?? { achievement: null, published, sales: 0, target: 0 };
    if (month.published !== published) month.published = "some";
    month.sales += cell.sales;
    month.target += cell.target;
    months.set(cell.period, month);
  }
  let sales = 0;
  let target = 0;
  let graded = 0;
  for (const month of months.values()) {
    month.achievement = month.published !== "none" && month.target > 0 ? month.sales / month.target : null;
    sales += month.sales;
    target += month.target;
    if (month.target > 0) graded += month.sales;
  }
  return { achievement: target > 0 ? graded / target : null, months, sales, target };
}

/** "name", "incentive", "achievement", or a month's period. */
export type BoardSortKey = string;
export type BoardSort = { direction: "asc" | "desc"; key: BoardSortKey };

export const DEFAULT_BOARD_SORT: BoardSort = { direction: "desc", key: "achievement" };

/** A rep with nothing to sort by goes last in both directions. Ties fall to the name. */
export function sortReps(reps: readonly BoardRep[], sort: BoardSort): BoardRep[] {
  const factor = sort.direction === "asc" ? 1 : -1;
  const byName = (a: BoardRep, b: BoardRep) => a.name.localeCompare(b.name);
  if (sort.key === "name") return [...reps].sort((a, b) => factor * byName(a, b));
  const valueOf = (rep: BoardRep): number | null => {
    if (sort.key === "incentive") return rep.incentive?.payoutEgp ?? null;
    if (sort.key === "achievement") return rep.achievement;
    const month = rep.months.find((item) => item.period === sort.key);
    return month?.state === "own" ? month.achievement : null;
  };
  return [...reps].sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    if (left === null || right === null) return left === right ? byName(a, b) : left === null ? 1 : -1;
    return factor * (left - right) || byName(a, b);
  });
}
