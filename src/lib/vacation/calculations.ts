import { addDaysToDateOnly, addYearsToDateOnly, parseDateOnly, toDateOnlyString } from "../date-only.ts";
import { continuousServiceStartDate } from "../employees/continuous-service.ts";
import { countHrWorkingDays, isHrWorkingDayPart } from "@/lib/hr-calendar/calendar-logic";
import type { HrWeeklyOffPolicy } from "@/lib/hr-calendar/types";
import type {
  VacationBalanceSnapshot,
  VacationDayPart,
  VacationPaymentStatus,
  VacationRequestStatus,
  VacationType,
  VacationUnpaidReason,
} from "./types.ts";
import {
  VACATION_DAY_PARTS,
  VACATION_PAYMENT_STATUSES,
  VACATION_STATUSES,
  VACATION_TYPES,
} from "./types.ts";

const firstYearAnnualEntitlementDays = 15;
const standardAnnualEntitlementDays = 21;
const emergencyAnnualEntitlementDays = 6;
const monthsInYear = 12;

/**
 * Employees whose annual/emergency leave balance resets on the calendar year
 * (Jan 1) instead of their hire anniversary. This is a per-employee exception,
 * not a policy change — added for A-7 per explicit owner instruction on
 * 2026-07-09. Every other employee keeps the hire-anniversary reset below.
 */
const calendarYearVacationResetHrIds = new Set(["a-7"]);

function usesCalendarYearVacationReset(employeeHrId: string | null | undefined) {
  return calendarYearVacationResetHrIds.has(String(employeeHrId ?? "").trim().toLowerCase());
}
/**
 * A full day or a morning off today is asked for before this hour, Cairo time; from it on, the day is unpaid
 * (owner, 31 Dec 2026: "IF AFTER 11 AM UNPAID"; it was 10:00). Every text that names the hour is built from it.
 */
export const EMERGENCY_CUTOFF_HOUR = 11;
export const EMERGENCY_CUTOFF_LABEL = `${EMERGENCY_CUTOFF_HOUR}:00 AM`;
const vacationPolicyTimeZone = "Africa/Cairo";

/** Exported for buildEmployeeEligibilityRows, which reads a balance off a snapshot it already has. */
export function roundDays(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function splitVacationPayment(input: {
  balanceBeforeDays: number;
  durationDays: number;
  entitlementDays: number;
  movedInDays: number;
  periodEnd: string | null;
  periodStart: string | null;
  usedPaidDays: number;
}): VacationBalanceSnapshot {
  const paidDurationDays = roundDays(Math.min(input.durationDays, Math.max(0, input.balanceBeforeDays)));
  const unpaidDurationDays = roundDays(Math.max(0, input.durationDays - paidDurationDays));
  return {
    balanceAfterDays: roundDays(Math.max(0, input.balanceBeforeDays - paidDurationDays)),
    balanceBeforeDays: roundDays(input.balanceBeforeDays),
    entitlementDays: roundDays(input.entitlementDays),
    ...(input.movedInDays > 0 ? { movedInDays: input.movedInDays } : {}),
    paidDurationDays,
    paymentStatus: unpaidDurationDays > 0 && paidDurationDays > 0 ? "partial" : unpaidDurationDays > 0 ? "unpaid" : "paid",
    periodEnd: input.periodEnd,
    periodStart: input.periodStart,
    unpaidDurationDays,
    unpaidReason: unpaidDurationDays > 0 ? "insufficient_balance" : null,
    usedPaidDays: roundDays(input.usedPaidDays),
  };
}

function dateOnlyOrNull(value: string | null | undefined) {
  const parsed = parseDateOnly(value);
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

function addMonthsToDateOnly(value: string | null | undefined, months: number) {
  const date = dateOnlyOrNull(value);
  if (!date) return null;
  // Clamped to the target month's last day, the rule completedMonthsBetween already keeps (31 Jan
  // completes on 28 Feb). setMonth alone rolls a day the month does not have into the NEXT month:
  // 31 Aug + 6 months read 3 Mar, so a joiner's first six months ran three days long.
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  date.setDate(Math.min(day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()));
  return toDateOnlyString(date);
}

export function compareDateOnly(left: string, right: string) {
  const leftDate = dateOnlyOrNull(left);
  const rightDate = dateOnlyOrNull(right);
  if (!leftDate || !rightDate) return 0;
  return leftDate.getTime() - rightDate.getTime();
}

/**
 * The first-six-months rule, in one place. It blocks a paid leave REQUEST; it does not stop the
 * employee accruing, which is why the Deductions leave-balance button can still spend what has been
 * earned (calculateVacationPayment's `allowFirstSixMonths`).
 */
export function isWithinFirstSixMonths(input: {
  employeeHrId?: string | null;
  hireDate: string | null | undefined;
  referenceDate: string;
}): boolean {
  // Counted from the person's unbroken service when an earlier record of theirs is linked
  // (src/lib/employees/continuous-service.ts) — the leave clock never restarts on a re-hire.
  const hireDate = toDateOnlyString(continuousServiceStartDate(input.employeeHrId, input.hireDate));
  if (!hireDate) return false;
  const sixMonthAnniversary = addMonthsToDateOnly(hireDate, 6);
  return Boolean(sixMonthAnniversary) && compareDateOnly(input.referenceDate, sixMonthAnniversary as string) < 0;
}

export function normalizeVacationType(value: unknown): VacationType | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "personal") return "other";
  return VACATION_TYPES.some((option) => option.value === normalized)
    ? (normalized as VacationType)
    : null;
}

