// Unified Deductions module: FIELD DAY REVIEW — the days the month scan FLAGS for the Super Admin.
//
// Owner, 2026-12-08, checking the module before the November Part 2 salary:
//   "reps admin days must be detected ... less than 3 pm visits for medical reps must be detected ...
//    managers admins days must be detected for revision"
//   "also check reps submitting meetings in non thursday"
//   "also detect any vacation rejected by hr and the employee also took it"
// and, asked what a flagged day should propose:
//   "show and make the value by example 0.25 day 0.5 day entered and decided by admin and then value
//    is auto calculated."
//
// So this is NOT a charge. Each finding is a QUESTION: the row is born Pending with no day value, it
// costs nothing and the employee is not told about it until the Super Admin types how much of the day
// to deduct (types.ts, `awaitsReviewerDays`). The connector (connectors/field-day-review.ts) gathers
// the sources; this file is the rule and nothing else — pure, so every line of it is pinned by a test
// without a database.
//
// What it flags, and on which days:
//   - rep_admin_day / manager_admin_day — an "Admin work" day activity in Phoenix CRM. A medical rep's
//     is one kind, anyone else's (district, regional, national and product managers) the other.
//   - rep_meeting_not_thursday — a medical rep's "Meeting" or "Group meeting" on a day that is not a
//     Thursday. Thursday is the meeting day; a meeting on any other day is the one to look at.
//   - rep_low_pm_visits — a medical rep's Saturday-to-Wednesday day on which he logged at least one
//     located Phoenix visit of his own and fewer than three of them were PM (doctor) visits. Counted
//     with the one AM · PM · Pharmacies helper, so a pharmacy is never a PM visit. A day with a day
//     activity is not a visit day and is never flagged for this.
//   - rejected_leave_taken — a leave request that was REJECTED, on a day nothing was recorded at all.
//
// What it never flags: a Friday, a national holiday, a day the CRM feed looked broken, a day with any
// request still on file (approved, pending or returned), a day with an open calendar review request,
// and — for the visit count — a day another source proves was worked (a trip, an accepted review
// request, a day record, interviews).

import { isFieldWorkforceThursday } from "@/lib/field-workforce-compliance/weekend-policy.ts";

import { isFieldDayReviewRow } from "./types.ts";

export const FIELD_DAY_REVIEW_KINDS = [
  "rep_admin_day",
  "manager_admin_day",
  "rep_meeting_not_thursday",
  "rep_low_pm_visits",
  "rejected_leave_taken",
] as const;
export type FieldDayReviewKind = (typeof FIELD_DAY_REVIEW_KINDS)[number];

/** A medical rep's visit day needs at least this many PM (doctor) visits not to be flagged. */
export const FIELD_DAY_REVIEW_PM_VISIT_FLOOR = 3;

/** Day-activity kinds (`phoenix-crm/day-activities.ts`) this review reads. */
export const FIELD_DAY_REVIEW_ADMIN_ACTIVITY = "admin_work";
export const FIELD_DAY_REVIEW_MEETING_ACTIVITIES: readonly string[] = ["meeting", "group_meeting"];

export type FieldDayReviewRole = "rep" | "manager";

/** One day activity as Phoenix CRM stores it. */
export type FieldDayReviewActivity = { type: string; halfDay: boolean };

/** A rep's own located Phoenix visits on the day, already split by the AM · PM · Pharmacies helper. */
export type FieldDayReviewVisits = { am: number; pm: number; pharmacies: number };

/** A rejected leave request covering the day. */
export type FieldDayReviewRejectedLeave = {
  /** Who refused it, as far as the request says. */
  rejectedBy: "hr" | "manager" | "unknown";
  /** `full_day`, `am_only` or `pm_only` — the part of the day he asked for. */
  dayPart: "full_day" | "am_only" | "pm_only";
  /** The leave type as the request names it, for the reason line. Optional. */
  leaveType?: string | null;
};

