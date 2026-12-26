import { requestsOnHold } from "@/lib/approvals/fake-location-holds";
import type { FinanceCommandCenterData } from "@/lib/finance/command-center";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { EXECUTION_STEP_CODE } from "@/lib/marketing-requests/request-status-label";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The finance desk without the marketing requests on hold with the administrator (approvals/fake-location-holds.ts).
 *
 * Such a request still stands at its step, so `phx_finance_command_center` counts it as this person's turn and as money to
 * pay. It is neither. With none on hold this is one small read; the figures are the database's own.
 */
export async function withoutRequestsOnHold(data: FinanceCommandCenterData, actorHrId: string): Promise<FinanceCommandCenterData> {
  const onHold = [...(await requestsOnHold("marketing"))];
  if (onHold.length === 0) return data;
  const { data: steps, error } = await getSupabaseAdmin()
    .from("marketing_request_approval_steps")
    .select("assigned_hr_id, step_code, request:marketing_requests(estimated_cost)")
    .in("request_id", onHold)
    .eq("status", "current")
    .eq("is_cc", false);
  if (error) throw error;
  const rows = (steps ?? []) as unknown as Array<{ assigned_hr_id: string | null; request: { estimated_cost: number | string | null } | null; step_code: string }>;
  const me = canonicalHrIdKey(actorHrId);
  const mine = me === null ? 0 : rows.filter((row) => canonicalHrIdKey(row.assigned_hr_id) === me).length;
  const toPay = rows.filter((row) => row.step_code === EXECUTION_STEP_CODE);
  const { marketing } = data;
  return {
    ...data,
    marketing: {
      ...marketing,
      awaitingMyStep: marketing.awaitingMyStep - mine,
      ...(marketing.toPayCount === undefined ? {} : { toPayCount: marketing.toPayCount - toPay.length }),
      ...(marketing.toPayValue === undefined ? {} : { toPayValue: marketing.toPayValue - toPay.reduce((sum, row) => sum + Number(row.request?.estimated_cost ?? 0), 0) }),
    },
  };
}
