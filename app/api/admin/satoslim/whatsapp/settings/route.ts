import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimApiError, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import type { SatoslimSettings } from "@/lib/satoslim-orders/whatsapp/rules";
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

/** The switches beside the main one, as the audit log names them. */
const SWITCHES = [
  ["smartReplies", "Satoslim WhatsApp bot’s smart replies"],
  ["reminderEnabled", "Satoslim WhatsApp reminder to silent buyers"],
  ["teamAlerts", "Satoslim WhatsApp alert to the team’s line"],
  ["addressFormEnabled", "Satoslim WhatsApp address page"],
  ["reorderEnabled", "Satoslim WhatsApp reorder reminder"],
  ["earlierEnabled", "Satoslim WhatsApp message to earlier buyers"],
] as const;

function changeSummary(before: SatoslimSettings, after: SatoslimSettings): string {
  if (before.enabled !== after.enabled) return `Turned the Satoslim order-confirmation WhatsApp ${after.enabled ? "ON" : "OFF"}.`;
  const turned = SWITCHES.find(([key]) => before[key] !== after[key]);
  if (turned) return `Turned the ${turned[1]} ${after[turned[0]] ? "ON" : "OFF"}.`;
  if (before.reorderDailyCap !== after.reorderDailyCap) return `Set the Satoslim reorder reminder’s daily limit to ${after.reorderDailyCap}.`;
  return "Changed the Satoslim order-confirmation WhatsApp template wording.";
}

const auditedSettings = (settings: SatoslimSettings) => ({
  addressFormEnabled: settings.addressFormEnabled,
  earlierEnabled: settings.earlierEnabled,
  enabled: settings.enabled,
  reminderEnabled: settings.reminderEnabled,
  reorderDailyCap: settings.reorderDailyCap,
  reorderEnabled: settings.reorderEnabled,
  smartReplies: settings.smartReplies,
  teamAlerts: settings.teamAlerts,
  templateLanguage: settings.templateLanguage,
  templateName: settings.templateName,
});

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
      addressFormEnabled: typeof body.addressFormEnabled === "boolean" ? body.addressFormEnabled : undefined,
      buttons: buttons ? { cancel: text(buttons.cancel), change: text(buttons.change), confirm: text(buttons.confirm) } : undefined,
      earlierEnabled: typeof body.earlierEnabled === "boolean" ? body.earlierEnabled : undefined,
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      reminderEnabled: typeof body.reminderEnabled === "boolean" ? body.reminderEnabled : undefined,
      reorderDailyCap: typeof body.reorderDailyCap === "number" ? body.reorderDailyCap : undefined,
      reorderEnabled: typeof body.reorderEnabled === "boolean" ? body.reorderEnabled : undefined,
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
      newValues: auditedSettings(settings),
      oldValues: auditedSettings(before),
      summary: changeSummary(before, settings),
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return satoslimApiError(error, "The Satoslim WhatsApp settings could not be saved.");
  }
}
