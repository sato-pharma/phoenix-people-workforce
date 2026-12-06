import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden, supportProblem } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { loadSupportFixesView, pressSupportFixByOwner, startSupportClaudeByOwner } from "@/lib/support-bot/fixes-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Fixes tab (Phase 4): the corrections people asked for on their own record, and the Claude sessions
 * started from a ticket or a failing screen. Super Admin only — the stand-in does employees' chats and
 * nothing else. A value is shown only while the change can still be decided or undone; no HR ID and no
 * Telegram number reach the browser.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, fixes: await loadSupportFixesView() });
  } catch (error) {
    return supportApiError(error, "Failed to read the corrections.");
  }
}

/**
 * The tab's two actions, Super Admin only:
 *   `{ fix: { id, action } }`      — "approve" changes the record, "reject" leaves it, "undo" puts it back inside its day;
 *   `{ claude: { source, id } }`   — "Ask Claude to look into it", for a ticket ("ticket") or a failing screen ("outage").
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
    const fix = body.fix && typeof body.fix === "object" && !Array.isArray(body.fix) ? (body.fix as Record<string, unknown>) : null;
    if (fix) {
      const done = await pressSupportFixByOwner({ action: fix.action, actor, id: fix.id });
      return NextResponse.json({ success: true, message: done.message, fixes: done.view });
    }
    const claude = body.claude && typeof body.claude === "object" && !Array.isArray(body.claude) ? (body.claude as Record<string, unknown>) : null;
    if (claude) {
      const done = await startSupportClaudeByOwner({ actor, id: claude.id, source: claude.source });
      return NextResponse.json({ success: true, message: done.message, url: done.url, fixes: done.view });
    }
    return supportProblem("Nothing was asked for.", 400);
  } catch (error) {
    return supportApiError(error, "Failed to save the change.");
  }
}
