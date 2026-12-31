import { NextResponse } from "next/server";

import { unauthenticatedSessionResponse } from "@/lib/auth/api-session-response";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertOutstationAdminAccess } from "@/lib/outstation/admin-access";
import { loadTripDayRoads } from "@/lib/outstation/approvals/day-roads-server";
import { deskRouteFailure } from "@/lib/outstation/approvals/route-failure";
import { parseOutstationRequestId } from "@/lib/outstation/request-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROUTE = "/api/admin/outstation/approvals/:requestId/roads";

/**
 * Expense Approvals: the road through each trip day's own points, read after the trip itself so the
 * page never waits for an outside service. The visits' positions are the approver's evidence, so the
 * gate is the photos' own. Read only, and nothing about the claim is decided on the answer.
 */
export async function GET(request: Request, { params }: { params: Promise<{ requestId: string }> }) {
  let access: Awaited<ReturnType<typeof resolveAccessContext>> | null = null;
  try {
    access = await resolveAccessContext(request);
    const unauthenticated = unauthenticatedSessionResponse(access);
    if (unauthenticated) return unauthenticated;
    await assertOutstationAdminAccess(access, "approve");

    const requestId = parseOutstationRequestId((await params).requestId);
    if (requestId === null) {
      return NextResponse.json({ error: "invalid_outstation_id", message: "Request id is invalid." }, { status: 400 });
    }
    const roads = await loadTripDayRoads(requestId);
    if (!roads) return NextResponse.json({ error: "not_found", message: "This claim does not exist any more." }, { status: 404 });
    return NextResponse.json(roads);
  } catch (error) {
    return deskRouteFailure({ access, code: "expense_approvals_roads_failed", error, fallback: "Unable to read the roads of this trip.", route: ROUTE });
  }
}
