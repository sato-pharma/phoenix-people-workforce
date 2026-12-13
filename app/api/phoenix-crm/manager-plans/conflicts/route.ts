import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { raiseManagerPlanConflict } from "@/lib/phoenix-crm/server/manager-plan-sharing";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A Conflict Request (owner, 2026-12-13): a senior manager who plans a week tells another that he has a plan the same
// day with the same person. `read` at the door; the service lets only a planner of the circle send one.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const posted = (await request.json().catch(() => ({}))) as { slot?: unknown; message?: unknown; test?: unknown };
    const data = await raiseManagerPlanConflict(viewer, posted);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not send the Conflict Request.");
  }
}