/**
 * The status a stored request is shown with. Every value in VACATION_STATUSES passes through as it
 * is; only an unknown value falls back to pending_manager. The old reader listed the statuses by
 * hand and left "returned" out, so a request sent back to the employee read as Pending Manager,
 * sat in the approvers' queue, and could not be resubmitted (VAC-0653, 2026-10-08).
 */
export function normalizeVacationRequestStatus(value: unknown): VacationRequestStatus {
  const normalized = String(value ?? "").trim().toLowerCase();
  return VACATION_STATUSES.some((option) => option.value === normalized)
    ? (normalized as VacationRequestStatus)
    : "pending_manager";
}

/**
 * The plain name of a request's status, read from VACATION_STATUSES — the one list. The Vacation
 * Report wrote its own copy by hand and left "returned" out, the same slip as the reader above, so a
 * request sent back to the employee read "Rejected" on the report and in its export (6 Dec 2026).
 * A status added to the list is named here the day it is added.
 */
export function vacationRequestStatusLabel(value: unknown): string {
  const status = normalizeVacationRequestStatus(value);
  return VACATION_STATUSES.find((option) => option.value === status)?.label ?? status;
}

export function normalizeVacationDayPart(value: unknown): VacationDayPart | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  return VACATION_DAY_PARTS.some((option) => option.value === normalized)
    ? (normalized as VacationDayPart)
    : null;
}

export function normalizeVacationPaymentStatus(value: unknown): VacationPaymentStatus | null {
  const normalized = String(value ?? "").trim().toLowerCase();
  return VACATION_PAYMENT_STATUSES.some((option) => option.value === normalized)
    ? (normalized as VacationPaymentStatus)
    : null;
}

export function vacationTypeLabel(value: string | null | undefined) {
  return VACATION_TYPES.find((option) => option.value === value)?.label ?? "Vacation";
}

export function vacationDayPartLabel(value: string | null | undefined) {
  return VACATION_DAY_PARTS.find((option) => option.value === value)?.label ?? "Full day";
}

export function calculateVacationDurationDays(input: {
  dayPart: VacationDayPart;
  endDate: string;
  holidays?: string[];
  startDate: string;
  weeklyOffPolicy?: Partial<HrWeeklyOffPolicy> | null;
}) {
  const startDate = dateOnlyOrNull(input.startDate);
  const endDate = dateOnlyOrNull(input.endDate);
  if (!startDate || !endDate) {
    throw new Error("Vacation start and end dates are required.");
  }
  if (startDate.getTime() > endDate.getTime()) {
    throw new Error("Vacation end date cannot be before the start date.");
  }

  if (input.dayPart !== "full_day") {
    if (startDate.getTime() !== endDate.getTime()) {
      throw new Error("AM only and PM only requests must be for one date.");
    }
    if (!isHrWorkingDayPart(startDate, input.dayPart, input.holidays, input.weeklyOffPolicy)) {
      throw new Error("Vacation date must be a working day and the selected day part must be working time.");
    }
    return 0.5;
  }

  const workingDays = countHrWorkingDays(input.startDate, input.endDate, input.holidays, input.weeklyOffPolicy);

  if (workingDays <= 0) {
    throw new Error("Vacation range must include at least one working day.");
  }

  return workingDays;
}

