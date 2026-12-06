import { NextResponse } from "next/server";

import { supportActor, supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { connectSupportBot, loadSupportConnection } from "@/lib/support-bot/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Whether the Phoenix Support bot is connected to this Phoenix, read from Telegram itself. Super Admin only. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, connection: await loadSupportConnection() });
  } catch (error) {
    return supportApiError(error, "Failed to read the bot's connection.");
  }
}

/**
 * "Connect the bot": points the Phoenix Support bot at this Phoenix and publishes its menu and
 * description. Super Admin only; safe to press again. It touches the support bot's key only — the
 * notification bot is a different bot with a different key and is not read or changed here.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, ...(await connectSupportBot(supportActor(access))) });
  } catch (error) {
    return supportApiError(error, "Failed to connect the bot.");
  }
}
