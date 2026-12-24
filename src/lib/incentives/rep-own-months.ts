/**
 * A REP'S INCENTIVE COUNTS THE REP'S OWN MONTHS, AGAINST THE WHOLE SEMESTER'S TARGET (owner, 24 Dec 2026).
 *
 * The engine answers "who holds this area now", so it gives a seat's whole history to today's holder. A rep
 * hired in November was shown an incentive on the sales the previous rep made from July to October, and a rep
 * who changed line kept both the old line's months and the new seat's. His answers: the previous rep's sales
 * do not count ("No, only his own"); they are compared with the "Whole semester's target"; and "if she got the
 * full semester target, even if not attended the full semester … she rewards the whole incentive".
 *
 * So, month by month: a month the rep held a seat brings that seat's sales and target, on whatever line it was;
 * a month the rep held none brings only the target of the seat held today, with no sales. Who held a seat in a
 * month is seat-tenure-credit.ts, the leaderboards' own rule. Pure: every read is passed in.
 */
import { hrIdsMatch } from "@/lib/hr-id";
import { periodMonthLabel, type PeriodKey } from "@/lib/incentives/semester";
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
