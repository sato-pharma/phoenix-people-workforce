import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimProblem } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { hrIdForStorage } from "@/lib/hr-id";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canViewSatoslimChats } from "@/lib/satoslim-orders/access";
import { markPharmacistAnswered } from "@/lib/satoslim-orders/whatsapp/pharmacists-store";
import { markSatoslimChatAnswered } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A pharmacist of the WhatsApp campaign has no order and no chat id: the number is the key. */
const PHARMACIST = /^[0-9]{8,15}$/;
const CHAT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * "Answered" on the Satoslim WhatsApp chats page: { chatId, through }; a pharmacist's chatId is the number. `through` is the buyer's last message the page
 * showed, or null to take the mark back. The page's own two people only (canViewSatoslimChats: the Super Admin and
 * OF-0001). It records that a person replied from the team's phone; it sends nothing to anyone.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    if (access.source === "guest" || !canViewSatoslimChats(access.role, access.hrId)) {
      return satoslimProblem("Only the people who read the Satoslim chats may mark one answered.", 403);
    }
    const body = await readJsonBody(request);
    const chatId = typeof body.chatId === "string" ? body.chatId : "";
    const through = body.through;
    if (typeof through === "string" && Number.isFinite(Date.parse(through)) && PHARMACIST.test(chatId)) {
      if (!(await markPharmacistAnswered(chatId, { byHrId: hrIdForStorage(access.hrId), through }))) return satoslimProblem("That pharmacist is no longer in Phoenix. Refresh the page.", 404);
      await writeAuditLog({
        actorLoginId: satoslimActor(access),
        entityId: chatId,
        entityType: "satoslim_pharmacist",
        newValues: { answered: true, through },
        summary: "Marked a pharmacist's question answered by the team.",
      });
      return NextResponse.json({ success: true });
    }
    if (!CHAT_ID.test(chatId) || !(through === null || (typeof through === "string" && Number.isFinite(Date.parse(through))))) {
      return satoslimProblem("That chat could not be read. Refresh the page and try again.", 400);
    }
    if (!(await markSatoslimChatAnswered(chatId, { byHrId: hrIdForStorage(access.hrId), through }))) {
      return satoslimProblem("That chat is no longer in Phoenix. Refresh the page.", 404);
    }
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: chatId,
      entityType: "satoslim_whatsapp_chat",
      newValues: { answered: through !== null, through },
      summary: through === null ? "Put a Satoslim buyer's question back on the waiting list." : "Marked a Satoslim buyer's question answered by the team.",
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("A Satoslim chat could not be marked answered", { error, labels: { event: "satoslim_chat_answered_failed" } });
    return satoslimProblem(clientSafeErrorMessage(error, "It was not saved. Try again."), 500);
  }
}
