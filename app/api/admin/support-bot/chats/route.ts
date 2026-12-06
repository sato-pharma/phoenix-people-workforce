import { NextResponse } from "next/server";

import { supportApiError, supportDeskForbidden } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadSupportChatsBoard } from "@/lib/support-bot/all-chats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Phoenix Support, the All chats tab: everybody who ever wrote to the bot, one line each, and — with
 * `?chat=` (the id of any one of that person's tickets) — that person's whole chat: every message they, the
 * bot and the owner wrote, in order, with a line where each ticket begins. Super Admin only. Opening a chat
 * clears the unread count of that person's tickets.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, ...(await loadSupportChatsBoard({ chatId: new URL(request.url).searchParams.get("chat") })) });
  } catch (error) {
    return supportApiError(error, "Failed to load the Phoenix Support chats.");
  }
}
