import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { validationError } from "@/lib/http/api-errors";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { decideMonthlyPlan, loadMonthlyPlanReviews } from "@/lib/phoenix-crm/server/monthly-plans";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET  = one month's plans across the viewer's territories (their own scope, downward only): the ones
//        waiting first, with their far-apart days, and the territories that have not sent one.
// POST = a decision on a sent month: the territory's reviewing manager approves or returns it; the SFE
//        Manager can only return one. A return carries a note for the rep. Nothing is ever approved by
//        the system. Both narrowings live in the service (assertReviewer, assertCanReturnPlan).
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    // 🔴 A READ THAT TIMES OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Fix Plan reviews"). On 16 Dec at 10:58 Cairo one
    //    burst of lost requests failed the Team tab's three reads within a second (the week's plans twice, the month's
    //    plans three times, the team once), each after its 15 seconds. The viewer and the read are repeated once on a
    //    timeout only, never on a database answer (src/lib/phoenix-crm/read-retry.ts). A second timeout still answers
    //    the error, and the tab still shows it with its Retry.
    const search = searchOf(request);
    const reviews = await retryReadOnceOnTimeout(async () => {
      const viewer = await resolvePhoenixCrmViewer(access);
      return loadMonthlyPlanReviews(viewer, { test: search.get("test"), month: search.get("month") });
    });
    return NextResponse.json({ reviews, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load the monthly plans.");
  }
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = (await request.json()) as unknown;
    const action = body && typeof body === "object" ? (body as Record<string, unknown>).action : null;
    if (action !== "approve" && action !== "return") throw validationError("Reload the page and try again.");
    const plan = await decideMonthlyPlan(viewer, body);
    return NextResponse.json({ plan, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save the decision on the monthly plan.");
  }
}
