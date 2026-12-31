/**
 * A REP'S INCENTIVE COUNTS THE REP'S OWN MONTHS, AGAINST THE WHOLE SEMESTER'S TARGET (owner, 24 Dec 2026).
 *
 * The engine answers "who holds this area now", so it gives a seat's whole history to today's holder. A rep
 * hired in November was shown an incentive on the sales the previous rep made from July to October, and a rep
 * who changed line kept both the old line's months and the new seat's. His answers: the previous rep's sales
 * do not count ("No, only his own"); they are compared with the "Whole semester's target"; and "if she got the
 * full semester target, even if not attended the full semester … she rewards the whole incentive".
 *
 * "Whole semester" includes the months whose closing is not published yet, as a target with no sales (owner, the
 * same day). `targetsOfOpenMonths` cuts them and `measureRepSemester` adds them.
 *
 * So, month by month: a month the rep held a seat brings that seat's sales and target, on whatever line it was;
 * a month the rep held none brings only the target of the seat held today, with no sales. Who held a seat in a
 * month is seat-tenure-credit.ts, the leaderboards' own rule. Pure: every read is passed in.
 */
import { hrIdsMatch } from "@/lib/hr-id";
import { measurePediaAchievement, type PediaAchievementMeasurement, type PediaAchievementRow } from "@/lib/incentives/pedia-achievement";
import { periodMonthLabel, semesterPeriods, type PeriodKey, type SemesterKey } from "@/lib/incentives/semester";
import { periodEndDate } from "@/lib/sales/closing-performance-review";
import type { AchievementRow } from "@/lib/sales/monthly-targets";
import { creditRepRowsByTenure, seatHolderOn, type SeatTenure } from "@/lib/sales/seat-tenure-credit";

export type RepOwnMonths = {
  /** Own months with their sales and target; every other month of today's seat with its target alone. */
  rows: AchievementRow[];
  /** The months the rep held a rep seat, ascending. */
  held: PeriodKey[];
};

export function repOwnMonths(input: { hrId: string; rows: readonly AchievementRow[]; tenure: SeatTenure }): RepOwnMonths {
  const { hrId, tenure } = input;
  const repSeats = new Set(input.rows.map((row) => row.repSeatId).filter(Boolean));
  const mySeats = [
    ...new Set(
      tenure.stretches
        .filter((stretch) => repSeats.has(stretch.seatId) && hrIdsMatch(stretch.occupantHrId, hrId))
        .map((stretch) => stretch.seatId),
    ),
  ];
  const held = [...new Set(input.rows.map((row) => row.period))]
    .filter((period) => {
      const asOf = periodEndDate(period);
      return Boolean(asOf) && mySeats.some((seatId) => hrIdsMatch(seatHolderOn(tenure, seatId, asOf as string), hrId));
    })
    .sort();
  const heldSet = new Set(held);

  const own = creditRepRowsByTenure(input.rows, tenure).filter((row) => hrIdsMatch(row.repHrId, hrId));
  const targetOnly = input.rows
    .filter((row) => hrIdsMatch(row.repHrId, hrId) && !heldSet.has(row.period) && row.repSeatId)
    .map((row) => ({ ...row, actualUnits: 0, actualValue: 0 }));
  return { held, rows: [...own, ...targetOnly] };
}

/**
 * The months whose closing is not published, as their TARGET ALONE (owner, 24 Dec 2026: "put December's target too
 * and leave it empty until the closing comes out"). Their sales are zeroed here, on the server, because the sales
 * of an unpublished month appear nowhere.
 */
export function targetsOfOpenMonths(rows: readonly AchievementRow[], isPublished: (row: AchievementRow) => boolean): AchievementRow[] {
  return rows
    .filter((row) => !isPublished(row) && (row.targetValue ?? 0) > 0)
    .map((row) => ({ ...row, achievementUnits: null, achievementValue: null, actualUnits: 0, actualValue: 0, hasActual: false }));
}

/**
 * A rep's semester so far: the published sales over the target of the WHOLE semester, the months still to be
 * published included. The Incentive tab and the Incentives board both score a rep through this one function.
 */
export function measureRepSemester(input: {
  openTargets: readonly PediaAchievementRow[];
  rows: readonly PediaAchievementRow[];
  semester: SemesterKey;
}): PediaAchievementMeasurement {
  return measurePediaAchievement({ rows: [...input.rows, ...input.openTargets], windowPeriods: semesterPeriods(input.semester) });
}

/** What the tab says about the months still to be published: whose target is already counted, and which have none. */
export function describeOpenTargets(input: {
  openTargets: ReadonlyArray<Pick<PediaAchievementRow, "period">>;
  /** The semester's months with no published figure for this rep. */
  unpublished: readonly PeriodKey[];
}): string | null {
  const names = (periods: readonly PeriodKey[]) => periods.map((period) => periodMonthLabel(period).slice(0, -5)).join(", ");
  const counted = input.unpublished.filter((period) => input.openTargets.some((row) => row.period === period));
  const none = input.unpublished.filter((period) => !counted.includes(period));
  if (counted.length === 0) return null;
  return [
    `Your achievement is measured on the whole semester's target, ${names(counted)} included. The sales of ${names(counted)} are added when the closing is published.`,
    none.length > 0 ? `No target is set yet for ${names(none)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** What the tab says when some of the window's months were not the rep's, or were on another line. */
export function describeOwnMonths(input: {
  held: readonly PeriodKey[];
  /** The line of each own month, by name. */
  lines: ReadonlyMap<PeriodKey, string>;
  windowPeriods: readonly PeriodKey[];
}): string | null {
  const mine = input.windowPeriods.filter((period) => input.held.includes(period));
  const parts: string[] = [];
  if (mine.length < input.windowPeriods.length) {
    parts.push(
      mine.length === 0
        ? "No month you worked is published yet, so no sales are counted for you so far."
        : `Your own sales are counted: ${mine.map(periodMonthLabel).join(", ")}.`,
      `${mine.length === 0 ? "Your sales" : "They"} are measured against the target of the whole semester, and reaching it earns the whole incentive.`,
    );
  }
  if (new Set(mine.map((period) => input.lines.get(period)).filter(Boolean)).size > 1) {
    parts.push("Each month counts on the line you worked that month.");
  }
  return parts.length > 0 ? parts.join(" ") : null;
}