export function calculateFirstYearVacationEntitlement(hireDate: string | null | undefined) {
  const parsed = dateOnlyOrNull(hireDate);
  if (!parsed) return 0;
  return firstYearAnnualEntitlementDays;
}

/**
 * COMPLETED months from `start` to `end` — not month-boundary crossings.
 *
 * 🔴 `(y2 - y1) * 12 + (m2 - m1)` counts the BOUNDARY, so 30 Sep -> 01 Oct read as a whole month:
 * a joiner had accrued 1.25 days after ONE day of service, while one hired on the 1st had accrued 0
 * after thirty. The rule this implements is "15/12 of a day per completed month from the hire date"
 * (.claude/rules/leave-balance.md), and the entitlement row now puts that figure in the Vacation Report's
 * Balance column for the whole first-six-months cohort, so the day of the month has to count.
 *
 * A month completes when the hire day-of-month comes round again, and on the LAST day of a shorter
 * month when it cannot (31 Jan completes on 28 Feb). Date-string arithmetic throughout: parsing to
 * Date and reading getMonth() puts a UTC midnight into Cairo's own day and can shift the month.
 */
function completedMonthsBetween(start: string, end: string) {
  const from = toDateOnlyString(start);
  const to = toDateOnlyString(end);
  if (!from || !to || to < from) return 0;

  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const boundaries = (toYear - fromYear) * 12 + (toMonth - fromMonth);
  const daysInToMonth = new Date(Date.UTC(toYear, toMonth, 0)).getUTCDate();
  const anniversaryDay = Math.min(fromDay, daysInToMonth);
  return Math.max(0, toDay >= anniversaryDay ? boundaries : boundaries - 1);
}

function calculateMonthlyAccruedEntitlement(input: {
  annualEntitlementDays: number;
  periodStart: string;
  referenceDate: string;
}) {
  const accruedMonths = Math.min(monthsInYear, completedMonthsBetween(input.periodStart, input.referenceDate));
  return roundDays((input.annualEntitlementDays / monthsInYear) * accruedMonths);
}

export function getVacationBalancePeriod(input: {
  employeeHrId?: string | null;
  hireDate: string | null | undefined;
  referenceDate: string;
}) {
  // The person's unbroken service, when an earlier record of theirs is linked (continuous-service.ts).
  const hireDate = toDateOnlyString(continuousServiceStartDate(input.employeeHrId, input.hireDate));
  const referenceDate = toDateOnlyString(input.referenceDate);
  if (!hireDate || !referenceDate) return null;

  if (usesCalendarYearVacationReset(input.employeeHrId)) {
    const year = Number(referenceDate.slice(0, 4));
    return {
      entitlementDays: standardAnnualEntitlementDays,
      periodEnd: `${year + 1}-01-01`,
      periodStart: `${year}-01-01`,
    };
  }

  const firstAnniversary = addYearsToDateOnly(hireDate, 1);
  if (!firstAnniversary) return null;

  if (compareDateOnly(referenceDate, firstAnniversary) < 0) {
    return {
      entitlementDays: calculateMonthlyAccruedEntitlement({
        annualEntitlementDays: firstYearAnnualEntitlementDays,
        periodStart: hireDate,
        referenceDate,
      }),
      periodEnd: firstAnniversary,
      periodStart: hireDate,
    };
  }

  let periodStart = firstAnniversary;
  let periodEnd = addYearsToDateOnly(periodStart, 1) ?? firstAnniversary;
  while (compareDateOnly(referenceDate, periodEnd) >= 0) {
    periodStart = periodEnd;
    periodEnd = addYearsToDateOnly(periodStart, 1) ?? periodEnd;
  }

  return {
    entitlementDays: standardAnnualEntitlementDays,
    periodEnd,
    periodStart,
  };
}

