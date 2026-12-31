/**
 * Phoenix CRM — the daily nudge to a slow approver, composed. No I/O.
 *
 * Owner, 2026-10-02. Three things in the module wait on a person before they count or happen, each at a
 * district manager's step and then at the SFE step:
 *
 *   - a LIST REQUEST — a grade change (the territory's reviewer alone), a drop, an add or a bring-back
 *     (the reviewer, then SFE) — `phoenix_crm_list_requests`, status `pending`, step read from `stage`;
 *   - an OFF-PLAN VISIT — counts in nothing until the reviewer and then SFE approve it —
 *     `phoenix_crm_unplanned_visits`, status `manager_pending` / `sfe_pending`;
 *   - a REQUEST TO EDIT A SENT WEEK — the reviewer, then SFE, then HR —
 *     `phoenix_crm_plan_edit_requests`, status `manager_pending` / `sfe_pending` (HR's own step is the
 *     owner's, and is not nudged).
 *
 * 🔴 AND, SINCE 2026-10-08, THE THING THE MODULE SENDS MOST AND NUDGED LEAST — A SENT WEEKLY PLAN:
 * `phoenix_crm_plans`, status `submitted`, in the weeks the Team tab lists. It was missing from this
 * run entirely, so a week could sit submitted for days on one notice sent the evening it arrived,
 * while the rep who sent it could not change a day of it. It has **no SFE step** — the SFE Manager
 * returns a week and approves none — so it is the territory reviewer's alone, and it is named FIRST in
 * the message because it is the one that holds a rep's whole week.
 *
 * AND, SINCE 2026-12-23 (owner: "Add them"), A MANAGER'S OWN SENT WEEK — `phoenix_crm_manager_plans`,
 * `submitted` (the first approver's) or `first_approved` (the second's). Nine of them had ended with
 * nobody deciding. It sits on no territory, so it is judged apart (`managerWeekWaiting`): told to the
 * approver STORED ON THE WEEK, who decides it in the Approvals Hub and not in Team, and dropped once its
 * Thursday passes, when nobody can decide it any more.
 *
 * Each is told to its approver ONCE, when it is raised. Nothing reminded anybody after that, so an
 * item could sit at one step for days while the rep it belongs to waited. Once a day, at 09:57 Cairo,
 * whoever has something waiting on him for MORE THAN 24 HOURS at his step gets ONE message naming the
 * counts by kind — "3 list requests, 1 off-plan visit and 1 request to edit a week have waited more
 * than a day" — in-app, by Telegram and to the phone, never by email, opening Team.
 *
 * WHO IS TOLD is the decide rule itself, never a second copy of it (server/access.ts): the manager step
 * is the territory's reviewer (`territoryReviewer`, as `canDecideUnplannedVisit` and
 * `canDecidePlanEdit` read it — the nearest occupied manager seat above the territory, never the CEO,
 * never the rep himself); the SFE step is every SFE Manager, through the resolver the plan-edit
 * notices use (`sfeManagerHrIds`). Only a territory in an open line counts, as the Team tab shows only
 * those. An item with nobody at its step — a vacant chain, no SFE Manager on file — is counted as
 * unaddressed and told to nobody, exactly as its first notice was.
 *
 * WHEN IT STARTED WAITING is when it reached the step it is on: the raise for the first step, the
 * manager's yes for the SFE step (or the raise, for an item that started at SFE because the chain was
 * vacant). So an item the manager approved an hour ago is not yet SFE's to be nudged about.
 *
 * 🔴 AN ADD THAT STOPS A REP'S VISITS IS SAID IN THOSE WORDS, AND THE MANAGER ABOVE IS COPIED (owner,
 * 2026-12-28: "send a notification for managers, CC the managers of managers" — you have approvals to look at,
 * because reps cannot log visits while they are unanswered). A rep's second visit to a customer met outside his
 * list is refused until the add is approved (`unvalidatedVisitRefused`), so an add request over a day old on a
 * customer already visited once leads its approver's ONE message, and the next manager up the territory's chain
 * gets one message of his own naming who has not answered and how many. The chain never holds the CEO, so a step
 * held by the top manager or by SFE is copied to nobody.
 *
 * Nobody hears about something already decided: the run reads what is waiting at the moment it runs,
 * real entries only (`is_test = false`). One message per approver per Cairo day — the key carries both.
 */

