import { NextResponse } from "next/server";

import { readJsonBody, supportActor, supportApiError, supportDeskForbidden, supportProblem, text } from "@/app/api/admin/support-bot/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { saveSupportAnswerFromTicket } from "@/lib/support-bot/admin";
import { deleteSupportAnswerByOwner, loadSupportAnswersView, saveSupportAnswerByOwner } from "@/lib/support-bot/owner-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The answers the Super Admin saved for the bot to give again, with how often each was sent. Super Admin only. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ success: true, answers: await loadSupportAnswersView() });
  } catch (error) {
    return supportApiError(error, "Failed to load the saved answers.");
  }
}

/**
 * One of three, named by `action`. Super Admin only — a saved answer is sent to other employees as the
 * HR Manager's own, so a stand-in can never make or change one:
 *   - "keep"   saves the last reply of the Super Admin's own that reached the person on `ticket`;
 *   - "save"   changes an answer's words, the question it is for, or switches it off and on;
 *   - "delete" removes it.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = supportDeskForbidden(access);
    if (forbidden) return forbidden;
    const body = await readJsonBody(request);
    const actor = { ...supportActor(access), role: "owner" as const };
    if (body.action === "keep") {
      const ticket = text(body.ticket);
      if (!ticket) return supportProblem("Open a ticket first.", 400);
      const kept = await saveSupportAnswerFromTicket({ actor, conversationId: ticket, question: typeof body.question === "string" ? body.question : null });
      return NextResponse.json({ success: true, already: kept.already, answers: await loadSupportAnswersView(), pending: kept.pending });
    }
    if (body.action === "delete") return NextResponse.json({ success: true, answers: await deleteSupportAnswerByOwner({ actor, id: body.id }) });
    if (body.action === "save") {
      const answers = await saveSupportAnswerByOwner({ actor, answerText: body.answerText, id: body.id, isActive: body.isActive, question: body.question });
      return NextResponse.json({ success: true, answers });
    }
    return supportProblem("Choose what to do with the answer.", 400);
  } catch (error) {
    return supportApiError(error, "Failed to save the answer.");
  }
}