/**
 * The entitlement a period earned in full, once that period has already elapsed —
 * for carrying unpaid debt forward into the next period (getCarriedDaysFromPreviousPeriods).
 * Not interchangeable with getVacationBalancePeriod's own entitlementDays: that value is
 * accrued AS OF a referenceDate, so calling it with referenceDate === periodStart (which the
 * debt walk does, to identify each historical period) always reads back 0 months accrued for
 * a first-year period — silently treating the whole first year as earning nothing before
 * charging every paid day taken in it as debt against year two.
 */
export function getCompletedVacationPeriodEntitlementDays(input: {
  employeeHrId?: string | null;
  hireDate: string;
  period: { entitlementDays: number; periodStart: string };
}) {
  if (usesCalendarYearVacationReset(input.employeeHrId)) return input.period.entitlementDays;
  // The first period starts at the person's unbroken service (continuous-service.ts), the date
  // getVacationBalancePeriod itself counts from — never the re-hire date on the new record.
  const serviceStart = toDateOnlyString(continuousServiceStartDate(input.employeeHrId, input.hireDate)) ?? input.hireDate;
  return input.period.periodStart === serviceStart ? firstYearAnnualEntitlementDays : input.period.entitlementDays;
}

/** One balance period, as getVacationBalancePeriod answers it. */
export type VacationBalancePeriod = NonNullable<ReturnType<typeof getVacationBalancePeriod>>;

/**
 * The balance periods BEFORE the current one, oldest first — the periods an annual-leave debt, or up
 * to three unused days, is carried across. Decided by dates alone: from the hire date, one period after another, up to the
 * current period's start and never more than 50. Nobody hired on or after that start has one.
 */
export function pastVacationBalancePeriods(input: {
  currentPeriodStart: string;
  employeeHrId: string;
  hireDate: string;
}): VacationBalancePeriod[] {
  // Walked from the person's unbroken service, the date the periods themselves are counted from: a
  // re-hired person's current period starts BEFORE the new record's hire date, so walking from that
  // date found no earlier period and carried no debt.
  const serviceStart = toDateOnlyString(continuousServiceStartDate(input.employeeHrId, input.hireDate)) ?? input.hireDate;
  if (compareDateOnly(input.currentPeriodStart, serviceStart) <= 0) return [];

  const periods: VacationBalancePeriod[] = [];
  let periodStart = serviceStart;
  let iterations = 0;
  while (compareDateOnly(periodStart, input.currentPeriodStart) < 0 && iterations < 50) {
    iterations++;
    const period = getVacationBalancePeriod({ employeeHrId: input.employeeHrId, hireDate: input.hireDate, referenceDate: periodStart });
    if (!period) break;
    periods.push(period);
    periodStart = period.periodEnd;
  }
  return periods;
}

/**
 * HOW MANY UNUSED ANNUAL DAYS MOVE INTO THE NEXT LEAVE YEAR: three at most (owner, 2026-12-31: "by
 * maximum 3 days are transferred from the previous leave balance": 2 left, 2 move; 5 left, 3 move).
 */
export const LEAVE_DAYS_THAT_MOVE = 3;

/**
 * The first leave year that receives any (owner, 2026-12-31: "from today on"). A leave year that
 * opened before it receives none: Phoenix holds leave from January 2026 only, so what was really left
 * at the end of an earlier year cannot be known.
 */
export const LEAVE_DAYS_MOVE_FROM = "2026-12-31";

/** What moves out of a leave year that ends with this many unused days. */
export function leaveDaysThatMove(unusedDays: number) {
  return roundDays(Math.min(LEAVE_DAYS_THAT_MOVE, Math.max(0, unusedDays)));
}

