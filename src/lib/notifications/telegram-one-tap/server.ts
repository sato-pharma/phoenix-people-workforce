/**
 * Telegram one-tap approvals — the real reads and decisions behind `OneTapDeps` (handle.ts holds the
 * rules). Each decision calls the module's OWN service, the one its decision page or Team tab calls,
 * as the person who pressed: their account, role and scope; never a system scope, never the override.
 */
import { assertPermission, createAccessContext, type AccessContext } from "@/lib/auth/permissions";
import { hrIdLookupKeys } from "@/lib/hr-id";
import {
  answerTelegramCallback,
  editTelegramButtons,
  phoenixTelegramUrl,
  sendTelegramLine,
  sendTelegramReasonPrompt,
  telegramOneTapSecret,
} from "@/lib/notifications/telegram";
import type { OneTapDeps } from "@/lib/notifications/telegram-one-tap/handle";
import type { OneTapKind } from "@/lib/notifications/telegram-one-tap/token";
import { rememberRequestActor } from "@/lib/supabase/request-actor";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The columns the account is read by: who to decide AS, and whether it may be used. Never a password. */
export const ONE_TAP_ACCOUNT_COLUMNS = "login_id,role,hr_id,is_active,is_test_persona";

/** The one account a person decides through: active and not a test account. Null when there is none. */
export function oneTapAccountFrom(rows: ReadonlyArray<Row>, hrId: string): AccessContext | null {
  const row = rows.find((candidate) => candidate.is_active === true && candidate.is_test_persona !== true);
  if (!row || typeof row.role !== "string" || !row.role.trim()) return null;
  const loginId = typeof row.login_id === "string" && row.login_id.trim() ? row.login_id.trim() : null;
  // "session": this person proved who they are (their own chat, a token signed for them), and every
  // check a signed-in decision passes — module locks included — must apply. Never "system".
  return createAccessContext({ hrId, loginId, role: row.role, source: "session" });
}

async function chatHrIds(chatId: string): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("telegram_connections")
    .select("hr_id")
    .eq("telegram_chat_id", chatId)
    .eq("status", "connected");
  if (error) throw error;
  return Array.from(new Set(((data ?? []) as Row[]).map((row) => String(row.hr_id ?? "").trim()).filter(Boolean)));
}

async function accessFor(hrId: string): Promise<AccessContext | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  const { data, error } = await getSupabaseAdmin().from("app_auth_users").select(ONE_TAP_ACCOUNT_COLUMNS).in("hr_id", keys);
  if (error) throw error;
  return oneTapAccountFrom((data ?? []) as Row[], hrId);
}

async function earlierWaiting(leaveRequestId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("v2_vacation_requests")
    .select("id,employee_hr_id,start_date,status,vacation_type")
    .eq("id", leaveRequestId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as Row;
  const { loadEarlierWaitingRequest } = await import("@/lib/vacation/earlier-waiting");
  const earlier = await loadEarlierWaitingRequest({
    employeeHrId: String(row.employee_hr_id ?? ""),
    id: String(row.id),
    startDate: String(row.start_date ?? ""),
    status: String(row.status ?? ""),
    vacationType: String(row.vacation_type ?? ""),
  });
  if (!earlier) return null;
  const code = earlier.requestCode ? `${earlier.requestCode}, ` : "";
  return `An earlier leave request (${code}${earlier.startDate} to ${earlier.endDate}) is still waiting. Approve that one first in Phoenix: the one approved first takes the paid balance.`;
}

/** A row's live version, for the decisions whose service asks for one the button does not carry. */
async function liveVersion(table: string, idColumn: string, id: string): Promise<number> {
  const { data, error } = await getSupabaseAdmin().from(table).select("version").eq(idColumn, id).maybeSingle();
  if (error) throw error;
  const version = Number((data as Row | null)?.version);
  if (!Number.isInteger(version) || version < 1) throw new Error("This request is no longer there. Open Phoenix to check it.");
  return version;
}

const decide: OneTapDeps["decide"] = async ({ kind, access, id, decision, reason, version }) => {
  // The history logs name this person as the one who decided, exactly as a press on the page does.
  await rememberRequestActor(access);
  if (kind === "leave") {
    const { decideVacationRequest } = await import("@/lib/vacation/service");
    // `override` is never set: a tap only ever answers the person's own turn.
    await decideVacationRequest(access, { decision, decisionComment: reason, requestId: id });
    return;
  }
  if (kind === "excuse") {
    const { decideExcuseRequestAsManager } = await import("@/lib/excuses/service");
    await decideExcuseRequestAsManager(access, { comment: reason, decision, requestId: id });
    return;
  }
  await assertPermission(access, "phoenix_crm", "approve");
  const { resolvePhoenixCrmViewer } = await import("@/lib/phoenix-crm/server/access");
  const viewer = await resolvePhoenixCrmViewer(access);
  const approve = decision === "approve";
  switch (kind) {
    case "weekly_plan": {
      if (!(version > 0)) throw new Error("Open the plan in Phoenix to decide it.");
      const { transitionPlan } = await import("@/lib/phoenix-crm/server/plans");
      await transitionPlan(viewer, { action: approve ? "approve" : "return", expectedVersion: version, note: reason, planId: id });
      return;
    }
    case "monthly_plan": {
      if (!(version > 0)) throw new Error("Open the plan in Phoenix to decide it.");
      const { decideMonthlyPlan } = await import("@/lib/phoenix-crm/server/monthly-plans");
      await decideMonthlyPlan(viewer, { action: approve ? "approve" : "return", expectedVersion: version, monthlyPlanId: id, note: reason });
      return;
    }
    case "off_plan_visit": {
      const { decideUnplannedVisit } = await import("@/lib/phoenix-crm/server/unplanned");
      const expectedVersion = await liveVersion("phoenix_crm_unplanned_visits", "visit_id", id);
      await decideUnplannedVisit(viewer, { decision: approve ? "approve" : "refuse", expectedVersion, note: reason, visitId: id });
      return;
    }
    case "plan_edit": {
      const { decidePlanEdit } = await import("@/lib/phoenix-crm/server/plan-edits");
      const expectedVersion = await liveVersion("phoenix_crm_plan_edit_requests", "id", id);
      await decidePlanEdit(viewer, { decision: approve ? "approve" : "refuse", expectedVersion, note: reason, requestId: id });
      return;
    }
    case "list_request": {
      const { decideListRequest } = await import("@/lib/phoenix-crm/server/list");
      await decideListRequest(viewer, { decision: approve ? "approve" : "refuse", note: reason, requestId: id });
      return;
    }
  }
};

function fallbackUrl(kind: OneTapKind, id: string): string | null {
  const path =
    kind === "leave"
      ? `/admin/approvals/vacation/${encodeURIComponent(id)}`
      : kind === "excuse"
        ? `/admin/approvals/excuse/${encodeURIComponent(id)}`
        : "/employee-portals/field-crm";
  return phoenixTelegramUrl(path);
}

export function liveOneTapDeps(): OneTapDeps {
  return {
    accessFor,
    chatHrIds,
    decide,
    earlierWaiting,
    fallbackUrl,
    now: () => new Date(),
    secret: telegramOneTapSecret,
    telegram: {
      answer: answerTelegramCallback,
      askReason: sendTelegramReasonPrompt,
      editButtons: editTelegramButtons,
      line: sendTelegramLine,
    },
  };
}
