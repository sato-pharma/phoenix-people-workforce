/**
 * THE ADMINISTRATOR'S ANSWER TO A REQUEST ON HOLD (owner, 26 Dec 2026: "he can release or cancel").
 *
 * Release: the hold closes and the request is back exactly where it was; whoever holds its current step is told it waits
 * for him. Cancel: the request ends as `cancelled`. The hold, the request and the audit row are written in one
 * transaction by `phx_decide_fake_location_hold`.
 *
 * 🔴 THE REQUESTER IS TOLD THAT THE ADMINISTRATOR CANCELLED IT, NEVER WHY, and the administrator's written reason goes to
 * the audit log and the hold alone.
 *
 * Kept apart from fake-location-holds.ts because both request services read that file, and this one calls both services.
 */

import type { HoldAction, HoldKind } from "@/lib/approvals/fake-location-hold-words";
import { raiseApproval } from "@/lib/approvals/raise-approval";
import { resolveCanonicalActorHrId } from "@/lib/auth/canonical-actor";
import { resolveEmployeeIdentityId, type AccessContext } from "@/lib/auth/permissions";
import { bumpCustomer360Cache } from "@/lib/cache/namespaces";
import { refreshSharedTradeCounterparties } from "@/lib/crm/shared-windows";
import { invalidateFinanceDashboardCache } from "@/lib/dashboard/invalidation";
import { announceDirectOrderAfterHold } from "@/lib/direct-orders/service";
import { assertDirectOrderWorkflowTransition } from "@/lib/direct-orders/workflow";
import { afterResponse } from "@/lib/http/after-response";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { dispatchMarketingAssignmentEmail } from "@/lib/marketing-requests/service";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const text = (value: unknown) => String(value ?? "").trim();

export async function decideRequestHold(
  access: AccessContext,
  input: { action: HoldAction; holdId: string; note?: string | null },
): Promise<{ outcome: "released" | "cancelled"; kind: HoldKind; requestId: string }> {
  // No `scope === "system"` bypass: a person decides this, never a job.
  if (access.role !== "Super Admin") throw forbiddenError("Forbidden: only the administrator releases or cancels a request on hold.");
  const identity = resolveEmployeeIdentityId(access);
  if (!identity) throw forbiddenError("Forbidden: a linked Phoenix HR identity is required to decide a request on hold.");
  const note = text(input.note).slice(0, 1000);
  if (input.action !== "release" && input.action !== "cancel") throw validationError("Choose release or cancel.");
  if (input.action === "cancel" && !note) throw validationError("Write the reason first. Only you will read it.", "hold_cancel_reason_required");

  const supabase = getSupabaseAdmin();
  const { data, error: readError } = await supabase
    .from("fake_location_request_holds")
    .select("id, outcome, marketing_request_id, direct_order_request_id")
    .eq("id", input.holdId)
    .maybeSingle();
  if (readError) throw readError;
  const hold = data as { outcome: string | null; marketing_request_id: string | null; direct_order_request_id: string | null } | null;
  if (!hold) throw notFoundError("This hold was not found.");
  if (hold.outcome !== null) throw alreadyDecided();
  const kind: HoldKind = hold.marketing_request_id ? "marketing" : "direct_order";
  const requestId = text(hold.marketing_request_id ?? hold.direct_order_request_id);

  if (kind === "direct_order" && input.action === "cancel") {
    await assertDirectOrderWorkflowTransition({ access, actionKey: "cancel_on_hold", expectedNextStatus: "cancelled", status: "pending_approval" });
  }

  // `decided_by_hr_id` is a foreign key to employees, whose ids are stored in mixed case.
  const actorHrId = await resolveCanonicalActorHrId(String(access.hrId ?? access.loginId ?? identity));
  const { error } = await supabase.rpc("phx_decide_fake_location_hold", {
    p_action: input.action,
    p_actor_hr_id: actorHrId,
    p_audit: {
      actor_login_id: access.loginId ?? access.hrId,
      summary: `${kind === "marketing" ? "Marketing request" : "Direct order"} ${input.action === "release" ? "released from" : "cancelled while on"} hold for a fake location on its customer.${note ? ` Reason: ${note}` : ""}`,
    },
    p_hold_id: input.holdId,
    p_note: note || null,
  });
  if (error) {
    const said = text(error.message);
    if (said.includes("fake_location_hold_closed") || said.includes("fake_location_hold_not_in_approval") || said.includes("marketing_cancel_conflict")) throw alreadyDecided();
    if (said.includes("fake_location_hold_not_found")) throw notFoundError("This hold was not found.");
    throw error;
  }

  const outcome = input.action === "release" ? ("released" as const) : ("cancelled" as const);
  invalidateFinanceDashboardCache("request on hold decided");
  if (outcome === "cancelled") {
    refreshSharedTradeCounterparties("request on hold cancelled");
    bumpCustomer360Cache("request on hold cancelled");
  }
  await afterResponse(`request_on_hold:${outcome}`, async () => {
    if (kind === "direct_order") return announceDirectOrderAfterHold(requestId, outcome);
    // Its own key makes this a first notice only: an approver told before the hold is not told twice.
    if (outcome === "released") return dispatchMarketingAssignmentEmail(requestId);
    return tellMarketingRequester(requestId, input.holdId);
  });
  return { kind, outcome, requestId };
}

const alreadyDecided = () => conflictError("This request is no longer on hold. Reload the page to see where it stands.", "hold_already_decided");

async function tellMarketingRequester(requestId: string, holdId: string): Promise<void> {
  const { data, error } = await getSupabaseAdmin().from("marketing_requests").select("request_code, requester_hr_id").eq("id", requestId).maybeSingle();
  if (error) throw error;
  const request = data as { request_code: string | null; requester_hr_id: string | null } | null;
  if (!request?.requester_hr_id) return;
  await raiseApproval(
    { decision: "cancelled", module: "marketing", step: "decided" },
    {
      via: "notice",
      notice: {
        actionUrl: `/marketing-requests/${encodeURIComponent(requestId)}`,
        channels: ["in_app", "telegram", "push"],
        eventType: "request_cancelled",
        message: `${request.request_code ?? "Your request"} was cancelled by the administrator.`,
        metadata: { idempotencyKey: `request_hold:cancelled:${holdId}` },
        module: "marketing_requests",
        priority: "high",
        recipientHrId: request.requester_hr_id,
        recordId: requestId,
        title: "Marketing request cancelled",
      },
    },
  );
}
