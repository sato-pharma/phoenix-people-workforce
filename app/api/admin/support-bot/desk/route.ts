import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { loadSupportOwnerDeskView, saveSupportOwnerDeskByOwner } from "@/lib/support-bot/owner-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Super Admin's own desk: whether the away switch is on, who the stand-in is, the hours of the two
 * digests and the night hours when nothing is sent. Super Admin only. Nobody on the list is identified to
 * the browser by anything but a name and a key that means nothing outside this screen.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, desk: await loadSupportOwnerDeskView(supportActor(access)) });
  } catch (error) {
    return supportApiError(error, "Failed to read the desk settings.");
  }
}

/**
 * Saves the desk. Super Admin only — the stand-in can never name a stand-in, switch away on or off, or
 * move the hours. The stand-in must be on the list; away needs one; a digest hour inside the night is refused.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    const body = await readJsonBody(request);
    const desk = await saveSupportOwnerDeskByOwner({
      actor: supportActor(access),
      away: body.away,
      digestHours: body.digestHours,
      nightFromHour: body.nightFromHour,
      nightToHour: body.nightToHour,
      standInKey: body.standInKey,
    });
    return NextResponse.json({ success: true, desk });
  } catch (error) {
    return supportApiError(error, "Failed to save the desk settings.");
  }
}
