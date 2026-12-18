import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { loadMarketingApprovalPotential } from "@/lib/phoenix-crm/server/approval-potential";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The customer potential on a marketing request's approval window (owner, 18 Dec 2026). Read-only. Authorization is
 * the approver detail's own: only the approver who holds the request now (getMarketingRequestDecisionSummary).
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const access = await resolveAccessContext(request);
    return NextResponse.json(await loadMarketingApprovalPotential(id, access));
  } catch (error) {
    if (isForbiddenError(error)) return NextResponse.json({ error: "forbidden", message: "Forbidden." }, { status: 403 });
    const apiError = toApiError(error, "The customer potential could not be read.");
    return NextResponse.json({ error: apiError.code, message: apiError.message }, { status: apiError.status });
  }
}
