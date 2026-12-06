import { NextResponse } from "next/server";

import { readJsonBody, supportApiError, supportChatDesk, supportProblem, text } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { closeSupportTicket } from "@/lib/support-bot/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Closes a ticket as solved or not solved and tells the person, in their language. The Super Admin, and the stand-in while the away switch is on. */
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
    if (typeof body.solved !== "boolean") return supportProblem("Choose solved or not solved.", 400);
    const result = await closeSupportTicket({ actor: desk.actor, conversationId: ticket, solved: body.solved });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return supportApiError(error, "Failed to close the ticket.");
  }
}
