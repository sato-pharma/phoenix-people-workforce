/**
 * Phoenix CRM — the district manager's weekly plan, as the Approvals Hub reads it.
 *
 * His RSM or NSM decides the week in the Hub (owner, 2026-10-16), so the Hub's plan buckets, its badge,
 * the bell's `plan` domain and Needs You all read this file beside the legacy `employee_plan_headers`.
 * Four things wait on a person here: a sent week (first or second stage), his ask to edit a sent week,
 * his ask to take a customer off his own list, and his ask for another day of single visits (owner,
 * 2026-10-20) — live only until its day passes. A sent week is live only until its Thursday passes
 * (owner, 2026-11-08): after that the database refuses every step on it.
 *
 * 🔴 NO NOTICE SENDER IS IMPORTED HERE, AND NONE MAY BE. `notifications/in-app.ts` imports the Hub's
 * reader to decide whether a notice is still actionable, so a sender reached from here closes the
 * import cycle. Only db helpers, `scope.ts`, the pure rules and `manager-plan-rows.ts`.
 *
 * 🔴 ONE WORLD PER READ. A `TEST-` login reads the test world and everyone else the real one, so a
 * persona's practice week never lands in a real approver's count.
 *
 * The Administrator may act in place of the holder at any stage, but a week is never HIS task: it is not
 * counted in his awaiting bucket, and he reaches it through the company feeds.
 */

import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import {
  isManagerAskLive,
  isManagerWeekEndedUndecided,
  isSingleVisitDayAskLive,
  isManagerPlanStatus,
  managerAskStage,
  managerPlanStage,
  type ManagerPlanStatus,
} from "@/lib/phoenix-crm/manager-plan-rules";
import { personKey } from "@/lib/phoenix-crm/scope";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import {
  EDIT_ASK_COLUMNS,
  MANAGER_PLAN_COLUMNS,
  editAskRowOf,
  managerPlanRowOf,
  type ManagerEditAskRow,
  type ManagerPlanRow,
} from "@/lib/phoenix-crm/server/manager-plan-rows";
import {
  loadOpenSingleVisitDayAsks,
  loadSingleVisitDayAsksDecidedBy,
  loadSingleVisitDayAsksOf,
} from "@/lib/phoenix-crm/server/manager-single-visit-day-rows";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

type ManagerQueueStage = "first" | "second" | "edit" | "removal" | "single_visit_day";

export type ManagerQueueItem = {
  /** The plan id, the ask id or the own-list customer id: the Hub's detail page resolves every one. */
  id: string;
  stage: ManagerQueueStage;
  managerHrId: string;
  weekStart: string | null;
  /** The own-list customer's name, for a removal. */
  customerName: string | null;
  /** The date an ask for another day of single visits names. */
  visitDate?: string | null;
  /** When it started waiting: the send, or the ask. */
  waitingSince: string;
};

export type ManagerQueueBuckets = { awaiting: ManagerQueueItem[]; upcoming: ManagerQueueItem[] };

function sameKey(left: string | null | undefined, right: string | null | undefined): boolean {
  const key = personKey(left);
  return key !== null && key === personKey(right);
}

const byId = { cursorColumn: "id", cursorOf: (row: Row) => String(row.id) };

async function loadOpenPlans(isTest: boolean): Promise<ManagerPlanRow[]> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_manager_plans")
        .select(MANAGER_PLAN_COLUMNS)
        .in("status", ["submitted", "first_approved"])
        .eq("is_test", isTest),
    byId,
  );
  return rows.map(managerPlanRowOf).filter((row): row is ManagerPlanRow => row !== null);
}

/** The status of each of these weeks, in one world. A week that is not found is absent from the map. */
async function loadPlanStatuses(planIds: ReadonlyArray<string>, isTest: boolean): Promise<Map<string, ManagerPlanStatus>> {
  const out = new Map<string, ManagerPlanStatus>();
  for (const part of chunk(dedupeIds(planIds), 100)) {
    const rows = await fetchAllRowsKeyset<Row>(
      () => getSupabaseAdmin().from("phoenix_crm_manager_plans").select("id, status").in("id", part).eq("is_test", isTest),
      byId,
    );
    for (const row of rows) {
      const id = textOrNull(row.id);
      if (id && isManagerPlanStatus(row.status)) out.set(id, row.status);
    }
  }
  return out;
}

