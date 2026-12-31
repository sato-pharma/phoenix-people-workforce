/**
 * ONE REP'S ROW ON THE INCENTIVES BOARD — the rep's own Incentive tab, worked out by the tab's own functions.
 *
 * Nothing here is a second rule: the window is `resolveIncentiveWindow`, sales and target are
 * `measureRepSemester` over the rep's own months and the whole semester's target, the salary is `resolveIncentiveSalary`, and the EGP is
 * the owner-locked curve through `calculateIncentive2026` or `calculatePediaSplitIncentive`. The order is the
 * order `getMedicalRepPortalData` (src/lib/employee-portal/service.ts) uses, so a board figure and the figure
 * the rep reads are the same number. Pure: every read is passed in.
 */
import type { BoardIncentive, BoardMonth, BoardRep } from "@/lib/incentives/incentive-board";
import { measurePediaAchievement, type PediaAchievementRow } from "@/lib/incentives/pedia-achievement";
import { calculatePediaSplitIncentive, pediaSplitApplies, type IncentiveSalaryBasis } from "@/lib/incentives/pedia-split";
import { resolveIncentiveSalary, type IncentiveSalaryMonths } from "@/lib/incentives/salary-month";
import { measureRepSemester } from "@/lib/incentives/rep-own-months";
import { calculateIncentive2026 } from "@/lib/incentives/scheme-2026";
import { resolveIncentiveWindow, type PeriodKey, type SemesterKey } from "@/lib/incentives/semester";

export type BoardScore = Pick<BoardRep, "achievement" | "incentive" | "incentiveMissing" | "months" | "salaryNote" | "sales" | "target">;

const fraction = (sales: number, target: number) => (target > 0 ? sales / target : null);

export function scoreBoardRep(input: {
  /** The months the rep held a rep seat. */
  held: readonly PeriodKey[];
  hireDate: string | null;
  /** The line on the rep's record today. */
  line: string | null;
  months: IncentiveSalaryMonths;
  /** The months whose closing is not published: their target, with no sales. */
  openTargets: readonly PediaAchievementRow[];
  payslips: Parameters<typeof resolveIncentiveSalary>[0]["payslips"];
  /** The semester's months, ascending: the board's columns. */
  periods: readonly PeriodKey[];
  /** The months this rep's own line has published. */
  publishedForLine: ReadonlySet<PeriodKey>;
  rows: readonly PediaAchievementRow[];
  /** Today's fixed salary, whole: the curve reads the base salary from it. */
  salary: IncentiveSalaryBasis & { baseSalary: number };
  semester: SemesterKey;
  todayPeriod: PeriodKey;
}): BoardScore {
  const { held, rows, semester, todayPeriod } = input;
  const window = resolveIncentiveWindow({
    periods: rows.map((row) => row.period),
    semester,
    serviceStart: input.hireDate,
    todayPeriod,
  });
  const present = window?.present ?? [];
  const total = measureRepSemester({ openTargets: input.openTargets, rows, semester });

  const months = input.periods.map((period): BoardMonth => {
    const month = measurePediaAchievement({ rows, windowPeriods: [period] });
    const hasRows = present.includes(period);
    if (!held.includes(period) && !hasRows && !input.publishedForLine.has(period)) {
      const { totalTarget } = measurePediaAchievement({ rows: input.openTargets, windowPeriods: [period] });
      return { achievement: null, period, sales: 0, state: "open", target: totalTarget };
    }
    return {
      achievement: fraction(month.totalSales, month.totalTarget),
      period,
      sales: month.totalSales,
      state: held.includes(period) ? "own" : hasRows ? "target_only" : "none",
      target: month.totalTarget,
    };
  });

  const salary = resolveIncentiveSalary({
    months: input.months,
    payslips: input.payslips,
    semester,
    today: { baseSalary: input.salary.baseSalary, line: input.line },
    todayPeriod,
  });
  const score = {
    achievement: fraction(total.totalSales, total.totalTarget),
    months,
    salaryNote: salary.note,
    sales: total.totalSales,
    target: total.totalTarget,
  };
  if (!(total.totalTarget > 0)) return { ...score, incentive: null, incentiveMissing: "No target yet" };
  if (!(salary.baseSalary > 0)) return { ...score, incentive: null, incentiveMissing: "No salary on file" };

  const basis = { ...input.salary, baseSalary: salary.baseSalary };
  const single = calculateIncentive2026({ ...basis, achievementPercent: total.totalAchievementPercent });
  if (!pediaSplitApplies({ line: salary.line, semester })) {
    const incentive: BoardIncentive = {
      fullAmount: single.semesterTargetIncentive,
      payoutEgp: single.payoutAmount,
      payoutPercentage: single.payoutPercentage,
      split: null,
    };
    return { ...score, incentive, incentiveMissing: null };
  }
  const split = calculatePediaSplitIncentive({
    ...basis,
    satoAchievementPercent: total.satoAchievementPercent,
    totalAchievementPercent: total.totalAchievementPercent,
  });
  return {
    ...score,
    incentive: {
      fullAmount: split.semesterTargetIncentive,
      payoutEgp: split.payoutAmount,
      payoutPercentage: split.payoutPercentage,
      split: {
        satoAchievement: fraction(total.satoSales, total.satoTarget),
        satoHalf: split.satoHalfAmount,
        satoHalfWithheld: split.satoHalfWithheld,
        totalHalf: split.totalHalfAmount,
      },
    },
    incentiveMissing: null,
  };
}
