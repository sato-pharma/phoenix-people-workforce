/**
 * WHICH SALARY A FINISHED SEMESTER'S INCENTIVE IS WORKED OUT ON (owner, 23 Dec 2026: "Leave it open for
 * me to choose or add from the system. But mainly, when we transfer the incentive, we transfer to all of
 * them at once").
 *
 * A finished semester stays on the Incentive tab until the month it is paid in, so a raise or a line move
 * after it ended used to change its figure. The Super Admin picks ONE salary month per semester, for
 * everybody; base salary and line are then read from each person's own payslip of that month. Until he
 * picks, or where a person has no payslip for it, the figure uses today's salary and the tab says so.
 *
 * Pure: the clock, the choice and the payslips are passed in. The payout curve (scheme-2026.ts) and the
 * 70% basic rate (payroll/policy.ts) are owner-locked and are not touched here.
 */
import {
  isPeriodKey,
  isSemesterFinished,
  periodMonthLabel,
  resolveSemesterKey,
  semesterLabel,
  semesterPayPeriod,
  semesterPeriods,
  type PeriodKey,
  type SemesterKey,
} from "./semester.ts";

/** The chosen salary month of each semester that has one: `{ "2026-S2": "2026-12" }`. */
export type IncentiveSalaryMonths = Record<SemesterKey, PeriodKey>;

/** The months he can pick: the semester's own six, then on through the month it is paid in. */
export function incentiveSalaryMonthOptions(semester: SemesterKey): PeriodKey[] {
  const periods = semesterPeriods(semester);
  const payPeriod = semesterPayPeriod(semester);
  const [payYear, payMonth] = payPeriod.split("-").map(Number);
  const monthAfterEnd = payMonth === 2 ? `${payYear}-01` : `${payYear}-07`;
  return [...periods, monthAfterEnd, payPeriod];
}

/** The stored value, keeping only a real semester with a month it may use. */
export function parseIncentiveSalaryMonths(value: unknown): IncentiveSalaryMonths {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [SemesterKey, PeriodKey] =>
        isSemesterKey(entry[0]) && isPeriodKey(entry[1] as string) && incentiveSalaryMonthOptions(entry[0]).includes(entry[1] as string),
    ),
  );
}

export function isSemesterKey(value: string): value is SemesterKey {
  return /^\d{4}-S[12]$/.test(value) && resolveSemesterKey(semesterPeriods(value)[0]) === value;
}

export type IncentiveSalary = {
  baseSalary: number;
  line: string | null;
  /** Said on the tab under a finished semester. Null while the semester is still running. */
  note: string | null;
};

type PayslipSalary = {
  baseSalary: number;
  line?: string | null;
  month?: number | null;
  year?: number | null;
};

export function resolveIncentiveSalary(input: {
  /** Null when the choice could not be read. */
  months: IncentiveSalaryMonths | null;
  /** Null when they could not be read. */
  payslips: readonly PayslipSalary[] | null;
  /**
   * True for a manager, whose sales are read from the closing of the line he is on TODAY. The rule must
   * follow the sales it scores, so his line stays today's too and only his salary comes from the payslip.
   */
  salesFollowTodaysLine?: boolean;
  semester: SemesterKey | null | undefined;
  today: { baseSalary: number; line: string | null };
  todayPeriod: PeriodKey;
}): IncentiveSalary {
  const { months, semester, today } = input;
  if (!semester || !isSemesterFinished(semester, input.todayPeriod)) return { ...today, note: null };
  if (!months) {
    return { ...today, note: "The salary month could not be read just now, so this uses today's salary. Reload the page to try again." };
  }
  const month = months[semester];
  if (!month) {
    return { ...today, note: `This uses today's salary: the salary month for ${semesterLabel(semester)} has not been chosen yet.` };
  }
  if (!input.payslips) {
    return { ...today, note: "The payslips could not be read just now, so this uses today's salary. Reload the page to try again." };
  }
  const payslip = input.payslips.find(
    (row) => row.baseSalary > 0 && `${row.year}-${String(row.month ?? "").padStart(2, "0")}` === month,
  );
  if (!payslip) {
    return { ...today, note: `No payslip was found for ${periodMonthLabel(month)}, so this uses today's salary.` };
  }
  const payslipLine = payslip.line?.trim() || today.line;
  if (input.salesFollowTodaysLine && payslipLine !== today.line) {
    return {
      baseSalary: payslip.baseSalary,
      line: today.line,
      note: `This uses the salary on the ${periodMonthLabel(month)} payslip, with the line and sales of today, because the line has changed since.`,
    };
  }
  return {
    baseSalary: payslip.baseSalary,
    line: payslipLine,
    note: `This uses the salary and line on the ${periodMonthLabel(month)} payslip.`,
  };
}