/**
 * WHAT ONE LEAVE YEAR HANDS TO THE NEXT: the one copy of the arithmetic, folded oldest year first.
 * A year that spent more paid annual days than it earned leaves the difference owed (`debtDays`), and
 * each later year's unspent entitlement pays it down. A year that spent less hands on at most
 * LEAVE_DAYS_THAT_MOVE of what is left (`movedInDays`), once the next year opens on or after
 * LEAVE_DAYS_MOVE_FROM. Only a year that has ended hands days on: a request for next year, priced while
 * this one is open, must not be paid out of days that can still be taken in this one. Days moved in are part of the next year's own balance, so an unused one
 * counts again towards that year's three. Never both: one of the two is always 0.
 *
 * Two callers, one fold. Request pricing (getCarriedDaysFromPreviousPeriods in service.ts) hands it
 * each period's used days as READ from the database; the Vacation Report's Balance column hands it
 * the same days counted from the rows it already holds, because a report of every employee cannot
 * afford three reads per past period per person. A second copy of this step is how the column and
 * the price of the next request would come to disagree about one person.
 *
 * `usedPaidDaysOf` is asked in period order and may throw; the fold stops at the first throw.
 */
export function carriedVacationDays(input: {
  employeeHrId: string;
  hireDate: string;
  periods: ReadonlyArray<VacationBalancePeriod>;
  /** Today in Cairo. Days leave a year only once it has ended: until then they can still be taken in it. */
  today: string;
  usedPaidDaysOf: (period: VacationBalancePeriod, index: number) => number;
}): { debtDays: number; movedInDays: number } {
  let debtDays = 0;
  let movedInDays = 0;
  input.periods.forEach((period, index) => {
    const usedPaidDays = input.usedPaidDaysOf(period, index);
    const entitlementDays =
      movedInDays +
      getCompletedVacationPeriodEntitlementDays({
        employeeHrId: input.employeeHrId,
        hireDate: input.hireDate,
        period,
      });
    const overspentDays = debtDays + usedPaidDays - entitlementDays;
    debtDays = Math.max(0, overspentDays);
    const hasEnded = compareDateOnly(input.today, period.periodEnd) >= 0;
    movedInDays = hasEnded && compareDateOnly(period.periodEnd, LEAVE_DAYS_MOVE_FROM) >= 0 ? leaveDaysThatMove(-overspentDays) : 0;
  });
  return { debtDays, movedInDays };
}

export function getEmergencyVacationBalancePeriod(referenceDate: string) {
  const date = dateOnlyOrNull(referenceDate);
  if (!date) return null;
  const year = date.getFullYear();
  return {
    entitlementDays: emergencyAnnualEntitlementDays,
    periodEnd: `${year + 1}-01-01`,
    periodStart: `${year}-01-01`,
  };
}

function dateOnlyFromParts(parts: Record<string, string | undefined>) {
  const year = parts.year;
  const month = parts.month;
  const day = parts.day;
  return year && month && day ? `${year}-${month}-${day}` : toDateOnlyString(new Date()) ?? "";
}

function vacationPolicyClock(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    month: "2-digit",
    timeZone: vacationPolicyTimeZone,
    year: "numeric",
  });
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]));
  return {
    dateOnly: dateOnlyFromParts(parts),
    // Some engines write midnight as 24, which would read as the latest hour of the day.
    hour: Number(parts.hour ?? 0) % 24,
    minute: Number(parts.minute ?? 0),
  };
}

export function getVacationPolicyToday(now = new Date()) {
  return vacationPolicyClock(now).dateOnly;
}

export function getAnnualVacationMinimumStartDate(now = new Date()) {
  return addDaysToDateOnly(getVacationPolicyToday(now), 1) ?? getVacationPolicyToday(now);
}

export function validateVacationRequestPolicy(input: {
  dayPart: VacationDayPart;
  endDate: string;
  now?: Date;
  startDate: string;
  vacationType: VacationType;
}) {
  const warnings = getVacationPolicyWarnings(input);
  if (warnings.length > 0) {
    throw new Error(warnings[0]);
  }
}

/** Whether a day's morning was already past the hour when it was asked for. An afternoon can be asked for at any hour. */
function morningAskedLate(input: { dayPart: VacationDayPart; sentAt?: Date; startDate: string }) {
  if (input.dayPart === "pm_only") return false;
  const sent = vacationPolicyClock(input.sentAt);
  return sent.dateOnly > input.startDate || (sent.dateOnly === input.startDate && sent.hour >= EMERGENCY_CUTOFF_HOUR);
}

