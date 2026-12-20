// THE FIELD COACHING REPORT IS OWED FOR EVERY DAY A DISTRICT MANAGER WAS CONFIRMED IN THE FIELD WITH A
// REP (owner, 13 Dec 2026, Salma Labib's voice note: "no manager can submit his weekly plan until he
// submits the coaching report"; and, 14 Dec 2026: "even if he put the plan, this plan is confirmed that it
// is done when the rep submit a double visit with the manager … he enters the report on the people he went
// out with, not the ones he put in the plan, and then picks a reason for each one who was in the plan and
// he did not go out with"). Asked, he chose:
//
//   from      the first week of 2027 — the week of Saturday 2 January 2027. Nothing earlier is owed.
//   confirmed a day with a rep is DONE only once the rep records a double (or chain) visit naming him —
//             the manager report's own rule (countsAsManagersDoubleVisit, on validated customers).
//   a report  for every confirmed (rep, day): one per rep per day, a morning and an afternoon make one.
//   off plan  a confirmed day he did NOT plan still owes the report, marked "Not in your plan", and he
//             says why he changed the plan, from the same short list (owner: "Same short list + Other").
//   a reason  for every planned with-a-rep day the rep did not confirm: he picks why he did not go
//             (FIELD_COACHING_REASONS — the owner's short list, "remove rep sick", + Other typed). A day
//             whose visits are still open (before 02:00 Cairo the next morning) is not asked yet: the rep
//             may still record it.
//   the gate  he cannot send next week's plan while any of those is missing, for every SENT week before
//             the one he is sending. A draft report does not count.
//   who       District Managers only (the DM's own plan kind, `dm`). A test account is never blocked.
//
// A rep he can no longer write for (resigned, moved to another team) owes nothing — the service asks
// `canFillForRep`.
//
// PURE: no database, no session. The reads are ./plan-gate-reader.ts. Pinned by
// tests/rep-development-plan-gate.test.ts.

import { canonicalHrIdKey } from "@/lib/hr-id";

/** The Saturday that starts the first plan week of 2027: the first week whose rep days owe a report. */
export const FIELD_COACHING_REQUIRED_FROM = "2026-12-01"; // PREVIEW ONLY (owner, 20 Dec 2026): reverted before merge; the rule is "2027-01-02".

/**
 * Why a planned day with a rep did not happen, or why he went with a rep he had not planned — the owner's
 * short list (14 Dec 2026: "short + other but remove rep sick"). The codes are stored; the labels are shown.
 */
export const FIELD_COACHING_REASONS = [
  { code: "rep_on_leave", label: "The rep was on leave" },
  { code: "manager_leave_or_sick", label: "I was on leave or sick" },
  { code: "meeting_or_training", label: "A meeting or training" },
  { code: "changed_with_approval", label: "Changed with my manager's approval" },
  { code: "other", label: "Other" },
] as const;

export type FieldCoachingReasonCode = (typeof FIELD_COACHING_REASONS)[number]["code"];

/** "Other" needs a typed reason of at least this many characters, and at most the second. */
export const FIELD_COACHING_OTHER_MIN = 10;
export const FIELD_COACHING_OTHER_MAX = 1000;

/**
 * A picked reason, checked. Answers the code and the words stored beside it — the label, or for Other the
 * typed text — or the error to show.
 */
export function parseFieldCoachingReason(
  code: unknown,
  other: unknown,
): { ok: true; code: FieldCoachingReasonCode; text: string } | { ok: false; error: string } {
  const picked = FIELD_COACHING_REASONS.find((reason) => reason.code === code);
  if (!picked) return { ok: false, error: "Choose a reason from the list." };
  if (picked.code !== "other") return { ok: true, code: picked.code, text: picked.label };
  const text = typeof other === "string" ? other.trim().replace(/\s+/g, " ").slice(0, FIELD_COACHING_OTHER_MAX) : "";
  if (text.length < FIELD_COACHING_OTHER_MIN) {
    return { ok: false, error: `Write the reason (at least ${FIELD_COACHING_OTHER_MIN} characters).` };
  }
  return { ok: true, code: "other", text };
}

/** One planned day with one rep. */
export type PlannedRepDay = { repHrId: string; date: string };

/** One day a rep recorded a double or chain visit naming this manager. */
export type ConfirmedRepDay = { repHrId: string; date: string };

/** A report already on file for one rep and one day, as the gate reads it. */
export type FiledReport = {
  repHrId: string;
  coachHrId: string;
  visitDate: string;
  submitted: boolean;
  /** A planned day answered with the reason he did not go: no scores, nothing to acknowledge. */
  notHeld: boolean;
  /** He has said why this day was not in his plan. */
  offPlanAnswered: boolean;
};

/**
 * What is still owed for one rep and one day:
 *   report         — they were in the field together and his report is not submitted yet;
 *   offPlanReason  — the report is submitted but the day was not in his plan, and he has not said why;
 *   reason         — he planned the day, the rep recorded no visit with him, and he has not said why.
 */
export type OwedKind = "report" | "offPlanReason" | "reason";

