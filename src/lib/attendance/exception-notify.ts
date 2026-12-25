/**
 * Telling people about a disputed attendance day (owner, 25 Dec 2026: "Fix silent disputes"). "Dispute this day" on
 * the portal saved the reason and told nobody, and the decision told nobody either: the employee found out only by
 * opening the page again.
 *
 *  - FILED: whoever can decide it is told, except the person who filed it.
 *  - DECIDED: the employee who disputed the day is told the answer. A day HR added itself is an answer to nobody.
 *
 * On the bell and on Telegram, never by email: a failed Telegram send is normally re-sent as an email, so both event
 * names are in operator-watch-channel-guard.ts. The words the employee wrote stay on the page, not on a lock screen.
 *
 * Neither function throws for a notice that could not go: the dispute and its decision are already saved. Call them
 * inside `afterResponse`. Rule: .claude/rules/time-off.md. Pinned by tests/attendance-exception-notices.test.ts.
 */

import { raiseApproval } from "@/lib/approvals/raise-approval";
import { refusedDisputeNote } from "@/lib/attendance/attendance-day-display";
import { formatLongDay, formatShortDay } from "@/lib/attendance/digest-rules.ts";
import type { AttendanceException, AttendanceExceptionDecisionState } from "@/lib/attendance/exceptions";
import { hrIdsMatch } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";

/** One round of a disputed day ends with a decision, so its stamp names the round and a day sent again is told again. */
const round = (lastDecidedAt: string | null) => (lastDecidedAt ? String(Date.parse(lastDecidedAt)) : "first");

/** The people who can decide it are told. Pressing Send twice tells them once. */
export async function notifyAttendanceExceptionFiled(exception: AttendanceException, actorHrId: string | null): Promise<void> {
  try {
    if (exception.status !== "pending") return;
    // The Super Admin: the only seat the decision route opens to (canAccessSystemAdministratorWorkspace).
    const deciders = (await resolveSuperAdminRecipients()).map((admin) => admin.hrId).filter((hrId) => !hrIdsMatch(hrId, actorHrId));
    if (deciders.length === 0) return;
    const name = exception.employeeName ?? "An employee";
    const day = formatLongDay(exception.exceptionDate);
    const ownDispute = hrIdsMatch(exception.requestedBy, exception.employeeHrId);
    await raiseApproval(
      { module: "attendance_exception", step: "waiting" },
      {
        notice: {
          actionUrl: "/attendance/exceptions",
          actorId: actorHrId,
          channels: ["in_app", "telegram"],
          eventType: "attendance_day_disputed",
          message: ownDispute
            ? `${name} disputed ${day}. The reason is on the Attendance Exceptions page, where you approve or reject it.`
            : `An exception for ${name} on ${day} was added and waits for your decision on the Attendance Exceptions page.`,
          metadata: {
            attendanceExceptionId: exception.id,
            // Whoever decides is not the person the day belongs to; the server addresses them on purpose.
            authorizedRecipient: true,
            employeeHrId: exception.employeeHrId,
            idempotencyKey: `attendance_exception:${exception.id}:filed:${round(exception.reviewedAt)}`,
          },
          module: "attendance",
          priority: "normal",
          subjectHrId: exception.employeeHrId,
          title: `Attendance dispute: ${name}, ${formatShortDay(exception.exceptionDate)}`,
        },
        recipientHrIds: deciders,
        via: "notices",
      },
    );
  } catch (error) {
    logError("Attendance dispute notice to HR failed", {
      error,
      labels: { event: "attendance_exception_filed_notify_failed", exceptionId: String(exception.id) },
    });
  }
}

/**
 * The employee is told the answer to their own dispute. `before` is the row as it stood when the button was pressed:
 * the same answer pressed again says nothing, and an answer that changed is told. Null when it could not be read.
 */
export async function notifyAttendanceExceptionDecided(
  exception: AttendanceException,
  before: AttendanceExceptionDecisionState | null,
  actorHrId: string | null,
): Promise<void> {
  try {
    if (exception.status === "pending" || before?.status === exception.status) return;
    if (!hrIdsMatch(exception.requestedBy, exception.employeeHrId) || hrIdsMatch(actorHrId, exception.employeeHrId)) return;
    const accepted = exception.status === "approved";
    const day = formatLongDay(exception.exceptionDate);
    await raiseApproval(
      { decision: accepted ? "approved" : "rejected", module: "attendance_exception", step: "decided" },
      {
        notice: {
          actionUrl: "/employee-portals/attendance",
          actorId: actorHrId,
          channels: ["in_app", "telegram"],
          eventType: "attendance_day_dispute_decided",
          message: accepted
            ? `HR accepted your dispute for ${day}. The day is now excused.`
            : `HR did not accept your dispute for ${day}. The day stays as it was recorded.${refusedDisputeNote(exception) ? " HR left you a note on your attendance page." : ""}`,
          metadata: {
            attendanceExceptionId: exception.id,
            employeeHrId: exception.employeeHrId,
            idempotencyKey: `attendance_exception:${exception.id}:${exception.status}:${round(before ? before.reviewedAt : exception.reviewedAt)}`,
          },
          module: "attendance",
          priority: "normal",
          subjectHrId: exception.employeeHrId,
          title: `Attendance dispute ${accepted ? "accepted" : "not accepted"}: ${formatShortDay(exception.exceptionDate)}`,
        },
        recipientHrIds: [exception.employeeHrId],
        via: "notices",
      },
    );
  } catch (error) {
    logError("Attendance dispute answer to the employee failed", {
      error,
      labels: { event: "attendance_exception_decided_notify_failed", exceptionId: String(exception.id) },
    });
  }
}