/** Same-day leave sent too late to be paid. */
export function emergencySentLate(input: {
  dayPart: VacationDayPart;
  sentAt?: Date;
  startDate: string;
  vacationType: VacationType;
}) {
  return input.vacationType === "emergency" && morningAskedLate(input);
}

/**
 * Today asked for together with later days, after the hour: refused (owner, 31 Dec 2026: "Send today separately").
 * It is Annual leave, which has no hour, so adding tomorrow, even a Friday, paid a day that alone is unpaid.
 */
export function lateTodayWithLaterDays(input: {
  dayPart: VacationDayPart;
  endDate: string;
  sentAt?: Date;
  startDate: string;
  vacationType: VacationType;
}) {
  return input.vacationType === "annual" && input.endDate > input.startDate && morningAskedLate(input);
}
export const LATE_TODAY_WITH_LATER_DAYS = `It is past ${EMERGENCY_CUTOFF_LABEL}, so today is asked for as its own request, and is unpaid. Send the later days as another request.`;

/**
 * The price of a late emergency leave: wholly unpaid, and nothing comes off the balance. Someone with no paid
 * leave yet stays unpaid for that reason. The reason is stored, because the final approval and Deductions
 * both read it: with none, the day would be approved as paid, or never reach the salary.
 */
export function pricedAsLateEmergency<Snapshot extends VacationBalanceSnapshot>(balance: Snapshot, durationDays: number): Snapshot {
  if (balance.unpaidReason === "first_six_months" || balance.unpaidReason === "missing_hire_date") return balance;
  return {
    ...balance,
    balanceAfterDays: balance.balanceBeforeDays,
    paidDurationDays: 0,
    paymentStatus: "unpaid",
    unpaidDurationDays: roundDays(durationDays),
    unpaidReason: "late_emergency",
  };
}

export function getVacationPolicyWarnings(input: {
  dayPart: VacationDayPart;
  endDate: string;
  now?: Date;
  startDate: string;
  vacationType: VacationType;
}) {
  const warnings: string[] = [];
  const clock = vacationPolicyClock(input.now);

  if (input.vacationType === "emergency") {
    if (input.startDate !== clock.dateOnly || input.endDate !== clock.dateOnly) {
      warnings.push("Emergency vacation policy: emergency requests should be submitted for the current day only.");
    }

    if (emergencySentLate({ ...input, sentAt: input.now })) {
      warnings.push(`Emergency vacation policy: a full-day or AM-only emergency request sent from ${EMERGENCY_CUTOFF_LABEL} Cairo time is unpaid.`);
    }
  }

  if (input.vacationType === "annual") {
    if (input.startDate < getVacationPolicyToday(input.now)) {
      warnings.push("Annual vacation policy: annual requests must start today or later.");
    }
  }

  return warnings;
}

