/**
 * Phoenix CRM — the daily nudge to a slow approver, sent.
 *
 * The I/O half of `src/lib/phoenix-crm/approval-nudge-rules.ts`, which holds the owner's words, who is
 * told and when an item counts as waiting too long. This reads what is waiting right now — REAL entries
 * only — and delivers one message per approver.
 *
 * 🔴 NEVER FIRED FROM A LAPTOP. It is a production cron (09:57 Cairo). A hand-run spends the day's keys,
 * so the real tick that morning stays silent for everyone it reached.
 *
 * Reads, each narrowed in the database to what can possibly be overdue (raised more than a day ago —
 * an item cannot have waited at its step longer than it has existed), and then judged exactly by the
 * rules:
 *
 *   - `phoenix_crm_list_requests`, `pending`, step from `stage`; an add whose customer takes no further visit
 *     until it is approved is marked by the visit save's own rule (`customersClosedToVisits`);
 *   - `phoenix_crm_unplanned_visits`, `manager_pending` / `sfe_pending`;
 *   - `phoenix_crm_plan_edit_requests`, `manager_pending` / `sfe_pending`, on a week that still has a
 *     day ahead — the same window the Team tab lists them in (`loadPlanEditRows`); a request whose week
 *     is over has nothing left to change and is not anyone's to be chased for;
 *   - a manager's own sent week (owner, 2026-12-23), through the Approvals Hub queue's own read.
 */

import { addDaysIso } from "@/lib/crm/dates";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import {
  APPROVAL_NUDGE_AFTER_MS,
  composeApprovalNudges,
  listRequestStage,
  managerWeekWaiting,
  pendingStage,
  stoppedVisitsCopyNotice,
  waitingSinceOf,
  type ApprovalNudgeNotice,
  type StoppedVisitsCopyNotice,
  type WaitingApproval,
  type WaitingManagerWeek,
} from "@/lib/phoenix-crm/approval-nudge-rules";
import { plannableWeeks } from "@/lib/phoenix-crm/calendar";
import { isWithRep } from "@/lib/phoenix-crm/list-request-rules";
import { seatIdIsInLiveTeam } from "@/lib/phoenix-crm/live-team-rules";
import { isSeatlessPlannerKind } from "@/lib/phoenix-crm/manager-plan-rules";
import { personKey, type OrgIndex } from "@/lib/phoenix-crm/scope";
import { chunk, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { departedBy } from "@/lib/phoenix-crm/server/departures";
import { loadLiveTeamSeatIds } from "@/lib/phoenix-crm/server/live-teams";
import { loadOpenManagerWeeks } from "@/lib/phoenix-crm/server/manager-plan-queue";
import type { ManagerPlanRow } from "@/lib/phoenix-crm/server/manager-plan-rows";
import {
  managerWeekIsForALiveTeam,
  PHOENIX_CRM_NOTIFICATION_CATEGORY,
  PHOENIX_CRM_NOTIFICATION_MODULE,
  PHOENIX_CRM_PORTAL_PATH,
  sfeManagerHrIds,
} from "@/lib/phoenix-crm/server/notifications";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadPhoenixCrmConfig, openLineCodes } from "@/lib/phoenix-crm/server/settings";
import { customersClosedToVisits } from "@/lib/phoenix-crm/server/visits";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The Approvals Hub's plan page, where a manager's week is decided. */
const MANAGER_WEEKS_PATH = "/employee-portals/approvals/plan";

/** How many approvers are being sent their nudge at once. */
const DELIVERIES_AT_ONCE = 4;

export type ApprovalNudgeRun = {
  /** Waiting more than a day at their step, real entries in open lines or not. */
  overdue: number;
  /** Overdue with nobody at the step to tell. */
  unaddressed: number;
  approvers: number;
  /** Managers above an approver, copied because his unanswered adds stop visits. */
  copied: number;
  delivered: number;
  failed: number;
};

