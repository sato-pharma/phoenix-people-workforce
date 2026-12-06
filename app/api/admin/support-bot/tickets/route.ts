import { NextResponse } from "next/server";

import { supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadSupportDeskBoard } from "@/lib/support-bot/admin";
import type { SupportConversationStatus } from "@/lib/support-bot/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES: readonly SupportConversationStatus[] = ["handed_over", "open", "closed"];

/**
 * The Phoenix Support desk: how many tickets wait in each list, one list, and — with `?ticket=` — one
 * ticket with everything said in it. Super Admin only. `?status=` is handed_over (needs you), open (with
 * the bot) or closed. Opening a ticket clears its unread count.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    const url = new URL(request.url);
    const status = STATUSES.find((candidate) => candidate === url.searchParams.get("status")) ?? "handed_over";
    return NextResponse.json({ success: true, ...(await loadSupportDeskBoard({ status, ticketId: url.searchParams.get("ticket") })) });
  } catch (error) {
    return supportApiError(error, "Failed to load the Phoenix Support tickets.");
  }
}
