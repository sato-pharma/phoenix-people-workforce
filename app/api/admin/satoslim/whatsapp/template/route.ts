import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimProblem, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import {
  alertSubmissionRequest,
  reminderSubmissionRequest,
  SATOSLIM_ALERT_TEMPLATE,
  SATOSLIM_REMINDER_TEMPLATE,
  templateSubmissionRequest,
  templateViolations,
} from "@/lib/satoslim-orders/whatsapp/rules";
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
 *
 * The reminder and the team alert (owner, 7 Dec 2026) are two further templates with fixed wording (rules.ts): GET
 * reports where each stands, and POST { which: "reminder" | "alert" } submits that one.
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
    const standing = (template: { name: string; language: string }) => {
      const found = listings.find((listing) => listing.name === template.name && listing.language === template.language) ?? null;
      return { language: template.language, name: template.name, rejectedReason: found?.rejectedReason ?? null, status: found?.status ?? "MISSING" };
    };
    return NextResponse.json({
      alert: standing(SATOSLIM_ALERT_TEMPLATE),
      reminder: standing(SATOSLIM_REMINDER_TEMPLATE),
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
    const which = (await readJsonBody(request).catch(() => ({}) as Record<string, unknown>)).which;
    if (which === "reminder" || which === "alert") {
      const template = which === "reminder" ? SATOSLIM_REMINDER_TEMPLATE : SATOSLIM_ALERT_TEMPLATE;
      const submitted = await submitWhatsAppTemplate(recruitmentInboxLine().businessAccountId, which === "reminder" ? reminderSubmissionRequest(settings.buttons) : alertSubmissionRequest());
      await writeAuditLog({
        actorLoginId: satoslimActor(access),
        entityId: submitted.id,
        entityType: "satoslim_whatsapp_bot",
        newValues: { language: template.language, name: template.name, status: submitted.status },
        summary: `Submitted the Satoslim ${which === "reminder" ? "reminder" : "team alert"} template ${template.name} to Meta from the Recruitment line.`,
      });
      return NextResponse.json({ success: true, ...submitted }, { status: 201 });
    }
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
