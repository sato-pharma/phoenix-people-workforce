import { NextResponse } from "next/server";

import { satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { templateSubmissionRequest, templateViolations } from "@/lib/satoslim-orders/whatsapp/rules";
import { loadSatoslimSettings } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { listAllTemplates, submitWhatsAppTemplate } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Where the Satoslim template stands with Meta (GET), and submitting the SAVED wording for Meta's review (POST). Both
 * on the Recruitment line's business account, which owns the line the bot sends from. Super Admin only.
 *
 * Meta keeps one template per name and language: a reworded template goes in under a NEW name (save the name first).
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    if (!process.env.WHATSAPP_ACCESS_TOKEN?.trim()) return satoslimProblem("WhatsApp is not connected on this server.", 503);
    const settings = await loadSatoslimSettings();
    const listings = await listAllTemplates(recruitmentInboxLine().businessAccountId);
    const match = listings.find((listing) => listing.name === settings.templateName && listing.language === settings.templateLanguage) ?? null;
    return NextResponse.json({
      template: match
        ? { bodyText: match.bodyText, language: match.language, name: match.name, rejectedReason: match.rejectedReason, status: match.status }
        : { bodyText: null, language: settings.templateLanguage, name: settings.templateName, rejectedReason: null, status: "MISSING" },
    });
  } catch (error) {
    return satoslimApiError(error, "WhatsApp did not return the template.");
  }
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    if (!process.env.WHATSAPP_ACCESS_TOKEN?.trim()) return satoslimProblem("WhatsApp is not connected on this server.", 503);

    const settings = await loadSatoslimSettings();
    const problems = templateViolations({ body: settings.templateBody, buttons: settings.buttons, language: settings.templateLanguage, name: settings.templateName });
    if (problems.length > 0) return satoslimProblem(problems.join(" "), 400);
    const submitted = await submitWhatsAppTemplate(recruitmentInboxLine().businessAccountId, templateSubmissionRequest(settings));
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: submitted.id,
      entityType: "satoslim_whatsapp_bot",
      newValues: { language: settings.templateLanguage, name: settings.templateName, status: submitted.status },
      summary: `Submitted the Satoslim order-confirmation template ${settings.templateName} to Meta from the Recruitment line.`,
    });
    return NextResponse.json({ success: true, ...submitted }, { status: 201 });
  } catch (error) {
    return satoslimApiError(error, "Meta did not take the template.");
  }
}
