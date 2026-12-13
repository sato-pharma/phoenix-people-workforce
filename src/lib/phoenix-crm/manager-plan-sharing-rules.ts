/**
 * Phoenix CRM — the sales, product and training managers see one another's approved weeks, and send a Conflict Request
 * (owner, 2026-12-13: "implement this", on Hossam Reda's email "Plan alignment" of the same day).
 *
 * His words: "a tab or a button in the calendar plan that shows other team plans, so whoever submit a plan on the
 * system and got approved it shows to others managers (mentioned in this email), so they can either plan or send a
 * Conflict Request, which means he/she have a plan in the same day with the same person … the sales manager plan
 * and view would have an upper hand."
 *
 * 🔴 THE CIRCLE IS THE SENIOR PLANNERS — the regional and national sales managers, the product managers and the
 * Training Manager — plus three readers who plan nothing here: the CEO, the Marketing Manager and the Super Admin.
 * A district manager is not in it (nobody in the email is one) and a rep never sees any of it.
 *
 * 🔴 ONLY AN APPROVED WEEK IS SHOWN TO THE OTHERS ("got approved"). The viewer's own week shows whatever its state,
 * so he can plan around the others.
 *
 * 🔴 TWO MANAGERS WITH THE SAME PERSON ON THE SAME DAY IS SHOWN PLAINLY, NEVER AS A WARNING (owner, 2026-10-24:
 * "show as chain visit, not a warning"). Whether it is a conflict is the managers' call: a Conflict Request is
 * something one of them SENDS, never something the screen raises by itself.
 *
 * 🔴 THE SALES MANAGER'S PLAN COMES FIRST. When a sales manager (regional or national) and a product manager or
 * the Training Manager disagree, the sales manager may keep his plan and the other may not refuse to move: a
 * request a sales manager sends cannot be answered "My plan stays" by the other side.
 *
 * Pure — no database, no notice — so every rule here is tested as it stands.
 */

import type { ManagerHalf, ManagerPlannerKind, ManagerPlanStatus, ManagerSlotKind } from "@/lib/phoenix-crm/manager-plan-rules";
import { personKey } from "@/lib/phoenix-crm/scope";

/** The Managers' plans page: the two notices open it, and the planner's week step and the Planning Calendar link to it. */
export const MANAGER_SHARED_PLANS_PATH = "/employee-portals/plans/managers";

/** The planners whose approved weeks the circle shares. Never a district manager. */
export const SHARED_PLANNER_KINDS: readonly SharedPlannerKind[] = ["rsm", "nsm", "pm", "tm"];

export type SharedPlannerKind = Exclude<ManagerPlannerKind, "dm">;

export function isSharedPlannerKind(kind: unknown): kind is SharedPlannerKind {
  return kind === "rsm" || kind === "nsm" || kind === "pm" || kind === "tm";
}

/** A sales manager — district, regional or national. The other side is the product managers and the Training Manager. */
export function isSalesPlannerKind(kind: ManagerPlannerKind): boolean {
  return kind === "dm" || kind === "rsm" || kind === "nsm";
}

/** The roles who read the circle's weeks without planning one: the CEO, the Marketing Manager (who asked for it) and the Super Admin. */
export const SHARED_PLANS_READER_ROLES: ReadonlySet<string> = new Set(["CEO", "Marketing Manager", "Super Admin"]);

/** planner — sees the weeks and sends and answers requests; reader — sees the weeks only; null — not in the circle. */
export type SharedPlansAccess = "planner" | "reader" | null;

export function sharedPlansAccess(input: { writerKind: ManagerPlannerKind | null; role: string; isSuperAdmin: boolean }): SharedPlansAccess {
  if (input.writerKind && isSharedPlannerKind(input.writerKind)) return "planner";
  if (input.isSuperAdmin || SHARED_PLANS_READER_ROLES.has(input.role)) return "reader";
  return null;
}

/** One half-day as the shared view weighs it. */
export type SharedHalfDayPeople = {
  slotId: string;
  managerHrId: string;
  date: string;
  half: ManagerHalf;
  kind: ManagerSlotKind;
  /** With a rep: the rep's seat. */
  repSeatId: string | null;
  /** With a district manager: the district manager's seat. */
  scopeDmSeatId: string | null;
  /** The areas ticked on With a district manager, or the Training Manager's one area. */
  areaSeatIds: ReadonlyArray<string>;
};