/**
 * The asks to edit that wait on somebody. 🔴 An ask counts only while its week is still a sent one: the
 * database closes an ask in the same transaction that returns or re-sends the week (20261018234000), and this
 * read drops one that is still open on any other week — a returned week, a draft — so it never reaches an
 * approver's queue, his badge or the bell, and no Reopen is offered that could only fail.
 */
async function loadOpenEditAsks(isTest: boolean): Promise<ManagerEditAskRow[]> {
  const rows = await fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_manager_plan_edit_requests")
        .select(EDIT_ASK_COLUMNS)
        .in("status", ["pending", "first_approved"])
        .eq("is_test", isTest),
    byId,
  );
  const asks = rows.map(editAskRowOf).filter((row): row is ManagerEditAskRow => row !== null);
  if (asks.length === 0) return asks;
  const weeks = await loadPlanStatuses(asks.map((ask) => ask.planId), isTest);
  return asks.filter((ask) => isManagerAskLive(ask.status, weeks.get(ask.planId)));
}

async function loadOpenRemovals(isTest: boolean): Promise<Row[]> {
  return fetchAllRowsKeyset<Row>(
    () =>
      getSupabaseAdmin()
        .from("phoenix_crm_manager_customers")
        .select("id, manager_hr_id, name, status, removal_approver_hr_id, removal_second_approver_hr_id, removal_requested_at, created_at")
        .in("status", ["removal_pending", "removal_first_approved"])
        .eq("is_test", isTest),
    byId,
  );
}

/**
 * Where one open item stands for this person: his turn now ("awaiting"), coming to him once the first
 * step is taken ("upcoming"), or neither. The same three answers for a week, an ask to edit it and an
 * own-list removal — after a regional manager agrees, the national sales manager stored on it decides
 * (owner, 2026-10-17: "Week + edit asks + removals").
 */
export function managerQueuePlace(me: string, stage: "first" | "second" | null, firstHrId: string | null, secondHrId: string | null): "awaiting" | "upcoming" | null {
  if (stage === "first" && sameKey(firstHrId, me)) return "awaiting";
  if (stage === "second" && sameKey(secondHrId, me)) return "awaiting";
  if (stage === "first" && sameKey(secondHrId, me)) return "upcoming";
  return null;
}

/**
 * What waits on this person now, and what is coming to him: anything still with the first approver whose
 * second approver he is. Throws on a failed read — the Hub decides what an unread queue costs.
 */
export async function loadManagerPlanQueue(hrId: string | null | undefined, isTest: boolean): Promise<ManagerQueueBuckets> {
  const me = personKey(hrId);
  if (!me) return { awaiting: [], upcoming: [] };
  const [plans, asks, removals, dayAsks] = await Promise.all([
    loadOpenPlans(isTest),
    loadOpenEditAsks(isTest),
    loadOpenRemovals(isTest),
    loadOpenSingleVisitDayAsks(isTest),
  ]);
  const cairoToday = currentCairoDateOnlyIso();

  const awaiting: ManagerQueueItem[] = [];
  const upcoming: ManagerQueueItem[] = [];
  const file = (place: "awaiting" | "upcoming" | null, item: ManagerQueueItem) => {
    if (place === "awaiting") awaiting.push(item);
    else if (place === "upcoming") upcoming.push(item);
  };
  for (const plan of plans) {
    // 🔴 A week whose Thursday passed undecided decides nothing — the database refuses every step on it — so
    // it waits on nobody: no bucket, no badge, no Needs You, no bell (owner, 2026-11-08).
    if (sameKey(plan.managerHrId, me) || isManagerWeekEndedUndecided(plan.status, plan.weekStart, cairoToday)) continue;
    const stage = managerPlanStage(plan.status);
    const place = managerQueuePlace(me, stage, plan.firstApproverHrId, plan.secondApproverHrId);
    file(place, {
      id: plan.planId,
      // A week's own stage names the Hub's step; one still with the first approver is "first" for him too.
      stage: place === "awaiting" && stage === "second" ? "second" : "first",
      managerHrId: plan.managerHrId,
      weekStart: plan.weekStart,
      customerName: null,
      waitingSince: plan.submittedAt ?? "",
    });
  }
  for (const ask of asks) {
    if (sameKey(ask.managerHrId, me)) continue;
    const stage = managerAskStage(ask.status);
    file(managerQueuePlace(me, stage, ask.approverHrId, ask.secondApproverHrId), {
      id: ask.requestId,
      stage: "edit",
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      waitingSince: ask.createdAt ?? "",
    });
  }
  for (const row of removals) {
    const id = textOrNull(row.id);
    const managerHrId = personKey(textOrNull(row.manager_hr_id));
    if (!id || !managerHrId || managerHrId === me) continue;
    const stage = managerAskStage(row.status);
    file(managerQueuePlace(me, stage, textOrNull(row.removal_approver_hr_id), textOrNull(row.removal_second_approver_hr_id)), {
      id,
      stage: "removal",
      managerHrId,
      weekStart: null,
      customerName: textOrNull(row.name),
      waitingSince: textOrNull(row.removal_requested_at) ?? textOrNull(row.created_at) ?? "",
    });
  }
  for (const ask of dayAsks) {
    // 🔴 An ask whose day has passed decides nothing: the daily pass closes it, and until then no queue holds it.
    if (sameKey(ask.managerHrId, me) || !isSingleVisitDayAskLive(ask.status, ask.visitDate, cairoToday)) continue;
    file(managerQueuePlace(me, managerAskStage(ask.status), ask.approverHrId, ask.secondApproverHrId), {
      id: ask.requestId,
      stage: "single_visit_day",
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      visitDate: ask.visitDate,
      waitingSince: ask.createdAt ?? "",
    });
  }
  return { awaiting, upcoming };
}