import { isManagerWeekEndedUndecided, managerPlanStage, type ManagerPlanStatus } from "@/lib/phoenix-crm/manager-plan-rules";
import { managerChain, personKey, TERRITORY_TIER, territoryReviewer, type OrgIndex } from "@/lib/phoenix-crm/scope";

export const APPROVAL_NUDGE_JOB_SLUG = "phoenix-crm-approval-nudge";

/** 09:57 Cairo, every day. On :57 at 9, a minute no other job holds. */
export const APPROVAL_NUDGE_CRON = "57 9 * * *";

/** Waiting at one step for MORE than this is waiting too long. */
export const APPROVAL_NUDGE_AFTER_MS = 24 * 60 * 60 * 1000;

export type ApprovalKind = "manager_week" | "list_request" | "unplanned_visit" | "plan_edit" | "weekly_plan";

export type ApprovalStage = "manager" | "sfe";

/** The order the message names them in. */
export const APPROVAL_KINDS: readonly ApprovalKind[] = ["manager_week", "weekly_plan", "list_request", "unplanned_visit", "plan_edit"];

const KIND_WORDS: Record<ApprovalKind, readonly [one: string, many: string]> = {
  manager_week: ["manager's weekly plan", "managers' weekly plans"],
  list_request: ["list request", "list requests"],
  unplanned_visit: ["off-plan visit", "off-plan visits"],
  plan_edit: ["request to edit a week", "requests to edit a week"],
  weekly_plan: ["weekly plan", "weekly plans"],
};

/** Something waiting on a TERRITORY's reviewer or on SFE. A manager's own week is `WaitingManagerWeek`. */
export type WaitingApproval = {
  kind: Exclude<ApprovalKind, "manager_week">;
  seatId: string;
  stage: ApprovalStage;
  /** When it reached the step it is waiting at (`waitingSinceOf`). */
  waitingSince: string;
  /** An add request whose customer takes no further visit from the rep until it is approved. */
  stopsVisits?: boolean;
};

/** A manager's sent week at one approver's step. `approverHrId` is null when nobody can be told. */
export type WaitingManagerWeek = {
  approverHrId: string | null;
  waitingSince: string;
};

/**
 * Whose turn a manager's week is and since when, read off the week's own row; null when it waits on
 * nobody — a draft, a returned or approved week, or one whose Thursday passed undecided. The second
 * approver waits from the first one's yes, never from the send.
 */
export function managerWeekWaiting(
  plan: {
    status: ManagerPlanStatus;
    weekStart: string;
    managerHrId: string;
    submittedAt: string | null;
    firstApproverHrId: string | null;
    firstDecidedAt: string | null;
    secondApproverHrId: string | null;
  },
  cairoToday: string,
): WaitingManagerWeek | null {
  const stage = managerPlanStage(plan.status);
  if (!stage || isManagerWeekEndedUndecided(plan.status, plan.weekStart, cairoToday)) return null;
  const waitingSince = stage === "second" ? (plan.firstDecidedAt ?? plan.submittedAt) : plan.submittedAt;
  if (!waitingSince) return null;
  const approver = personKey(stage === "second" ? plan.secondApproverHrId : plan.firstApproverHrId);
  // Nobody decides his own week, so nobody is chased for it (the Hub's queue says the same).
  return { approverHrId: approver === personKey(plan.managerHrId) ? null : approver, waitingSince };
}

/** A list request's step from its row: none (a grade change) and "manager" are the reviewer's; "sfe" is SFE's. */
export function listRequestStage(stage: unknown): ApprovalStage {
  return stage === "sfe" ? "sfe" : "manager";
}

/** An off-plan visit's or a week-edit request's step from its status; null for any other status. */
export function pendingStage(status: unknown): ApprovalStage | null {
  if (status === "manager_pending") return "manager";
  if (status === "sfe_pending") return "sfe";
  return null;
}

/** When it reached its step: the SFE step from the manager's yes, else the raise. */
export function waitingSinceOf(stage: ApprovalStage, raisedAt: string, managerDecidedAt: string | null | undefined): string {
  return stage === "sfe" && managerDecidedAt ? managerDecidedAt : raisedAt;
}

