import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { loadSupportAudienceView, saveSupportAudienceByOwner } from "@/lib/support-bot/audience";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Who is shown the "Get help" button now, and the teams it can be shown to. Super Admin only. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, audience: await loadSupportAudienceView() });
  } catch (error) {
    return supportApiError(error, "Failed to read who sees the Get help button.");
  }
}

/**
 * Turns the dial: nobody, one district manager's team, or every rep. Super Admin only. A team that is not
 * on the list is refused; anything unreadable can only ever save as "nobody".
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    const body = await readJsonBody(request);
    const audience = await saveSupportAudienceByOwner({ actor: supportActor(access), mode: body.mode, teamSeatId: body.teamSeatId });
    return NextResponse.json({ success: true, audience });
  } catch (error) {
    return supportApiError(error, "Failed to save who sees the Get help button.");
  }
}