/** The half-day kinds that are spent WITH a person of the field — the only ones a Conflict Request is about. */
export function isWithAPersonKind(kind: ManagerSlotKind): boolean {
  return kind === "with_rep" || kind === "with_dm" || kind === "with_area";
}

/**
 * The seats a half-day is spent with: the rep's seat, or the district manager's seat and every area ticked with him,
 * or the Training Manager's area. A half-day with another manager, a single visit or Admin is with nobody of the field.
 */
export function halfDayPeopleSeats(half: Pick<SharedHalfDayPeople, "kind" | "repSeatId" | "scopeDmSeatId" | "areaSeatIds">): string[] {
  const seats = new Set<string>();
  if (half.kind === "with_rep" && half.repSeatId) seats.add(half.repSeatId);
  if (half.kind === "with_dm" && half.scopeDmSeatId) seats.add(half.scopeDmSeatId);
  if (half.kind === "with_dm" || half.kind === "with_area") for (const seat of half.areaSeatIds) if (seat) seats.add(seat);
  return [...seats];
}

/** Another manager's half-day that meets this one: the same date, someone else, at least one person in common. */
export type SharedOverlap = { slotId: string; managerHrId: string; seatIds: string[] };

/**
 * For every half-day, the OTHER managers' half-days of the same DATE (either half — "the same day") that are with at
 * least one of the same people. Each manager's own half-days never meet each other.
 */
export function sameDaySamePerson(halves: ReadonlyArray<SharedHalfDayPeople>): Map<string, SharedOverlap[]> {
  const out = new Map<string, SharedOverlap[]>();
  const seatsOf = new Map(halves.map((half) => [half.slotId, halfDayPeopleSeats(half)]));
  const byDate = new Map<string, SharedHalfDayPeople[]>();
  for (const half of halves) byDate.set(half.date, [...(byDate.get(half.date) ?? []), half]);
  for (const half of halves) {
    const mine = new Set(seatsOf.get(half.slotId) ?? []);
    if (mine.size === 0) continue;
    const me = personKey(half.managerHrId);
    const found: SharedOverlap[] = [];
    for (const other of byDate.get(half.date) ?? []) {
      if (other.slotId === half.slotId || personKey(other.managerHrId) === me) continue;
      const shared = (seatsOf.get(other.slotId) ?? []).filter((seat) => mine.has(seat));
      if (shared.length > 0) found.push({ slotId: other.slotId, managerHrId: other.managerHrId, seatIds: shared });
    }
    if (found.length > 0) out.set(half.slotId, found);
  }
  return out;
}

// ── The Conflict Request ────────────────────────────────────────────────────────────────────────

export type ConflictAnswer = "i_change" | "together" | "mine_stays";

export function isConflictAnswer(value: unknown): value is ConflictAnswer {
  return value === "i_change" || value === "together" || value === "mine_stays";
}

export const CONFLICT_ANSWER_LABEL: Record<ConflictAnswer, string> = {
  i_change: "I will change my plan",
  together: "We go together",
  mine_stays: "My plan stays",
};

export const CONFLICT_MESSAGE_MAX = 500;

/** Whose plan comes first between two planners: the sales manager's, when exactly one of them is a sales manager. */
export function conflictPriority(senderKind: ManagerPlannerKind, recipientKind: ManagerPlannerKind): "sender" | "recipient" | null {
  const senderSales = isSalesPlannerKind(senderKind);
  const recipientSales = isSalesPlannerKind(recipientKind);
  if (senderSales === recipientSales) return null;
  return senderSales ? "sender" : "recipient";
}

/**
 * The answers the recipient may give. 🔴 When the SENDER is the sales manager and the recipient is not, "My plan
 * stays" is not one of them — the sales manager's plan comes first ("would have an upper hand").
 */
