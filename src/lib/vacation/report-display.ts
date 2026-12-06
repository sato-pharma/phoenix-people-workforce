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
