import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadSatoslimSettings, saveSatoslimSettings, type SatoslimSettingsPatch } from "@/lib/satoslim-orders/whatsapp/store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Satoslim bot's switch and its template wording. Super Admin only. The switch starts OFF; turning it on greets
 * only orders placed from then on (an order older than two hours is never greeted), and only in production.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    return NextResponse.json({ settings: await loadSatoslimSettings() });
  } catch (error) {
    return satoslimApiError(error, "The Satoslim WhatsApp settings could not be read.");
  }
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;

    const body = await readJsonBody(request);
    const buttons = body.buttons && typeof body.buttons === "object" ? (body.buttons as Record<string, unknown>) : null;
    const patch: SatoslimSettingsPatch = {
      buttons: buttons ? { cancel: text(buttons.cancel), change: text(buttons.change), confirm: text(buttons.confirm) } : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      reminderEnabled: typeof body.reminderEnabled === "boolean" ? body.reminderEnabled : undefined,
      smartReplies: typeof body.smartReplies === "boolean" ? body.smartReplies : undefined,
      teamAlerts: typeof body.teamAlerts === "boolean" ? body.teamAlerts : undefined,
      templateBody: text(body.templateBody),
      templateLanguage: text(body.templateLanguage),
      templateName: text(body.templateName),
    };
    const before = await loadSatoslimSettings();
    const settings = await saveSatoslimSettings(patch, access.hrId ?? null);
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: "settings",
      entityType: "satoslim_whatsapp_bot",
      newValues: { enabled: settings.enabled, reminderEnabled: settings.reminderEnabled, smartReplies: settings.smartReplies, teamAlerts: settings.teamAlerts, templateLanguage: settings.templateLanguage, templateName: settings.templateName },
      oldValues: { enabled: before.enabled, reminderEnabled: before.reminderEnabled, smartReplies: before.smartReplies, teamAlerts: before.teamAlerts, templateLanguage: before.templateLanguage, templateName: before.templateName },
      summary:
        before.enabled !== settings.enabled
          ? `Turned the Satoslim order-confirmation WhatsApp ${settings.enabled ? "ON" : "OFF"}.`
          : before.smartReplies !== settings.smartReplies
            ? `Turned the Satoslim WhatsApp bot’s smart replies ${settings.smartReplies ? "ON" : "OFF"}.`
            : before.reminderEnabled !== settings.reminderEnabled
              ? `Turned the Satoslim WhatsApp reminder to silent buyers ${settings.reminderEnabled ? "ON" : "OFF"}.`
              : before.teamAlerts !== settings.teamAlerts
                ? `Turned the Satoslim WhatsApp alert to the team’s line ${settings.teamAlerts ? "ON" : "OFF"}.`
                : "Changed the Satoslim order-confirmation WhatsApp template wording.",
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return satoslimApiError(error, "The Satoslim WhatsApp settings could not be saved.");
  }
}