/** More than 24 hours at its step. An unreadable time is never overdue — nobody is nudged on a guess. */
export function isOverdue(waitingSince: string, now: Date): boolean {
  const at = Date.parse(waitingSince);
  return Number.isFinite(at) && now.getTime() - at > APPROVAL_NUDGE_AFTER_MS;
}

export type ApprovalCounts = Record<ApprovalKind, number>;

function emptyCounts(): ApprovalCounts {
  return { manager_week: 0, list_request: 0, unplanned_visit: 0, plan_edit: 0, weekly_plan: 0 };
}

/** "a", "a and b", "a, b and c". */
function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** "3 list requests, 1 off-plan visit and 1 request to edit a week" — the kinds with something waiting, in order. */
export function approvalCountsText(counts: ApprovalCounts): string {
  return joinWords(
    APPROVAL_KINDS.filter((kind) => counts[kind] > 0).map((kind) => {
      const [one, many] = KIND_WORDS[kind];
      return `${counts[kind]} ${counts[kind] === 1 ? one : many}`;
    }),
  );
}

export type ApprovalNudgeNotice = {
  hrId: string;
  counts: ApprovalCounts;
  title: string;
  message: string;
  /** Where its button goes: Team, or the Approvals Hub as soon as a manager's week is among them. */
  opens: "team" | "hub";
  idempotencyKey: string;
};

export const APPROVAL_NUDGE_TITLE = "Waiting on you for more than a day";

/** The title when an add of his stops a rep's visits. */
export const APPROVAL_STOPS_VISITS_TITLE = "Reps cannot log visits until you answer";

const customersText = (count: number) => `${count} ${count === 1 ? "customer" : "customers"}`;

/** The sentence that leads his message: what his unanswered adds cost the reps. */
export function stopsVisitsText(count: number): string {
  return `Reps cannot log another visit to ${customersText(count)} because you have not answered the ${count === 1 ? "request" : "requests"} to add ${count === 1 ? "it" : "them"}.`;
}

/** Where to go: a manager's week is decided in the Approvals Hub, everything else in Team. */
function whereToDecide(managerWeeks: number, total: number): string {
  if (managerWeeks === 0) return `Open Team in Phoenix CRM to decide ${total === 1 ? "it" : "them"}.`;
  if (managerWeeks === total) return `Open the Approvals Hub to decide ${total === 1 ? "it" : "them"}.`;
  return `Decide the ${KIND_WORDS.manager_week[managerWeeks === 1 ? 0 : 1]} in the Approvals Hub, and the rest in Team in Phoenix CRM.`;
}

/** The one message to one approver for one Cairo day, or null when nothing of his is overdue. */
export function approvalNudgeNotice(input: { hrId: string; counts: ApprovalCounts; cairoToday: string; stopsVisits?: number }): ApprovalNudgeNotice | null {
  const total = APPROVAL_KINDS.reduce((sum, kind) => sum + input.counts[kind], 0);
  if (total === 0) return null;
  const stopsVisits = input.stopsVisits ?? 0;
  return {
    hrId: input.hrId,
    counts: input.counts,
    title: stopsVisits > 0 ? APPROVAL_STOPS_VISITS_TITLE : APPROVAL_NUDGE_TITLE,
    message: `${stopsVisits > 0 ? `${stopsVisitsText(stopsVisits)} ` : ""}${approvalCountsText(input.counts)} ${total === 1 ? "has" : "have"} waited more than a day. ${whereToDecide(input.counts.manager_week, total)}`,
    opens: input.counts.manager_week > 0 ? "hub" : "team",
    idempotencyKey: `phoenix_crm:approval_nudge:${input.hrId}:${input.cairoToday}`,
  };
}

/** What the manager above is copied on: who under him has not answered, and how many customers it stops. */
export type StoppedVisitsCopy = { hrId: string; behind: Array<{ hrId: string; customers: number }> };

export type StoppedVisitsCopyNotice = { hrId: string; title: string; message: string; idempotencyKey: string };

export const STOPPED_VISITS_COPY_TITLE = "Reps cannot log visits: approvals not answered";

