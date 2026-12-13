// THE FIELD COACHING REPORT IS OWED FOR EVERY DAY A DISTRICT MANAGER PLANS WITH A REP (owner, 13 Dec
// 2026, Salma Labib's voice note: "once he plans the visit in his weekly plan it is mandatory that he
// fills a Field Coaching Report … no manager can submit his weekly plan until he submits the coaching
// report"). Asked, he chose:
//
//   from      the first week of 2027 — the week of Saturday 2 January 2027. Nothing earlier is owed.
//   how many  one report per rep per day: a morning and an afternoon with the same rep make one.
//   the gate  "he can't put next week's plan until he finishes all the reports of the reps in the
//             current plan" — every with-a-rep day of every SENT week before the one he is sending
//             must have a report he has submitted (shared with the rep), written day by day as the
//             visits happen. A draft does not count.
//   who       District Managers only (the DM's own plan kind, `dm`). A test account is never blocked.
//
// A planned day that did not take place is answered with a reason instead of a report ("The visit did
// not take place"), so a rep on leave never locks his manager's next week. A rep he can no longer
// write for (resigned, moved to another team) owes nothing — the service asks `canFillForRep`.
//
// PURE: no database, no session. The reads are ./plan-gate-reader.ts. Pinned by
// tests/rep-development-plan-gate.test.ts.

import { canonicalHrIdKey } from "@/lib/hr-id";

/** The Saturday that starts the first plan week of 2027: the first week whose rep days owe a report. */
export const FIELD_COACHING_REQUIRED_FROM = "2027-01-02";

/** One planned day with one rep. */
export type PlannedRepDay = { repHrId: string; date: string };

/** A report already on file for one rep and one day, as the gate reads it. */
export type FiledReport = { repHrId: string; coachHrId: string; visitDate: string; submitted: boolean };

/** One report still owed. */
export type OwedRepDay = PlannedRepDay & { repName: string };

/** One key per person, the legacy alias folded (src/lib/hr-id.ts). Empty when there is none. */
function key(value: string | null | undefined): string {
  return canonicalHrIdKey(value) ?? "";
}

/**
 * The rep-days still owed. Each planned (rep, day) once, whichever halves he spent with the rep; a day
 * before FIELD_COACHING_REQUIRED_FROM owes nothing; a day answered by a report this manager SUBMITTED
 * for that rep and that date owes nothing. A draft is still owed. `mayWriteFor` drops a rep he can no
 * longer write for. Sorted by date, then by name.
 */
export function owedFieldCoachingDays(input: {
  managerHrId: string;
  planned: readonly PlannedRepDay[];
  filed: readonly FiledReport[];
  nameOf: (repHrId: string) => string;
  mayWriteFor: (repHrId: string) => boolean;
}): OwedRepDay[] {
  const manager = key(input.managerHrId);
  const answered = new Set(
    input.filed
      .filter((report) => report.submitted && key(report.coachHrId) === manager)
      .map((report) => `${key(report.repHrId)}|${report.visitDate}`),
  );
  const seen = new Set<string>();
  const owed: OwedRepDay[] = [];
  for (const day of input.planned) {
    const repKey = key(day.repHrId);
    if (!repKey || day.date < FIELD_COACHING_REQUIRED_FROM) continue;
    const id = `${repKey}|${day.date}`;
    if (seen.has(id) || answered.has(id)) continue;
    seen.add(id);
    if (!input.mayWriteFor(day.repHrId)) continue;
    owed.push({ date: day.date, repHrId: day.repHrId, repName: input.nameOf(day.repHrId) });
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

/** The words the send is refused with: every owed report by name and day, and where to write them. */
export function fieldCoachingGateMessage(owed: readonly OwedRepDay[]): string {
  const list = owed.map((day) => `${day.repName} (${owedDayLabel(day.date)})`).join(", ");
  const count = owed.length === 1 ? "1 Field Coaching Report" : `${owed.length} Field Coaching Reports`;
  return `Submit your Field Coaching Reports before you send next week's plan. ${count} from your plan ${owed.length === 1 ? "is" : "are"} still waiting: ${list}. Write them in Rep Development; a planned day that did not take place is answered there with its reason.`;
}