/**
 * Every REAL manager's week still open, for the 09:57 nudge (`server/approval-nudge.ts`): the queue's own
 * read, so a week it chases is a week its approver's queue lists. The rules judge whose turn it is.
 */
export async function loadOpenManagerWeeks(): Promise<ManagerPlanRow[]> {
  return loadOpenPlans(false);
}

// ── Every open item in one world, for the Super Admin's "Test accounts" tab ──────────────────────

/** One open item, whoever holds its step: what the decide route needs to take that step and nothing more. */
export type OpenManagerPlanItem = {
  kind: "plan" | "edit" | "removal" | "single_visit_day";
  /** The plan id, the ask id or the own-list customer id. */
  id: string;
  /** The step it is AT: the first approver's, or the second's. */
  stage: "first" | "second";
  managerHrId: string;
  weekStart: string | null;
  customerName: string | null;
  visitDate: string | null;
  /** The reason the manager wrote on an ask, when there is one. */
  reason: string | null;
  /** The row's version (a week, an ask to edit, a day ask); null for a removal, which is pinned by `requestedAt`. */
  version: number | null;
  /** When it started waiting: the send, or the ask. A removal's decision names it back. */
  requestedAt: string;
  /** Who holds the step it is AT, as stored on the row at the send or the ask; null when nobody does. */
  holderHrId: string | null;
};

/**
 * Every open week, ask to edit, own-list removal and ask for a day of single visits in ONE world, whoever
 * holds its step (owner, 2026-10-22: the Super Admin decides every test step from his own tab). The same
 * four reads the queue above uses, so an item this lists is one a holder's queue would list, and a removed
 * or expired one is left out the same way.
 */