/** Of the add requests, the customers the rep's next visit is refused at until somebody answers. */
async function customersStoppedByAdds(listRequests: readonly Row[]): Promise<Set<string>> {
  const ids = [
    ...new Set(
      listRequests
        .filter((row) => row.kind === "add" && !isWithRep(row.stage))
        .map((row) => textOrNull(row.customer_id))
        .filter((id): id is string => id !== null),
    ),
  ];
  const bySeat = new Map<string, Row[]>();
  for (const part of chunk(ids, 100)) {
    const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("id, seat_id, list_type, validated_at").in("id", part);
    throwIfError(error);
    for (const row of (data ?? []) as Row[]) {
      const seatId = textOrNull(row.seat_id);
      if (seatId) bySeat.set(seatId, [...(bySeat.get(seatId) ?? []), row]);
    }
  }
  const stopped = await mapWithConcurrency([...bySeat.entries()], DELIVERIES_AT_ONCE, ([seatId, customers]) => customersClosedToVisits(seatId, false, customers));
  return new Set(stopped.flatMap((found) => [...found]));
}

/** What is waiting at a manager or SFE step and was raised before `raisedBefore`, real entries only. */
async function loadWaitingApprovals(raisedBefore: string, cairoToday: string): Promise<WaitingApproval[]> {
  const supabase = getSupabaseAdmin();
  const [listRequests, unplannedVisits, planEdits, sentPlans] = await Promise.all([
    fetchAllRowsKeyset<Row>(
      () =>
        supabase
          .from("phoenix_crm_list_requests")
          .select("id, seat_id, stage, requested_at, manager_decided_at, kind, customer_id")
          .eq("is_test", false)
          .eq("status", "pending")
          .lt("requested_at", raisedBefore),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
    fetchAllRowsKeyset<Row>(
      () =>
        supabase
          .from("phoenix_crm_unplanned_visits")
          .select("visit_id, seat_id, status, created_at, manager_decided_at")
          .eq("is_test", false)
          .in("status", ["manager_pending", "sfe_pending"])
          .lt("created_at", raisedBefore),
      { cursorColumn: "visit_id", cursorOf: (row) => String(row.visit_id) },
    ),
    fetchAllRowsKeyset<Row>(
      () =>
        supabase
          .from("phoenix_crm_plan_edit_requests")
          .select("id, seat_id, status, created_at, manager_decided_at, week_start")
          .eq("is_test", false)
          .in("status", ["manager_pending", "sfe_pending"])
          .lt("created_at", raisedBefore)
          // The earliest Saturday whose week still has a day from today on — the Team tab's own window.
          .gte("week_start", addDaysIso(cairoToday, -5)),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
    fetchAllRowsKeyset<Row>(
      () =>
        supabase
          .from("phoenix_crm_plans")
          .select("id, seat_id, submitted_at")
          .eq("is_test", false)
          .eq("status", "submitted")
          .lt("submitted_at", raisedBefore)
          // The Team tab's own window: a week that is over waits for nobody.
          .gte("week_start", plannableWeeks(cairoToday)[0]),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    ),
  ]);

  const stopped = await customersStoppedByAdds(listRequests);
  const items: WaitingApproval[] = [];
  for (const row of listRequests) {
    const seatId = textOrNull(row.seat_id);
    const raisedAt = textOrNull(row.requested_at);
    if (!seatId || !raisedAt) continue;
    // Returned to the rep for a comment: it waits for HIM, not for a manager, so nobody is nudged for it.
    if (isWithRep(row.stage)) continue;
    const stage = listRequestStage(row.stage);
    items.push({
      kind: "list_request",
      seatId,
      stage,
      waitingSince: waitingSinceOf(stage, raisedAt, textOrNull(row.manager_decided_at)),
      stopsVisits: row.kind === "add" && stopped.has(textOrNull(row.customer_id) ?? ""),
    });
  }
  // A sent week waits at ONE step and only ever the reviewer's — `approversFor` resolves it through
  // `territoryReviewer`, the same person `canReviewTerritory` lets approve it.
  for (const row of sentPlans) {
    const seatId = textOrNull(row.seat_id);
    const sentAt = textOrNull(row.submitted_at);
    if (!seatId || !sentAt) continue;
    items.push({ kind: "weekly_plan", seatId, stage: "manager", waitingSince: waitingSinceOf("manager", sentAt, null) });
  }
  for (const [kind, rows] of [
    ["unplanned_visit", unplannedVisits],
    ["plan_edit", planEdits],
  ] as const) {
    for (const row of rows) {
      const seatId = textOrNull(row.seat_id);
      const raisedAt = textOrNull(row.created_at);
      const stage = pendingStage(row.status);
      if (!seatId || !raisedAt || !stage) continue;
      items.push({ kind, seatId, stage, waitingSince: waitingSinceOf(stage, raisedAt, textOrNull(row.manager_decided_at)) });
    }
  }
  return items;
}

/**
 * The managers' weeks waiting on somebody, held to the gates their first notice passed: a live team, a
 * seat still in the organogram, and an approver who has not left (one who has is told nothing, and the
 * week counts as unaddressed). An unreadable leaver record fails open, as it does for that notice.
 */
export async function managerWeeksToChase(
  plans: readonly ManagerPlanRow[],
  org: OrgIndex,
  live: ReadonlySet<string> | null,
  cairoToday: string,
  leftBy: typeof departedBy = departedBy,
): Promise<WaitingManagerWeek[]> {
  const weeks: WaitingManagerWeek[] = [];
  for (const plan of plans) {
    const waiting = managerWeekWaiting(plan, cairoToday);
    if (!waiting) continue;
    const seatless = isSeatlessPlannerKind(plan.plannerKind);
    const seat = seatless || !plan.managerSeatId ? null : (org.seats.get(plan.managerSeatId) ?? null);
    if (!seat && !seatless) continue;
    if (live && !(await managerWeekIsForALiveTeam(seat, live))) continue;
    weeks.push(waiting);
  }
  if (weeks.length === 0) return weeks;
  try {
    const left = await leftBy(weeks.map((week) => week.approverHrId), cairoToday);
    return weeks.map((week) => (left.has(personKey(week.approverHrId) ?? "") ? { ...week, approverHrId: null } : week));
  } catch (error) {
    logError("Phoenix CRM could not read who has left", { error, labels: { event: "phoenix_crm_leavers_unread" } });
    return weeks;
  }
}

async function deliver(notice: ApprovalNudgeNotice): Promise<void> {
  // The page where these are decided: the Team module's own, or the Approvals Hub for a manager's week.
  const toHub = notice.opens === "hub";
  const actionUrl = toHub ? MANAGER_WEEKS_PATH : `${PHOENIX_CRM_PORTAL_PATH}/team`;
  await createSystemNotificationForRecipients(
    {
      actionUrl,
      category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
      // The guard's allowlist answers for every channel (email included since 2026-10-08), never this file.
      channels: phoenixCrmChannels("approval_nudge"),
      eventType: "approval_nudge",
      message: notice.message,
      metadata: { idempotencyKey: notice.idempotencyKey },
      module: PHOENIX_CRM_NOTIFICATION_MODULE,
      priority: "normal",
      subjectHrId: notice.hrId,
      telegram: { ctaLabel: toHub ? "Open Approvals Hub" : "Open Team", ctaUrl: actionUrl },
      title: notice.title,
    },
    [notice.hrId],
  );
}

/** The copy to the manager above. He decides none of it: the button opens Team, where he sees whose it is. */
async function deliverCopy(notice: StoppedVisitsCopyNotice): Promise<void> {
  const actionUrl = `${PHOENIX_CRM_PORTAL_PATH}/team`;
  await createSystemNotificationForRecipients(
    {
      actionUrl,
      category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
      channels: phoenixCrmChannels("approval_nudge_copy"),
      eventType: "approval_nudge_copy",
      message: notice.message,
      metadata: { idempotencyKey: notice.idempotencyKey },
      module: PHOENIX_CRM_NOTIFICATION_MODULE,
      priority: "normal",
      subjectHrId: notice.hrId,
      telegram: { ctaLabel: "Open Team", ctaUrl: actionUrl },
      title: notice.title,
    },
    [notice.hrId],
  );
}

/**
 * One pass. Never throws for a single failed delivery: one approver whose phone is unreachable must not
 * cost the others their message. A failed READ does throw, so the dead-man's switch records the run as
 * failed rather than as a quiet morning.
 */
export async function runPhoenixCrmApprovalNudge(
  send: (notice: ApprovalNudgeNotice) => Promise<void> = deliver,
  now: Date = new Date(),
  sendCopy: (notice: StoppedVisitsCopyNotice) => Promise<void> = deliverCopy,
): Promise<ApprovalNudgeRun> {
  const cairoToday = currentCairoDateOnlyIso(now);
  const raisedBefore = new Date(now.getTime() - APPROVAL_NUDGE_AFTER_MS).toISOString();
  const [org, config, allItems, live, managerPlans] = await Promise.all([
    loadPhoenixCrmOrg(),
    loadPhoenixCrmConfig(),
    loadWaitingApprovals(raisedBefore, cairoToday),
    loadLiveTeamSeatIds(cairoToday),
    loadOpenManagerWeeks(),
  ]);
  // Only a LIVE team's approvals are chased (owner, 2026-10-08); an unreadable gate fails open.
  const items = live ? allItems.filter((item) => seatIdIsInLiveTeam(org.seats, item.seatId, live)) : allItems;
  const managerWeeks = await managerWeeksToChase(managerPlans, org, live, cairoToday);
  // The SFE Managers are read only when an item is waiting at their step — most mornings none is.
  const sfeHrIds = items.some((item) => item.stage === "sfe") ? await sfeManagerHrIds() : [];
  const plan = composeApprovalNudges({ org, items, managerWeeks, sfeHrIds, openLines: openLineCodes(config.lineRollout, cairoToday), now, cairoToday });

  // Several approvers at once rather than one after another (Phoenix CRM performance audit,
  // 2026-10-16); anyone sent more than one still gets his in their order. Every send is still
  // counted once, delivered or failed.
  const perPerson = new Map<string, ApprovalNudgeNotice[]>();
  for (const notice of plan.notices) perPerson.set(notice.hrId, [...(perPerson.get(notice.hrId) ?? []), notice]);
  let delivered = 0;
  let failed = 0;
  await mapWithConcurrency([...perPerson.values()], DELIVERIES_AT_ONCE, async (theirs) => {
    for (const notice of theirs) {
      try {
        await send(notice);
        delivered += 1;
      } catch (error) {
        failed += 1;
        logError("Phoenix CRM approval nudge could not be delivered", {
          error,
          labels: { event: "phoenix_crm_approval_nudge_failed", hrId: notice.hrId },
        });
      }
    }
  });

  // The manager above each approver whose unanswered adds stop visits (owner, 2026-12-28), after the approvers
  // themselves, so nobody's own message waits on a copy of it.
  const names = await loadPeopleNames(plan.copies.flatMap((copy) => copy.behind.map((entry) => entry.hrId)));
  await mapWithConcurrency(plan.copies, DELIVERIES_AT_ONCE, async (copy) => {
    try {
      await sendCopy(stoppedVisitsCopyNotice(copy, (hrId) => nameOf(names, hrId), cairoToday));
      delivered += 1;
    } catch (error) {
      failed += 1;
      logError("Phoenix CRM approval nudge copy could not be delivered", {
        error,
        labels: { event: "phoenix_crm_approval_nudge_failed", hrId: copy.hrId },
      });
    }
  });

  return { overdue: plan.overdue, unaddressed: plan.unaddressed, approvers: plan.notices.length, copied: plan.copies.length, delivered, failed };
}