export function calculateVacationPayment(input: {
  /**
   * Charge the days the employee has ACCRUED even inside the first six months (owner, 2026-10-09).
   *
   * The first-six-months rule is a block on *requesting* paid leave, not an absence of entitlement:
   * a first-year employee accrues 15/12 of a day for every completed month from the hire date, and
   * `getVacationBalancePeriod` already returns that accrual. Only the Deductions "Deduct from leave
   * balance" button passes this, where the Super Admin is deliberately choosing to take an unpaid
   * day off the balance instead of off salary. Every leave request leaves it unset and still reads
   * `first_six_months`.
   */
  allowFirstSixMonths?: boolean;
  approvedPaidDaysInPeriod: number;
  durationDays: number;
  employeeHrId?: string | null;
  hireDate: string | null | undefined;
  /** Unused days that moved in from the leave year before (carriedVacationDays): part of this year's balance. */
  movedInDays?: number;
  startDate: string;
  vacationType?: VacationType;
}): VacationBalanceSnapshot {
  // The person's unbroken service, when an earlier record of theirs is linked (continuous-service.ts).
  const hireDate = toDateOnlyString(continuousServiceStartDate(input.employeeHrId, input.hireDate));
  const durationDays = roundDays(input.durationDays);
  const movedInDays = roundDays(Math.max(0, input.movedInDays ?? 0));
  const vacationType = input.vacationType ?? "annual";
  if (vacationType === "compensatory") {
    return {
      balanceAfterDays: 0,
      balanceBeforeDays: 0,
      entitlementDays: 0,
      paidDurationDays: durationDays,
      paymentStatus: "paid",
      periodEnd: null,
      periodStart: null,
      unpaidDurationDays: 0,
      unpaidReason: null,
      usedPaidDays: 0,
    };
  }
  const defaultUnpaid = (
    reason: VacationUnpaidReason,
    period: ReturnType<typeof getVacationBalancePeriod> = null,
  ): VacationBalanceSnapshot => ({
    balanceAfterDays: 0,
    balanceBeforeDays: 0,
    entitlementDays: roundDays(period?.entitlementDays ?? 0),
    paidDurationDays: 0,
    paymentStatus: "unpaid",
    periodEnd: period?.periodEnd ?? null,
    periodStart: period?.periodStart ?? null,
    unpaidDurationDays: durationDays,
    unpaidReason: reason,
    usedPaidDays: roundDays(input.approvedPaidDaysInPeriod),
  });

  if (!hireDate) {
    return defaultUnpaid("missing_hire_date");
  }

  if (!input.allowFirstSixMonths && isWithinFirstSixMonths({ hireDate, referenceDate: input.startDate })) {
    const period = getVacationBalancePeriod({ employeeHrId: input.employeeHrId, hireDate, referenceDate: input.startDate });
    return defaultUnpaid("first_six_months", period);
  }

  if (vacationType === "emergency") {
    const period = getVacationBalancePeriod({ employeeHrId: input.employeeHrId, hireDate, referenceDate: input.startDate });
    if (!period) {
      return defaultUnpaid("missing_hire_date");
    }

    const usedPaidDays = roundDays(input.approvedPaidDaysInPeriod);
    const entitlementDays = roundDays(period.entitlementDays + movedInDays);
    const balanceBeforeDays = roundDays(Math.max(0, entitlementDays - usedPaidDays));
    return splitVacationPayment({
      balanceBeforeDays,
      durationDays,
      entitlementDays,
      movedInDays,
      periodEnd: period.periodEnd,
      periodStart: period.periodStart,
      usedPaidDays,
    });
  }

  const period = getVacationBalancePeriod({ employeeHrId: input.employeeHrId, hireDate, referenceDate: input.startDate });
  if (!period) {
    return defaultUnpaid("missing_hire_date");
  }

  const usedPaidDays = roundDays(input.approvedPaidDaysInPeriod);
  const entitlementDays = roundDays(period.entitlementDays + movedInDays);
  const balanceBeforeDays = roundDays(Math.max(0, entitlementDays - usedPaidDays));
  return splitVacationPayment({
    balanceBeforeDays,
    durationDays,
    entitlementDays,
    movedInDays,
    periodEnd: period.periodEnd,
    periodStart: period.periodStart,
    usedPaidDays,
  });
}

/**
 * The balance a HUMAN is shown on the request screen: the approved-only balance, less the days
 * already held by requests that are submitted and awaiting a decision.
 *
 * Display only. The approved-only figure remains what prices a request and what payroll reads —
 * see pendingPaidDaysInPeriod in src/lib/vacation/service.ts for why the two must stay apart.
 * Never negative: this module does not create negative balance (the Insufficient balance policy
 * splits the excess into unpaid days instead of into debt), so the floor here matches that rule.
 */
export function availableBalanceAfterPending(balanceBeforeDays: number, pendingPaidDays: number) {
  const held = Math.max(0, pendingPaidDays);
  return roundDays(Math.max(0, balanceBeforeDays - held));
}

export function vacationUnpaidReasonLabel(reason: VacationUnpaidReason | null | undefined) {
  if (reason === "first_six_months") return "First 6 months";
  if (reason === "insufficient_balance") return "Unpaid - insufficient balance";
  if (reason === "late_emergency") return `Unpaid - sent after ${EMERGENCY_CUTOFF_LABEL}`;
  if (reason === "missing_hire_date") return "Missing hire date";
  return "";
}
