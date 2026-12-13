import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { answerManagerPlanConflict } from "@/lib/phoenix-crm/server/manager-plan-sharing";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The answer to a Conflict Request, or its withdrawal (owner, 2026-12-13). `read` at the door; the service lets only
// the manager it was sent to answer it, and only its sender withdraw it.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const posted = (await request.json().catch(() => ({}))) as { id?: unknown; answer?: unknown; note?: unknown; withdraw?: unknown };
    const data = await answerManagerPlanConflict(viewer, posted);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save your answer.");
  }
}
