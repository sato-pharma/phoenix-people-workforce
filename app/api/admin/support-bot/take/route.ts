import { NextResponse } from "next/server";

import { readJsonBody, supportApiError, supportChatDesk, supportProblem, text } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { takeSupportTicket } from "@/lib/support-bot/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * "I'll handle it": marks a handed-over ticket as being dealt with by the person who pressed it and tells
 * the employee somebody has seen it. The Super Admin, and the stand-in while the away switch is on. The
 * ticket stays open to answer and close; it only stops being repeated in the digests.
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
    const result = await takeSupportTicket({ actor: desk.actor, conversationId: ticket });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return supportApiError(error, "Failed to mark the ticket as yours.");
  }
}