export async function loadOpenManagerPlanItems(isTest: boolean): Promise<OpenManagerPlanItem[]> {
  const [plans, asks, removals, dayAsks] = await Promise.all([
    loadOpenPlans(isTest),
    loadOpenEditAsks(isTest),
    loadOpenRemovals(isTest),
    loadOpenSingleVisitDayAsks(isTest),
  ]);
  const cairoToday = currentCairoDateOnlyIso();
  const out: OpenManagerPlanItem[] = [];
  for (const plan of plans) {
    // A week that ended undecided decides nothing, exactly as in the queue above.
    if (isManagerWeekEndedUndecided(plan.status, plan.weekStart, cairoToday)) continue;
    const stage = managerPlanStage(plan.status);
    if (!stage) continue;
    out.push({
      kind: "plan",
      id: plan.planId,
      stage,
      managerHrId: plan.managerHrId,
      weekStart: plan.weekStart,
      customerName: null,
      visitDate: null,
      reason: null,
      version: plan.version,
      requestedAt: plan.submittedAt ?? "",
      holderHrId: stage === "first" ? plan.firstApproverHrId : plan.secondApproverHrId,
    });
  }
  for (const ask of asks) {
    const stage = managerAskStage(ask.status);
    if (!stage) continue;
    out.push({
      kind: "edit",
      id: ask.requestId,
      stage,
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      visitDate: null,
      reason: ask.reason,
      version: ask.version,
      requestedAt: ask.createdAt ?? "",
      holderHrId: stage === "first" ? ask.approverHrId : ask.secondApproverHrId,
    });
  }
  for (const row of removals) {
    const id = textOrNull(row.id);
    const managerHrId = personKey(textOrNull(row.manager_hr_id));
    const stage = managerAskStage(row.status);
    const requestedAt = textOrNull(row.removal_requested_at);
    if (!id || !managerHrId || !stage || !requestedAt) continue;
    out.push({
      kind: "removal",
      id,
      stage,
      managerHrId,
      weekStart: null,
      customerName: textOrNull(row.name),
      visitDate: null,
      reason: null,
      version: null,
      requestedAt,
      holderHrId: personKey(textOrNull(stage === "first" ? row.removal_approver_hr_id : row.removal_second_approver_hr_id)),
    });
  }
  for (const ask of dayAsks) {
    // An ask whose day has passed decides nothing, exactly as in the queue above.
    if (!isSingleVisitDayAskLive(ask.status, ask.visitDate, cairoToday)) continue;
    const stage = managerAskStage(ask.status);
    if (!stage) continue;
    out.push({
      kind: "single_visit_day",
      id: ask.requestId,
      stage,
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      visitDate: ask.visitDate,
      reason: ask.reason,
      version: ask.version,
      requestedAt: ask.createdAt ?? "",
      holderHrId: stage === "first" ? ask.approverHrId : ask.secondApproverHrId,
    });
  }
  return out;
}

// ── The district manager's own requests, and the decisions a person made ──────────────────────────

export type ManagerRequestRecord = {
  id: string;
  kind: "plan" | "edit" | "removal" | "single_visit_day";
  managerHrId: string;
  weekStart: string | null;
  customerName: string | null;
  /** The date an ask for another day of single visits names. */
  visitDate?: string | null;
  /**
   * The plan's status; for an ask or a removal: pending / first_approved (the regional manager agreed,
   * the NSM above him decides next) / reopened / refused / expired / removed.
   */
  status: string;
  submittedAt: string;
  decisionNote: string | null;
  /** Who it waits on now, when it waits on anyone. */
  waitingOnHrId: string | null;
};