export type FieldDayReviewDay = {
  /** YYYY-MM-DD. */
  day: string;
  role: FieldDayReviewRole;
  /**
   * A leave request keeps the day unflagged (`requestKeepsDayUnflagged`): approved, or still waiting
   * while the day's flag carries no typed value yet.
   */
  requestOnFile: boolean;
  /** A calendar review request keeps the day unflagged, by the same rule: accepted, or still open. */
  calendarReviewOnFile: boolean;
  /** Phoenix CRM day activities he logged on the day. */
  activities: readonly FieldDayReviewActivity[];
  /** His own located Phoenix visits, or null when he logged none. */
  visits: FieldDayReviewVisits | null;
  /** A trip, an accepted review request, a day record or interviews prove the day. */
  provenByAnotherSource: boolean;
  /** Any CRM row, day activity or other proof of work exists for the day. */
  anythingRecorded: boolean;
  rejectedLeave: FieldDayReviewRejectedLeave | null;
  /**
   * His contracted working pattern (`employees.work_half`). A rep contracted for mornings only owes
   * no afternoon round, so his PM visits are never counted. Absent = a whole day.
   */
  contractHalf?: "full_day" | "am_only" | "pm_only";
};

export type FieldDayReviewFinding = {
  kind: FieldDayReviewKind;
  /** The line the Super Admin reads — and the employee, once a day value is entered. */
  reason: string;
  /** Plain facts for the evidence panel. */
  facts: Record<string, string | number | boolean | null>;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** The weekday name of a YYYY-MM-DD day. */
export function fieldDayWeekday(day: string): string {
  return WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()] ?? "";
}

function partWords(halfDay: boolean): string {
  return halfDay ? "half a day" : "the whole day";
}

function countWords(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * WHETHER A REQUEST ON FILE KEEPS THE DAY FROM BEING FLAGGED.
 *
 * A request decided in his favour — an APPROVED leave, an ACCEPTED calendar review request — is the
 * day's answer, and the day is never flagged. A request still WAITING (undecided, with another
 * approver, returned for edit, a review request not yet answered) leaves the day alone too, so the
 * same question is not asked twice — UNLESS the day's flag already carries a typed day value.
 *
 * That exception is the money one (risk review of PR 1029, 8 Dec 2026). A valued flag is a decision
 * the Super Admin has already taken, and the employee reads it and can dispute it. Without the
 * exception a leave request or a review request filed AFTERWARDS dropped the day from the next
 * collection, the reconcile retired the row for being absent, and the typed value went with it —
 * a deduction undone by filing a request nobody had answered. Now the valued flag stays until that
 * request is actually approved or accepted. Pure.
 */
export function requestKeepsDayUnflagged(input: {
  /** An approved leave, or an accepted calendar review request, covers the day. */
  decidedForHim: boolean;
  /** A request that is neither decided for him, rejected nor cancelled covers the day. */
  stillWaiting: boolean;
  /** The day's live flag already carries a typed day value above zero. */
  flagAlreadyValued: boolean;
}): boolean {
  if (input.decidedForHim) return true;
  return input.stillWaiting && !input.flagAlreadyValued;
}

/**
 * Every question one person-day raises. Empty when there is nothing to look at.
 *
 * The caller has already dropped Fridays, national holidays, CRM gap days, days outside the person's
 * hire date .. last working day, and days another live deduction charges. Everything else is here.
 */
