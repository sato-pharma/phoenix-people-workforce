import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimProblem } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { hrIdForStorage } from "@/lib/hr-id";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canAnswerSatoslimComments } from "@/lib/satoslim-orders/access";
import { markCommentAnswered } from "@/lib/satoslim-orders/comments/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COMMENT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * "Answered" on a Satoslim comment that waits for a person: { commentId, answered }. Hossam Reda and the Super Admin only
 * (canAnswerSatoslimComments). It records that a person answered on Facebook or Instagram, or takes that back; it sends
 * nothing to anyone.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    if (access.source === "guest" || !canAnswerSatoslimComments(access.role, access.hrId)) {
      return satoslimProblem("Only the people who answer Satoslim's comments may mark one answered.", 403);
    }
    const { answered, commentId } = await readJsonBody(request);
    if (typeof commentId !== "string" || !COMMENT_ID.test(commentId) || typeof answered !== "boolean") {
      return satoslimProblem("That comment could not be read. Refresh the page and try again.", 400);
    }
    if (!(await markCommentAnswered(commentId, answered, hrIdForStorage(access.hrId)))) {
      return satoslimProblem("That comment is no longer on the list. Refresh the page.", 404);
    }
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: commentId,
      entityType: "satoslim_comment_replies",
      newValues: { answered },
      summary: answered ? "Marked a comment under Satoslim's posts answered by a person." : "Put a comment under Satoslim's posts back on the waiting list.",
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("A Satoslim comment could not be marked answered", { error, labels: { event: "satoslim_comment_answered_failed" } });
    return satoslimProblem(clientSafeErrorMessage(error, "It was not saved. Try again."), 500);
  }
}