/** One thing still owed. `offPlan`: the rep confirmed a day he had not planned. */
export type OwedRepDay = { repHrId: string; date: string; repName: string; kind: OwedKind; offPlan: boolean };

/** One key per person, the legacy alias folded (src/lib/hr-id.ts). Empty when there is none. */
function key(value: string | null | undefined): string {
  return canonicalHrIdKey(value) ?? "";
}

/**
 * Everything still owed, one entry per (rep, day). `visitDay` is the Cairo visit day (today until 02:00 the
 * next morning): a planned day on or after it is still open, so an unconfirmed one is not asked yet. A day
 * before FIELD_COACHING_REQUIRED_FROM owes nothing. `mayWriteFor` drops a rep he can no longer write for.
 * Sorted by date, then by name.
 */
export function owedFieldCoachingDays(input: {
  managerHrId: string;
  planned: readonly PlannedRepDay[];
  confirmed: readonly ConfirmedRepDay[];
  filed: readonly FiledReport[];
  visitDay: string;
  nameOf: (repHrId: string) => string;
  mayWriteFor: (repHrId: string) => boolean;
}): OwedRepDay[] {
  const manager = key(input.managerHrId);
  const idOf = (repHrId: string, date: string) => `${key(repHrId)}|${date}`;
  const mine = input.filed.filter((report) => key(report.coachHrId) === manager);
  const reportOf = new Map<string, FiledReport>();
  const notHeld = new Set<string>();
  for (const report of mine) {
    const id = idOf(report.repHrId, report.visitDate);
    if (report.notHeld) notHeld.add(id);
    else if (report.submitted && (!reportOf.has(id) || report.offPlanAnswered)) reportOf.set(id, report);
  }

  const days = new Map<string, { repHrId: string; date: string; planned: boolean; confirmed: boolean }>();
  const note = (day: PlannedRepDay, field: "planned" | "confirmed") => {
    if (!key(day.repHrId) || day.date < FIELD_COACHING_REQUIRED_FROM) return;
    const id = idOf(day.repHrId, day.date);
    const entry = days.get(id) ?? { repHrId: day.repHrId, date: day.date, planned: false, confirmed: false };
    entry[field] = true;
    days.set(id, entry);
  };
  for (const day of input.planned) note(day, "planned");
  for (const day of input.confirmed) note(day, "confirmed");

  const owed: OwedRepDay[] = [];
  for (const [id, day] of days) {
    const report = reportOf.get(id);
    let kind: OwedKind | null = null;
    if (day.confirmed) {
      if (!report) kind = "report";
      else if (!day.planned && !report.offPlanAnswered) kind = "offPlanReason";
    } else if (!report && !notHeld.has(id) && day.date < input.visitDay) {
      kind = "reason";
    }
    if (!kind || !input.mayWriteFor(day.repHrId)) continue;
    owed.push({ date: day.date, kind, offPlan: day.confirmed && !day.planned, repHrId: day.repHrId, repName: input.nameOf(day.repHrId) });
  }
  return owed.sort((left, right) => left.date.localeCompare(right.date) || left.repName.localeCompare(right.repName));
}

/** Does the gate bind this send at all? A District Manager's week, from the second week of 2027 on, never a test account. */
export function fieldCoachingGateBinds(input: { plannerKind: string; weekStart: string; isTest: boolean }): boolean {
  return input.plannerKind === "dm" && !input.isTest && input.weekStart > FIELD_COACHING_REQUIRED_FROM;
}

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sat 2 Jan" for an ISO day. */
export function owedDayLabel(isoDay: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!match) return isoDay;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return `${weekdays[date.getUTCDay()]} ${Number(match[3])} ${months[Number(match[2]) - 1]}`;
}

/** What one owed entry asks of him, in his words — the owed list and the refusal share it. */
export function owedKindLabel(day: Pick<OwedRepDay, "kind" | "offPlan">): string {
  if (day.kind === "reason") return "Planned, but no double visit was recorded: choose why";
  if (day.kind === "offPlanReason") return "Not in your plan: choose why you changed it";
  return day.offPlan ? "Not in your plan: write the report and choose why" : "Write the report";
}

/** The words the send is refused with: every owed entry by name and day, grouped by what it needs. */
export function fieldCoachingGateMessage(owed: readonly OwedRepDay[]): string {
  const named = (kind: OwedKind) =>
    owed
      .filter((day) => day.kind === kind)
      .map((day) => `${day.repName} (${owedDayLabel(day.date)}${kind === "report" && day.offPlan ? ", not in your plan" : ""})`)
      .join(", ");
  const parts: string[] = [];
  const reports = named("report");
  const offPlan = named("offPlanReason");
  const reasons = named("reason");
  if (reports) parts.push(`Write the Field Coaching Report for ${reports}.`);
  if (offPlan) parts.push(`Choose why you changed your plan for ${offPlan}.`);
  if (reasons) parts.push(`Choose why you did not go out with ${reasons}, who ${owed.filter((day) => day.kind === "reason").length === 1 ? "was" : "were"} in your plan.`);
  return `Finish your Field Coaching Reports before you send next week's plan. ${parts.join(" ")} Do it in Rep Development.`;
}
