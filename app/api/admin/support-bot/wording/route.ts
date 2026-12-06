import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { loadSupportWordingView, resetSupportWordingByOwner, saveSupportWordingByOwner } from "@/lib/support-bot/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every text the bot can send, in English and Arabic, with the owner's own version where he saved one. Super Admin only. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, ...(await loadSupportWordingView()) });
  } catch (error) {
    return supportApiError(error, "Failed to load the bot's wording.");
  }
}

/**
 * Saves the owner's version of one text in one language, or — with `reset: true` — puts the original
 * back. Super Admin only. A text that lost one of its blanks ({ticket}, {firstName}) is refused with the
 * reason, because the bot would send the blank's name instead of the value.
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
    if (body.reset === true) await resetSupportWordingByOwner({ actor, key: body.key, language: body.language });
    else await saveSupportWordingByOwner({ actor, bodyText: body.bodyText, key: body.key, language: body.language });
    return NextResponse.json({ success: true, ...(await loadSupportWordingView()) });
  } catch (error) {
    return supportApiError(error, "Failed to save the wording.");
  }
}