export function judgeFieldDayReview(input: FieldDayReviewDay): FieldDayReviewFinding[] {
  // A request still on file, or a calendar review request, is the day's own conversation — the flag
  // would ask the same question twice.
  if (input.requestOnFile || input.calendarReviewOnFile) return [];

  const findings: FieldDayReviewFinding[] = [];
  const thursday = isFieldWorkforceThursday(input.day);
  const weekday = fieldDayWeekday(input.day);

  const admin = input.activities.filter((activity) => activity.type === FIELD_DAY_REVIEW_ADMIN_ACTIVITY);
  if (admin.length > 0) {
    // A whole-day entry beside a half-day one is a whole day.
    const halfDay = admin.every((activity) => activity.halfDay);
    findings.push({
      kind: input.role === "rep" ? "rep_admin_day" : "manager_admin_day",
      reason: `Admin work recorded in Phoenix CRM for ${partWords(halfDay)} (${weekday})`,
      facts: { activity: "Admin work", recordedFor: halfDay ? "Half day" : "Whole day", weekday },
    });
  }

  if (input.role === "rep" && !thursday) {
    const meetings = input.activities.filter((activity) => FIELD_DAY_REVIEW_MEETING_ACTIVITIES.includes(activity.type));
    if (meetings.length > 0) {
      const halfDay = meetings.every((activity) => activity.halfDay);
      const group = meetings.some((activity) => activity.type === "group_meeting");
      findings.push({
        kind: "rep_meeting_not_thursday",
        reason: `${group ? "Group meeting" : "Meeting"} recorded in Phoenix CRM for ${partWords(halfDay)} on a ${weekday} — meetings are held on Thursday`,
        facts: { activity: group ? "Group meeting" : "Meeting", recordedFor: halfDay ? "Half day" : "Whole day", weekday },
      });
    }
  }

  // Saturday to Wednesday only: Thursday is a morning-only day with no afternoon round to count.
  if (
    input.role === "rep" &&
    !thursday &&
    // A morning-only contract has no afternoon round to count (the Half Day rule's own exception).
    input.contractHalf !== "am_only" &&
    input.visits &&
    input.activities.length === 0 &&
    !input.provenByAnotherSource
  ) {
    const { am, pm, pharmacies } = input.visits;
    if (am + pm + pharmacies > 0 && pm < FIELD_DAY_REVIEW_PM_VISIT_FLOOR) {
      findings.push({
        kind: "rep_low_pm_visits",
        reason: `${countWords(pm, "PM visit", "PM visits")} recorded (fewer than ${FIELD_DAY_REVIEW_PM_VISIT_FLOOR}) — ${am} AM · ${pm} PM · ${countWords(pharmacies, "pharmacy", "pharmacies")}`,
        facts: { amVisits: am, pmVisits: pm, pharmacyVisits: pharmacies, pmVisitFloor: FIELD_DAY_REVIEW_PM_VISIT_FLOOR, weekday },
      });
    }
  }

  if (input.rejectedLeave && !input.anythingRecorded) {
    const by =
      input.rejectedLeave.rejectedBy === "hr" ? "HR" : input.rejectedLeave.rejectedBy === "manager" ? "the manager" : "the approver";
    const part =
      input.rejectedLeave.dayPart === "am_only" ? "morning " : input.rejectedLeave.dayPart === "pm_only" ? "afternoon " : "";
    const type = String(input.rejectedLeave.leaveType ?? "").trim();
    findings.push({
      kind: "rejected_leave_taken",
      reason: `${type ? `${type} — the` : "The"} ${part}leave request for this day was rejected by ${by}, and nothing was recorded on it`,
      facts: {
        leaveType: type || null,
        requestedPart: input.rejectedLeave.dayPart === "full_day" ? "Whole day" : input.rejectedLeave.dayPart === "am_only" ? "Morning" : "Afternoon",
        rejectedBy: by,
        weekday,
      },
    });
  }

  return findings;
}

/** One reason line for a day that raised more than one question. */
export function fieldDayReviewReason(findings: readonly FieldDayReviewFinding[]): string {
  return findings.map((finding) => finding.reason).join(" · ");
}

/** The words a kind is listed under on the screen and in the collection notes. */
export function fieldDayReviewKindLabel(kind: FieldDayReviewKind): string {
  switch (kind) {
    case "rep_admin_day":
      return "Rep admin day";
    case "manager_admin_day":
      return "Manager admin day";
    case "rep_meeting_not_thursday":
      return "Rep meeting not on a Thursday";
    case "rep_low_pm_visits":
      return `Fewer than ${FIELD_DAY_REVIEW_PM_VISIT_FLOOR} PM visits`;
    case "rejected_leave_taken":
      return "Rejected leave taken";
  }
}

/** Who refused a leave request, from its two decision fields. HR's refusal is named first. */
export function rejectedLeaveBy(request: { hrDecision?: string | null; managerDecision?: string | null }): "hr" | "manager" | "unknown" {
  const rejected = (value: string | null | undefined) => /reject/i.test(String(value ?? ""));
  if (rejected(request.hrDecision)) return "hr";
  if (rejected(request.managerDecision)) return "manager";
  return "unknown";
}

/**
 * Why a decision on a flagged day is refused, or null when it may be written.
 *
 * A flagged day proposes nothing, so "Approved for Payroll" needs a day value above zero on it first.
 * Saving a day value while it stays Pending, clearing it ("Do Not Take Action") and putting it back to
 * Pending are always allowed. Pure — `recordDecision` calls it after resolving the charge.
 */
export function flaggedDayApprovalRefusal(input: {
  sourceSystem: string | null | undefined;
  decisionStatus: string;
  appliedValue: number | null | undefined;
}): string | null {
  if (!isFieldDayReviewRow({ sourceSystem: input.sourceSystem })) return null;
  if (input.decisionStatus !== "Approved for Payroll") return null;
  if (input.appliedValue != null && Number.isFinite(input.appliedValue) && input.appliedValue > 0) return null;
  return "Validation: this day was flagged for review and has no day value yet. Enter the days to deduct first (0.25, 0.5, 1 …), then approve it — or choose Do Not Take Action to clear it.";
}