export function conflictAnswerChoices(recipientKind: ManagerPlannerKind, senderKind: ManagerPlannerKind): ConflictAnswer[] {
  return conflictPriority(senderKind, recipientKind) === "sender" ? ["i_change", "together"] : ["i_change", "together", "mine_stays"];
}

/** The one line both sides read on a request between a sales manager and the other side; null when neither comes first. */
export function conflictPriorityLine(senderKind: ManagerPlannerKind, recipientKind: ManagerPlannerKind): string | null {
  const first = conflictPriority(senderKind, recipientKind);
  if (first === null) return null;
  return first === "sender"
    ? "The sales manager's plan comes first, so the other plan moves or the two go together."
    : "The sales manager's plan comes first, so it may stay as it is.";
}

/** "morning" or "afternoon". */
export function halfWords(half: ManagerHalf): string {
  return half === "AM" ? "morning" : "afternoon";
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Saturday 13 Dec" from an ISO day — built from digits, so the server and the browser print the same bytes. */
export function sharedDayHeading(isoDay: string): string {
  const [year, month, day] = isoDay.split("-").map(Number);
  if (!year || !month || !day) return isoDay;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]}`;
}

// ── What the page reads ────────────────────────────────────────────────────────────────────────

/** One other manager on the same day with the same person: "Ali Mohamed (AM and PM) — With Osama Mohamed · Assuit 2". */
export type SharedOverlapView = { name: string; halves: string; text: string };

/**
 * The overlap lines of one half-day, one per other manager and plan: his two halves with the same person on the same
 * day are ONE line naming both halves ("AM and PM"), never the same line twice (preview of PR 1090, 2026-12-13).
 */
export function overlapLines(entries: ReadonlyArray<{ name: string; half: ManagerHalf; text: string }>): SharedOverlapView[] {
  const grouped = new Map<string, { name: string; text: string; halves: Set<ManagerHalf> }>();
  for (const entry of entries) {
    const key = `${entry.name}|${entry.text}`;
    const line = grouped.get(key) ?? { name: entry.name, text: entry.text, halves: new Set<ManagerHalf>() };
    line.halves.add(entry.half);
    grouped.set(key, line);
  }
  return [...grouped.values()].map((line) => ({
    name: line.name,
    halves: line.halves.has("AM") && line.halves.has("PM") ? "AM and PM" : [...line.halves][0] ?? "",
    text: line.text,
  }));
}

export type SharedHalfView = {
  slotId: string;
  date: string;
  half: ManagerHalf;
  kind: string;
  /** "With Ahmed Ali · Nasr City" — the line the Conflict Request names too. */
  text: string;
  line: string | null;
  note: string | null;
  /** Other managers with the same person on the same day — shown plainly, never as a warning. */
  alsoThere: SharedOverlapView[];
  /** The viewer may send a Conflict Request about this half-day. */
  canRequest: boolean;
  /** The viewer already has an open request about it. */
  requested: boolean;
};

export type SharedPlanPerson = {
  hrId: string;
  name: string;
  title: string;
  isSales: boolean;
  isViewer: boolean;
  status: ManagerPlanStatus | null;
  statusLabel: string;
  halves: SharedHalfView[];
};

export type SharedConflictView = {
  id: string;
  direction: "incoming" | "outgoing";
  otherName: string;
  otherTitle: string;
  date: string;
  half: ManagerHalf;
  subject: string;
  message: string | null;
  status: "open" | "answered" | "withdrawn";
  answer: ConflictAnswer | null;
  answerLabel: string | null;
  answerNote: string | null;
  priorityLine: string | null;
  /** Open and incoming: the answers he may give. Empty otherwise. */
  choices: Array<{ key: ConflictAnswer; label: string }>;
  canWithdraw: boolean;
  createdAt: string;
};

export type SharedPlansView = {
  access: "planner" | "reader";
  weekStart: string;
  weeks: Array<{ weekStart: string; label: string }>;
  days: string[];
  people: SharedPlanPerson[];
  /** Planners of the circle with no approved week yet, by name — so an empty column is never read as a free week. */
  notApproved: string[];
  requests: SharedConflictView[];
};


/** The weeks the view offers: four before this one, this one, and the coming one. Saturdays, oldest first. */
export const SHARED_WEEKS_BACK = 4;
