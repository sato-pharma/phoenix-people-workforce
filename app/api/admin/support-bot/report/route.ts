import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden, supportProblem } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { loadSupportReportView, pressSupportOutageByOwner, setSupportAiSwitchByOwner } from "@/lib/support-bot/report-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Report tab: the last seven days in numbers, the outage proposals, what the bot sent on its own, and
 * the AI cost meter with its switch. Super Admin only. Somebody the bot wrote to is a name — no HR ID and
 * no Telegram number reaches the browser.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, report: await loadSupportReportView() });
  } catch (error) {
    return supportApiError(error, "Failed to read the report.");
  }
}

/**
 * The tab's two actions, Super Admin only — the stand-in can do neither:
 *   `{ outage: { id, action } }` — "tell" sends the outage notice, "skip" sets it aside, "fixed" ends it;
 *   `{ aiOff: true | false }`    — the one off-switch for every AI reading the bot makes.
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
    const outage = body.outage && typeof body.outage === "object" && !Array.isArray(body.outage) ? (body.outage as Record<string, unknown>) : null;
    if (outage) {
      const done = await pressSupportOutageByOwner({ action: outage.action, actor, id: outage.id });
      return NextResponse.json({ success: true, message: done.message, report: done.view });
    }
    if ("aiOff" in body) {
      const done = await setSupportAiSwitchByOwner({ actor, off: body.aiOff });
      return NextResponse.json({ success: true, message: done.message, report: done.view });
    }
    return supportProblem("Nothing was asked for.", 400);
  } catch (error) {
    return supportApiError(error, "Failed to save the change.");
  }
}
