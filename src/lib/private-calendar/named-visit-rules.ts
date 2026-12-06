/**
 * Private calendar — which review requests can name visits, and the shapes of what the Super Admin is offered.
 *
 * The browser-safe half of `named-visits.ts` (that file needs node:crypto for the visit id), so the Calendar
 * Disputes inbox and the Dispute Center box ask the SAME question the server asks before they spend a read:
 * an accepted request about a whole empty day, explained from the reason list with a reason that can name
 * visits, for one day. Pure — no database, no Node module.
 */

import type { ExplainReasonCode } from "@/lib/dispute-center/explain-reasons.ts";

/**
 * The reasons whose words can name visits. Training and Meeting name the trainer or the colleague in the
 * room ("Dr. Hossam and Dr. Salma can also confirm the Learning Journey training"), never a visit.
 */
export const NAMED_VISIT_REASONS: ReadonlySet<ExplainReasonCode> = new Set<ExplainReasonCode>(["other", "double_visit"]);

// ── What the Super Admin is offered and what his ticks entered (owner, 5 Dec 2026: "confirmation first") ──
// Pure types, so the Dispute Center box reads them without naming a server module.

/**
 * Where one found customer stands. `can_enter` is the only state he can tick; the rest say why not.
 *  - entered          this request's visit is already on the record (an earlier confirm).
 *  - already_visited  he has another visit to this customer that day — one a customer a day.
 *  - needs_address    a vacant territory's customer with no address on file: a manager's visit there needs one.
 */
export type NamedVisitItemState = "can_enter" | "entered" | "already_visited" | "needs_address";

export type NamedVisitProposalItem = {
  /** The customer's key on his list — what a tick sends back. */
  key: string;
  name: string;
  speciality: string | null;
  isPharmacy: boolean;
  /** The words in the request he was found by. */
  phrase: string;
  /** On the plan he had for that day: a rep's SENT plan, a manager's single-visit half-day. */
  onPlan: boolean;
  /** Carried over and not validated yet: the visit counts once he is. */
  pending: boolean;
  state: NamedVisitItemState;
};

export type NamedVisitProposal = {
  disputeId: string;
  employeeHrId: string;
  employeeName: string | null;
  date: string;
  /** ready: his words were read against the list; skipped: the request names no visit; failed: a read failed. */
  status: "ready" | "skipped" | "failed";
  /** Why the words were not read, or why the read failed, in one sentence. */
  why: string | null;
  /** True only once the day is accepted — the server refuses a tick before. */
  canEnter: boolean;
  /** The person's own words, as he wrote them. */
  detailText: string | null;
  items: NamedVisitProposalItem[];
  ambiguous: Array<{ phrase: string; names: string[] }>;
  notOnList: string[];
};

export type NamedVisitOutcome = {
  disputeId: string;
  employeeHrId: string;
  employeeName: string | null;
  date: string;
  entered: Array<{ name: string; pending: boolean }>;
  /** Entered from this request before — a second confirm writes nothing. */
  enteredEarlier: string[];
  /** He already has a visit to this customer that day, so it stands as it is. */
  alreadyVisited: string[];
  /** A vacant territory's customer with no address on file: a manager's visit there needs one. */
  needsAddress: string[];
  failed: Array<{ name: string; error: string }>;
};

/** Why a request names no visit to enter, in words for the record; null when its words are read. */
export type NamedVisitSkip =
  | "not_accepted"
  | "names_an_item"
  | "no_explanation"
  | "reason_names_no_visit"
  | "several_days"
  | "picked_from_list";

export const NAMED_VISIT_SKIP_TEXT: Readonly<Record<NamedVisitSkip, string>> = {
  not_accepted: "The request is not accepted.",
  names_an_item: "The request is about one entry of the calendar, not an empty day.",
  no_explanation: "The request was filed before the reason list, so it names no visits.",
  reason_names_no_visit: "Training and Meeting name who was in the room, never a visit.",
  several_days: "The explanation covers several days, so which day each visit was on cannot be told.",
  picked_from_list: "Each visit was picked from the list and is decided on its own.",
};

/**
 * Whether a request's words are read for visits at all: an ACCEPTED request about a whole empty day (no item),
 * explained from the reason list with a reason that can name visits, for ONE day. Pure, so the accept button
 * and the backfill job ask the same question.
 */
export function namedVisitRequestSkip(input: {
  status: string;
  itemSource: string | null;
  explanation: { reasonCode: ExplainReasonCode; dates: readonly string[] } | null | undefined;
}): NamedVisitSkip | null {
  if (input.status !== "accepted") return "not_accepted";
  if (input.itemSource) return "names_an_item";
  if (!input.explanation) return "no_explanation";
  // "Visits I did not log on Phoenix" names no visit in words: each one was picked and is decided on its own
  // (`visit-claims.ts`). Its approved visits carry the same ids, so a rejection takes them back the same way.
  if (input.explanation.reasonCode === "unlogged_visits") return "picked_from_list";
  if (!NAMED_VISIT_REASONS.has(input.explanation.reasonCode)) return "reason_names_no_visit";
  if (new Set(input.explanation.dates).size !== 1) return "several_days";
  return null;
}