/** Every week he sent, every ask to edit, every ask to take a customer off his list and every ask for a day of single visits — newest first. */
export async function loadManagerOwnRequests(hrId: string | null | undefined, isTest: boolean): Promise<ManagerRequestRecord[]> {
  const me = personKey(hrId);
  if (!me) return [];
  const [planRows, askRows, removalRows, dayAsks] = await Promise.all([
    fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_manager_plans")
          .select(MANAGER_PLAN_COLUMNS)
          .eq("manager_hr_id", me)
          .eq("is_test", isTest)
          .neq("status", "draft"),
      byId,
    ),
    fetchAllRowsKeyset<Row>(
      () => getSupabaseAdmin().from("phoenix_crm_manager_plan_edit_requests").select(EDIT_ASK_COLUMNS).eq("manager_hr_id", me).eq("is_test", isTest),
      byId,
    ),
    fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_manager_customers")
          .select("id, name, status, removal_requested_at, removal_approver_hr_id, removal_second_approver_hr_id, removal_decided_at, removal_decision_note")
          .eq("manager_hr_id", me)
          .eq("is_test", isTest)
          .not("removal_requested_at", "is", null),
      byId,
    ),
    loadSingleVisitDayAsksOf(me, isTest),
  ]);
  const out: ManagerRequestRecord[] = [];
  const askRowList = askRows.map(editAskRowOf).filter((row): row is ManagerEditAskRow => row !== null);
  const weekStatuses = await loadPlanStatuses(askRowList.map((ask) => ask.planId), isTest);
  for (const plan of planRows.map(managerPlanRowOf)) {
    if (!plan) continue;
    out.push({
      id: plan.planId,
      kind: "plan",
      managerHrId: plan.managerHrId,
      weekStart: plan.weekStart,
      customerName: null,
      status: plan.status,
      submittedAt: plan.submittedAt ?? "",
      decisionNote: plan.decisionNote ?? plan.firstDecisionNote,
      waitingOnHrId: plan.status === "submitted" ? plan.firstApproverHrId : plan.status === "first_approved" ? plan.secondApproverHrId : null,
    });
  }
  for (const ask of askRowList) {
    // An ask still open on a week that is no longer a sent one waits on nobody: it is as good as closed.
    const open = managerAskStage(ask.status) !== null;
    const live = isManagerAskLive(ask.status, weekStatuses.get(ask.planId));
    out.push({
      id: ask.requestId,
      kind: "edit",
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      status: open && !live ? "expired" : ask.status,
      submittedAt: ask.createdAt ?? "",
      decisionNote: ask.decisionNote,
      waitingOnHrId: !live ? null : ask.status === "pending" ? ask.approverHrId : ask.status === "first_approved" ? ask.secondApproverHrId : null,
    });
  }
  for (const row of removalRows) {
    const id = textOrNull(row.id);
    if (!id) continue;
    const status = textOrNull(row.status);
    // A refused removal puts the customer back to active; its decision stamp tells it from one never decided.
    const refused = status === "active" && textOrNull(row.removal_decided_at) !== null;
    out.push({
      id,
      kind: "removal",
      managerHrId: me,
      weekStart: null,
      customerName: textOrNull(row.name),
      status: status === "removed" ? "removed" : refused ? "refused" : status === "removal_first_approved" ? "first_approved" : "pending",
      submittedAt: textOrNull(row.removal_requested_at) ?? "",
      decisionNote: textOrNull(row.removal_decision_note),
      waitingOnHrId:
        status === "removal_pending"
          ? personKey(textOrNull(row.removal_approver_hr_id))
          : status === "removal_first_approved"
            ? personKey(textOrNull(row.removal_second_approver_hr_id))
            : null,
    });
  }
  const cairoToday = currentCairoDateOnlyIso();
  for (const ask of dayAsks) {
    const open = ask.status === "pending" || ask.status === "first_approved";
    const live = isSingleVisitDayAskLive(ask.status, ask.visitDate, cairoToday);
    out.push({
      id: ask.requestId,
      kind: "single_visit_day",
      managerHrId: ask.managerHrId,
      weekStart: ask.weekStart,
      customerName: null,
      visitDate: ask.visitDate,
      status: open && !live ? "expired" : ask.status,
      submittedAt: ask.createdAt ?? "",
      decisionNote: ask.decisionNote ?? ask.firstDecisionNote,
      waitingOnHrId: !live ? null : ask.status === "pending" ? ask.approverHrId : ask.status === "first_approved" ? ask.secondApproverHrId : null,
    });
  }
  return out.sort((left, right) => right.submittedAt.localeCompare(left.submittedAt));
}

export type ManagerDecisionRecord = {
  /** The plan id, ask id or own-list customer id the decision was made on. */
  id: string;
  kind: "plan" | "edit" | "removal" | "single_visit_day";
  managerHrId: string;
  weekStart: string | null;
  customerName: string | null;
  /** The date an ask for another day of single visits names. */
  visitDate?: string | null;
  decision: "approved" | "returned" | "rejected";
  decidedAt: string;
};

