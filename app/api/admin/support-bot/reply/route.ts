import { NextResponse } from "next/server";

import { readJsonBody, supportApiError, supportChatDesk, supportProblem, text } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { replyToSupportTicket } from "@/lib/support-bot/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Sends the owner's own words to the person on Telegram, on a ticket the bot handed over. The Super
 * Admin, and the stand-in while the away switch is on — whose words go out under the stand-in's own name.
 * A reply Telegram refused is kept on the thread marked not delivered, and the answer says so.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const desk = await supportChatDesk(access);
    if (desk.forbidden) return desk.forbidden;
    const body = await readJsonBody(request);
    const ticket = text(body.ticket);
    if (!ticket) return supportProblem("Open a ticket first.", 400);
    const result = await replyToSupportTicket({ actor: desk.actor, conversationId: ticket, text: typeof body.text === "string" ? body.text : "" });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return supportApiError(error, "Failed to send the reply.");
  }
}
