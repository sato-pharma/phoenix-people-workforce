import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden, supportProblem } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { approveSupportGuidesByOwner, loadSupportGuidesView, saveSupportGuideTextByOwner, withdrawSupportGuideByOwner } from "@/lib/support-bot/owner-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Every guide page the bot can send, in English and Arabic, and where each stands: waiting to be read,
 * approved, or changed since it was approved. Super Admin only. The bot sends an approved page only.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, ...(await loadSupportGuidesView()) });
  } catch (error) {
    return supportApiError(error, "Failed to load the guide pages.");
  }
}

/**
 * One of three, named by `action`. Super Admin only:
 *   - "approve"  approves the pages in `keys`, one or many, as they stand today;
 *   - "save"     keeps the Super Admin's own wording of one page in one language (saving it approves it);
 *   - "withdraw" takes the approval back, so the bot stops sending the page.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    const body = await readJsonBody(request);
    const actor = supportActor(access);
    if (body.action === "approve") return NextResponse.json({ success: true, ...(await approveSupportGuidesByOwner({ actor, keys: body.keys })) });
    if (body.action === "save") return NextResponse.json({ success: true, ...(await saveSupportGuideTextByOwner({ actor, bodyText: body.bodyText, key: body.key, language: body.language })) });
    if (body.action === "withdraw") return NextResponse.json({ success: true, ...(await withdrawSupportGuideByOwner({ actor, key: body.key })) });
    return supportProblem("Choose what to do with the page.", 400);
  } catch (error) {
    return supportApiError(error, "Failed to save the guide page.");
  }
}
