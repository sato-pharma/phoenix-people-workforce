// What can cost a person a deduction, by job. Pure: every "who" below is asked of the check that raises it, so this list
// cannot drift from the module (owner, 28 Dec 2026: Fino must "know what makes an employee deduction and accurate answer").
//
// It names what the module RAISES. Nothing here is charged by itself: HR decides every one.
//
// Left out on purpose: the field day review's own signals (docs/deductions-field-day-review.md). A flagged day is not
// shown to the employee until HR puts a value on it, so it is named here only as a day HR reviews.
import { owesAWeeklyPlan } from "@/lib/daily-deductions/no-weekly-plan-select.ts";
import { isOwnedByAnotherDeductionConnector, thursdayIsAMorning } from "@/lib/daily-deductions/no-records-select.ts";
import { fieldWorkforceDeductionDayWeight, isFieldWorkforceFridayOnlyTitle } from "@/lib/field-workforce-compliance/weekend-policy.ts";
import { isSfeManagerTitle } from "@/lib/field-workforce-compliance/eligibility.ts";
import { isDeductionExemptEmployee } from "./exempt-employees.ts";

export type DeductionCause = "field_none" | "field_half" | "field_review" | "no_records" | "hours" | "no_plan" | "unpaid_leave" | "no_balance" | "holiday_bridge" | "by_hand";

export type DeductionCauseLine = {
  cause: DeductionCause;
  /** What one day of it costs, in days; null when HR sets it or the person's own hours do. */
  days: number | null;
  /** What an empty Thursday costs, where Thursday is a morning. */
  thursday?: number;
};

/** Any Thursday: only its weekday is read. */
const A_THURSDAY = "2026-12-24";

export function deductionCausesFor(person: { hrId: string; jobTitle: string | null; punches: boolean }): DeductionCauseLine[] {
  const { hrId, jobTitle, punches } = person;
  const byHand: DeductionCauseLine = { cause: "by_hand", days: null };
  if (isDeductionExemptEmployee(hrId)) return [byHand];
  const sfe = isSfeManagerTitle(jobTitle);
  const field = !sfe && isOwnedByAnotherDeductionConnector(jobTitle);
  const thursday = field ? fieldWorkforceDeductionDayWeight({ dateIso: A_THURSDAY, title: jobTitle }) : thursdayIsAMorning(jobTitle) ? 0.5 : 1;
  return [
    ...(field ? ([{ cause: "field_none", days: 1, thursday }, { cause: "field_half", days: 0.5 }] as const) : []),
    ...(!field && !sfe ? [{ cause: "no_records" as const, days: 1, ...(thursday < 1 ? { thursday } : {}) }] : []),
    ...(punches && !field ? [{ cause: "hours" as const, days: null }] : []),
    ...(owesAWeeklyPlan(jobTitle) ? [{ cause: "no_plan" as const, days: 1 }] : []),
    { cause: "unpaid_leave", days: 1 },
    { cause: "no_balance", days: 1 },
    ...(isFieldWorkforceFridayOnlyTitle(jobTitle) ? [{ cause: "holiday_bridge" as const, days: 1 }] : []),
    ...(field || thursday < 1 ? [{ cause: "field_review" as const, days: null }] : []),
    byHand,
  ];
}
