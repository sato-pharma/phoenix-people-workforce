// Words the Vacation Report prints around its numbers — display only. Nothing here decides a
// balance, a payment or an approval; the figures come from the vacation service unchanged.

import { vacationRequestStatusLabel } from "@/lib/vacation/calculations";
import type { VacationRequestRecord } from "@/lib/vacation/types";

/**
 * The stage a request's badge shows on the Vacation Report, built from fields already on the row
 * (no extra fetch). For the sequential workflow (Annual/Other/Compensatory/Emergency) HR "records"
 * the leave; Sick keeps its plain labels. Every status with no stage wording of its own — returned
 * to the employee, closed — is named by the one status list, never by a fallback written here.
 */
export function vacationReportStatusLabel(row: Pick<
  VacationRequestRecord,
  "status" | "vacationType" | "managerName" | "managerDecision" | "hrDecision"
>): string {
  const sequential = ["annual", "other", "compensatory", "emergency"].includes(row.vacationType);
  if (row.status === "pending_manager") {
    return row.managerName ? `Waiting for ${row.managerName} approval` : "Waiting for management approval";
  }
  if (row.status === "pending_hr") {
    return sequential ? "Approved by Management - Pending HR Acknowledgement" : "Pending HR";
  }
  if (row.status === "approved") return sequential ? "Recorded by HR" : "Approved";
  if (row.status === "rejected") {
    if (row.hrDecision === "rejected") return "Rejected by HR";
    if (row.managerDecision === "rejected") return row.managerName ? `Rejected by ${row.managerName}` : "Rejected by Management";
  }
  return vacationRequestStatusLabel(row.status);
}

function formatCount(value: number): string {
  return `${Number(value.toFixed(2))}`;
}

/** "1 day", "0.5 days", "3 days" — never "1 days". */
export function vacationDaysLabel(days: number): string {
  const shown = formatCount(days);
  return `${shown} ${Number(shown) === 1 ? "day" : "days"}`;
}

/**
 * The annual balance in words. A balance BELOW ZERO is said as the days it is below — "2 days below
 * zero", never "-2 days remaining" (owner, 2026-12-09: a deduction taken from leave may take the
 * balance negative). `tail` is the word the screen already used for a balance at or above zero.
 */
export function annualBalanceLabel(days: number, tail: "remaining" | "left"): string {
  return days < 0 ? `${vacationDaysLabel(Math.abs(days))} below zero` : `${vacationDaysLabel(days)} ${tail}`;
}

/**
 * The line a row carries when part of its balance went to a debt from an EARLIER leave period —
 * "2 days owed from an earlier leave period" — and nothing when there is none. "Owed", never
 * "carried": carried leave reads as unused days brought forward, the opposite of this.
 */
export function carriedLeaveDebtLabel(days: number): string | null {
  return days > 0 ? `${vacationDaysLabel(days)} owed from an earlier leave period` : null;
}

/** The line that says why a leave year holds more than its own days: unused ones that moved in, three at most. */
export function movedInLeaveLabel(days: number | null | undefined): string | null {
  return days && days > 0 ? `Includes ${vacationDaysLabel(days)} from the leave year before` : null;
}

/** How far off the last day of a leave year is: "Last day is today", "1 day to go", "12 days to go". */
export function leaveYearLastDayLabel(daysUntilLastDay: number): string {
  return daysUntilLastDay <= 0 ? "Last day is today" : `${vacationDaysLabel(daysUntilLastDay)} to go`;
}

/** What is added to or taken off the days left before the ones above three are counted, one line each. */
export function leaveYearEndingNotes(row: { stillBuildingDays: number; waitingDays: number }): string[] {
  return [
    row.stillBuildingDays > 0 ? `+ ${vacationDaysLabel(row.stillBuildingDays)} still building up` : null,
    row.waitingDays > 0 ? `− ${vacationDaysLabel(row.waitingDays)} waiting for approval` : null,
  ].filter((note): note is string => note !== null);
}

/** "1 warning", "2 warnings" — never "1 warning(s)". */
export function overlapWarningsLabel(count: number): string {
  return `${count} ${count === 1 ? "warning" : "warnings"}`;
}

/**
 * The "Daily SLA run" card reports a background job's last run — an HR operations fact with no
 * meaning to a manager reading their team's leave. Only a viewer who can manage vacation records
 * (Super Admin and HR) sees it; the queue, overdue and evidence counters beside it stay as they are.
 */
export function showsDailySlaRunCard(viewer: { canAdminManage: boolean; isSelfView: boolean }): boolean {
  return viewer.canAdminManage && !viewer.isSelfView;
}