export function stoppedVisitsCopyNotice(copy: StoppedVisitsCopy, nameOf: (hrId: string) => string, cairoToday: string): StoppedVisitsCopyNotice {
  const total = copy.behind.reduce((sum, entry) => sum + entry.customers, 0);
  const people = joinWords(copy.behind.map((entry) => `${nameOf(entry.hrId)} (${entry.customers})`));
  return {
    hrId: copy.hrId,
    title: STOPPED_VISITS_COPY_TITLE,
    message: `Reps cannot log another visit to ${customersText(total)} because the ${total === 1 ? "request" : "requests"} to add ${total === 1 ? "it has" : "them have"} waited more than a day for ${people}.`,
    idempotencyKey: `phoenix_crm:approval_nudge_copy:${copy.hrId}:${cairoToday}`,
  };
}

export type ApprovalNudgePlan = {
  notices: ApprovalNudgeNotice[];
  /** One for each manager above an approver whose unanswered adds stop visits. */
  copies: StoppedVisitsCopy[];
  /** Items waiting more than a day at their step. */
  overdue: number;
  /** Overdue with nobody at the step to tell: a vacant chain, no SFE Manager, a territory not open or gone. */
  unaddressed: number;
};

/** Who decides this item's step right now — the decide rule's own people. Empty when nobody does. */
export function approversFor(item: Pick<WaitingApproval, "seatId" | "stage">, org: OrgIndex, sfeHrIds: readonly string[]): string[] {
  if (item.stage === "sfe") return [...sfeHrIds];
  const reviewer = territoryReviewer(org, item.seatId);
  return reviewer ? [reviewer.hrId] : [];
}

export function composeApprovalNudges(input: {
  org: OrgIndex;
  items: readonly WaitingApproval[];
  managerWeeks: readonly WaitingManagerWeek[];
  sfeHrIds: readonly string[];
  openLines: ReadonlySet<string>;
  now: Date;
  cairoToday: string;
}): ApprovalNudgePlan {
  const byPerson = new Map<string, { hrId: string; counts: ApprovalCounts; stopsVisits: number }>();
  const copied = new Map<string, Map<string, number>>();
  const count = (key: string, kind: ApprovalKind, stopsVisits = false) => {
    const entry = byPerson.get(key) ?? { hrId: key, counts: emptyCounts(), stopsVisits: 0 };
    entry.counts[kind] += 1;
    if (stopsVisits) entry.stopsVisits += 1;
    byPerson.set(key, entry);
  };
  let overdue = 0;
  let unaddressed = 0;
  for (const week of input.managerWeeks) {
    if (!isOverdue(week.waitingSince, input.now)) continue;
    overdue += 1;
    const approver = personKey(week.approverHrId);
    if (approver) count(approver, "manager_week");
    else unaddressed += 1;
  }
  for (const item of input.items) {
    if (!isOverdue(item.waitingSince, input.now)) continue;
    overdue += 1;
    const seat = input.org.seats.get(item.seatId);
    const open = Boolean(seat && seat.tier === TERRITORY_TIER && seat.lineCode && input.openLines.has(seat.lineCode));
    // One person, one message, and one count per item however often his id is listed: keyed by the
    // person, in the stored form every notice is addressed by.
    const approvers: string[] = open ? approversFor(item, input.org, input.sfeHrIds) : [];
    const people = new Set(approvers.map((hrId) => personKey(hrId)).filter((key): key is string => key !== null));
    if (people.size === 0) {
      unaddressed += 1;
      continue;
    }
    for (const key of people) count(key, item.kind, item.stopsVisits === true);
    if (!item.stopsVisits || item.stage !== "manager") continue;
    // The next manager up from the one who holds the step: the chain skips empty seats and never reaches the CEO.
    const [holder, above] = managerChain(input.org, item.seatId).map((member) => personKey(member.hrId));
    if (!holder || !above) continue;
    const behind = copied.get(above) ?? new Map<string, number>();
    behind.set(holder, (behind.get(holder) ?? 0) + 1);
    copied.set(above, behind);
  }
  const notices = [...byPerson.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, entry]) => approvalNudgeNotice({ hrId: entry.hrId, counts: entry.counts, stopsVisits: entry.stopsVisits, cairoToday: input.cairoToday }))
    .filter((notice): notice is ApprovalNudgeNotice => notice !== null);
  const copies = [...copied.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([hrId, behind]) => ({
      hrId,
      behind: [...behind.entries()]
        .map(([holder, customers]) => ({ hrId: holder, customers }))
        .sort((left, right) => right.customers - left.customers || left.hrId.localeCompare(right.hrId)),
    }));
  return { notices, copies, overdue, unaddressed };
}
