// Satoslim order-confirmation bot — telling the team a buyer needs a person (owner, 7 Dec 2026: "phone call or
// whatsapp this number 01050277042", then "Both": the buyer is given the number, and the bot alerts it).
//
// One WhatsApp template to the Satoslim team's line (SATOSLIM_TEAM_WA_ID; Ahmed Amin is the one responsible for these
// buyers) carrying the ORDER NUMBER and the BUYER'S OWN WORDS — never the buyer's name, phone or address: he finds
// those in the orders export on Phoenix.
//
// 🔴 IT STARTS BY ITSELF ONCE META APPROVES THE TEMPLATE, and not before: the switch is on by default, production
// only, and Meta is asked for the template's status before every alert (alerts are rare — one per chat in six hours).
// It never throws: a buyer's reply must never fail because the team could not be told.

import { isProductionRuntime } from "@/config/system-settings";
import { logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { SATOSLIM_ALERT_EVENT, SATOSLIM_ALERT_TEMPLATE, SATOSLIM_TEAM_WA_ID, satoslimAlertMessage } from "./rules";

export type SatoslimAlertOutcome = "sent" | "off" | "not_approved" | "failed";

type Line = { phoneNumberId: string; businessAccountId: string };

export type SatoslimAlertDeps = {
  production: () => boolean;
  token: () => string | null;
  line: () => Line | null;
  templateStatus: (line: Line) => Promise<TemplateApprovalStatus>;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number | null }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimAlertDeps = {
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  production: isProductionRuntime,
  send: ({ message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({ event: SATOSLIM_ALERT_EVENT, logContext: { detail: { satoslimOrder: orderNumber } }, message, phoneNumberId, toWaId }),
  templateStatus: (line) => readTemplateStatus(line.businessAccountId, SATOSLIM_ALERT_TEMPLATE.name, SATOSLIM_ALERT_TEMPLATE.language),
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
};

/** Alerts the team's line about one buyer. Never throws. */
export async function alertSatoslimTeam(
  input: { enabled: boolean; orderNumber: number | null; words: string },
  overrides: Partial<SatoslimAlertDeps> = {},
): Promise<SatoslimAlertOutcome> {
  const deps: SatoslimAlertDeps = { ...realDeps, ...overrides };
  try {
    const line = deps.line();
    if (!input.enabled || !deps.production() || !deps.token() || !line) return "off";
    if ((await deps.templateStatus(line)) !== "approved") return "not_approved";
    const sent = await deps.send({ message: satoslimAlertMessage(input.orderNumber, input.words), orderNumber: input.orderNumber, phoneNumberId: line.phoneNumberId, toWaId: SATOSLIM_TEAM_WA_ID });
    if (sent.ok) return "sent";
    logWarning("The Satoslim team alert was refused", { labels: { event: "satoslim_whatsapp_alert_refused", reason: sent.reason } });
    return "failed";
  } catch (error) {
    logWarning("The Satoslim team alert could not be sent", { error, labels: { event: "satoslim_whatsapp_alert_failed" } });
    return "failed";
  }
}