/** Every decision this person made on a district manager's week, ask to edit, own-list removal or ask for a day of single visits. */
export async function loadManagerDecisionsBy(hrId: string | null | undefined, isTest: boolean): Promise<ManagerDecisionRecord[]> {
  const me = personKey(hrId);
  if (!me) return [];
  const [eventRows, removalRows, dayAsks] = await Promise.all([
    fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_manager_plan_events")
          .select("id, plan_id, event_type, details, created_at")
          .eq("actor_hr_id", me)
          .in("event_type", ["first_approved", "approved", "returned", "edit_first_approved", "reopened", "edit_refused"]),
      { cursorColumn: "id", cursorOf: (row: Row) => Number(row.id) },
    ),
    // A removal he decided: the last step, or the first step a regional manager agrees to.
    fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_manager_customers")
          .select("id, manager_hr_id, name, status, removal_decided_at, removal_decided_by_hr_id, removal_first_decided_at, removal_first_decided_by_hr_id")
          .or(`removal_decided_by_hr_id.eq."${me}",removal_first_decided_by_hr_id.eq."${me}"`)
          .eq("is_test", isTest),
      byId,
    ),
    loadSingleVisitDayAsksDecidedBy(me, isTest),
  ]);

  // The events carry no world of their own: the plan they sit on does.
  const plans = new Map<string, ManagerPlanRow>();
  for (const part of chunk(dedupeIds(eventRows.map((row) => textOrNull(row.plan_id))), 100)) {
    const rows = await fetchAllRowsKeyset<Row>(
      () => getSupabaseAdmin().from("phoenix_crm_manager_plans").select(MANAGER_PLAN_COLUMNS).in("id", part).eq("is_test", isTest),
      byId,
    );
    for (const plan of rows.map(managerPlanRowOf)) if (plan) plans.set(plan.planId, plan);
  }

  const out: ManagerDecisionRecord[] = [];
  for (const row of eventRows) {
    const plan = plans.get(String(row.plan_id ?? ""));
    if (!plan) continue;
    const type = String(row.event_type ?? "");
    const details = (row.details && typeof row.details === "object" ? row.details : {}) as Row;
    const askId = textOrNull(details.request_id);
    const isAsk = type === "reopened" || type === "edit_refused" || type === "edit_first_approved";
    out.push({
      id: isAsk && askId ? askId : plan.planId,
      kind: isAsk ? "edit" : "plan",
      managerHrId: plan.managerHrId,
      weekStart: plan.weekStart,
      customerName: null,
      decision: type === "returned" ? "returned" : type === "edit_refused" ? "rejected" : "approved",
      decidedAt: textOrNull(row.created_at) ?? "",
    });
  }
  for (const row of removalRows) {
    const id = textOrNull(row.id);
    const managerHrId = personKey(textOrNull(row.manager_hr_id));
    if (!id || !managerHrId) continue;
    const base = { id, kind: "removal" as const, managerHrId, weekStart: null, customerName: textOrNull(row.name) };
    if (sameKey(textOrNull(row.removal_decided_by_hr_id), me)) {
      out.push({ ...base, decision: row.status === "removed" ? "approved" : "rejected", decidedAt: textOrNull(row.removal_decided_at) ?? "" });
    } else if (sameKey(textOrNull(row.removal_first_decided_by_hr_id), me)) {
      // A first step is only ever an approval: a refusal there closes the ask as its last step.
      out.push({ ...base, decision: "approved", decidedAt: textOrNull(row.removal_first_decided_at) ?? "" });
    }
  }
  for (const ask of dayAsks) {
    const base = { id: ask.requestId, kind: "single_visit_day" as const, managerHrId: ask.managerHrId, weekStart: ask.weekStart, customerName: null, visitDate: ask.visitDate };
    if (sameKey(ask.decidedByHrId, me)) {
      out.push({ ...base, decision: ask.status === "approved" ? "approved" : "rejected", decidedAt: ask.decidedAt ?? "" });
    } else if (sameKey(ask.firstDecidedByHrId, me)) {
      // A first step is only ever an approval: a refusal there closes the ask as its last step.
      out.push({ ...base, decision: "approved", decidedAt: ask.firstDecidedAt ?? "" });
    }
  }
  return out.sort((left, right) => right.decidedAt.localeCompare(left.decidedAt));
}

// ── The oversight feeds ───────────────────────────────────────────────────────────────────────────

/**
 * Every sent week (pending and decided), newest first: the CEO's and the Administrator's District Manager
 * feed, or — given `secondApproverHrId` — the second approver's feed: every week stored with him as its
 * second approver at the send (owner, 2026-10-17 — the NSM above any regional manager, read from the
 * organogram, never a named pair). The caller proves the reader may see it.
 */
export async function loadManagerPlanFeed(input: { isTest: boolean; secondApproverHrId?: string | null }): Promise<ManagerPlanRow[]> {
  const second = input.secondApproverHrId === undefined ? undefined : personKey(input.secondApproverHrId);
  if (second === null) return [];
  const rows = await fetchAllRowsKeyset<Row>(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let query: any = getSupabaseAdmin().from("phoenix_crm_manager_plans").select(MANAGER_PLAN_COLUMNS).eq("is_test", input.isTest).neq("status", "draft");
    if (second) query = query.eq("second_approver_hr_id", second);
    return query;
  }, byId);
  return rows
    .map(managerPlanRowOf)
    .filter((row): row is ManagerPlanRow => row !== null)
    .sort((left, right) => String(right.submittedAt ?? "").localeCompare(String(left.submittedAt ?? "")));
}
