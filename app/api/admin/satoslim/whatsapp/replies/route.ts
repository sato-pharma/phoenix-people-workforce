import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { SATOSLIM_AUTO_REPLIES } from "@/lib/satoslim-orders/whatsapp/rules";
import { loadSatoslimReplyOverrides, saveSatoslimReply } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The replies the Satoslim bot sends by itself — Arabic only since 8 Dec 2026 (owner: "no English at all"). A blank body
 * is the reset gesture. POST { key, body }. Super Admin only.
 */
async function listing() {
  const overrides = await loadSatoslimReplyOverrides();
  return SATOSLIM_AUTO_REPLIES.map((reply) => ({ ...reply, savedBody: overrides.get(reply.key) ?? null }));
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ replies: await listing() });
  } catch (error) {
    return satoslimApiError(error, "The replies could not be read.");
  }
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    const body = await readJsonBody(request);
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const reply = SATOSLIM_AUTO_REPLIES.find((candidate) => candidate.key === key);
    if (!reply) return satoslimProblem("That is not one of the automatic replies.", 400);
    await saveSatoslimReply(key, typeof body.body === "string" ? body.body : "", reply.defaultBody);
    await writeAuditLog({ actorLoginId: satoslimActor(access), entityId: reply.key, entityType: "satoslim_whatsapp_bot", summary: `Changed the Satoslim WhatsApp reply "${reply.label}".` });
    return NextResponse.json({ replies: await listing() });
  } catch (error) {
    return satoslimApiError(error, "The reply could not be saved.");
  }
}
