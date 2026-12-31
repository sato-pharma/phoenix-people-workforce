import { NextResponse } from "next/server";

import { satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { publishWhatsAppForm } from "@/lib/recruitment/inbound/whatsapp-form-publish";
import { SATOSLIM_ADDRESS_FORM_NAME } from "@/lib/satoslim-orders/whatsapp/address-form";
import { addressFormJson } from "@/lib/satoslim-orders/whatsapp/address-form-answer";
import { saveSatoslimAddressForm } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Creates and publishes the Satoslim address form on Meta, on the Recruitment line's business account, and keeps its id:
 * until then the bot asks the buyer to type. Pressing it again finds the same form. It turns nothing on. Super Admin only.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    if (!process.env.WHATSAPP_ACCESS_TOKEN?.trim()) return satoslimProblem("WhatsApp is not connected on this server.", 503);

    const id = await publishWhatsAppForm(recruitmentInboxLine().businessAccountId, { json: addressFormJson(), name: SATOSLIM_ADDRESS_FORM_NAME });
    const settings = await saveSatoslimAddressForm({ id, name: SATOSLIM_ADDRESS_FORM_NAME }, access.hrId ?? null);
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: id,
      entityType: "satoslim_whatsapp_bot",
      newValues: { name: SATOSLIM_ADDRESS_FORM_NAME },
      summary: `Published the Satoslim address form ${SATOSLIM_ADDRESS_FORM_NAME} on Meta.`,
    });
    return NextResponse.json({ settings, success: true }, { status: 201 });
  } catch (error) {
    return satoslimApiError(error, "Meta did not take the address form.");
  }
}
