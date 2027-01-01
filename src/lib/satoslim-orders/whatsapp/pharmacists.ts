// A pharmacist's chat on the Satoslim number (owner, 1 Jan 2027). Called from ./inbound.ts for the messages
// `pharmacistTakes` picks; the turn is saved before anything is sent, as for a buyer.
//
// 🔴 A PERSON ANSWERS WHAT THE PICTURES DO NOT. Nobody is named for it yet, so the Super Admin is told by Telegram, once a
// pharmacist in six hours, and the list stands on the Satoslim chats page.

import { isProductionRuntime, systemDeployment } from "@/config/system-settings";
import { resolveAdminTelegramChatIds } from "@/lib/email/admin-telegram-mirror";
import { sendTelegramNotification } from "@/lib/notifications/telegram";
import { logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";

import { decidePharmacistStep, pharmacistAlertDue, SATOSLIM_PHARMACISTS_REPLY_EVENT } from "./pharmacists-shape";
import { openPharmacist, pharmacistRow, readPharmacistsPrivate, savePharmacistTurn } from "./pharmacists-store";
import { keepOptOut } from "./reorder-chat";
import { wasHandled, withAskedAt, withHandled, type SatoslimInbound } from "./rules";

const SAVE_ATTEMPTS = 4;

/** Handles one message of a pharmacist. */
export async function handlePharmacist(inbound: SatoslimInbound, now: Date, tellAPerson: typeof tellTheOwner = tellTheOwner): Promise<string> {
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const row = await pharmacistRow(inbound.waId);
    const before = row?.answers ?? {};
    if (wasHandled(before, inbound.wamid)) return "duplicate";
    const step = decidePharmacistStep(row, inbound, { baseUrl: systemDeployment.productionUrl, closed: await readPharmacistsPrivate(), now });

    // 🔴 The stop is kept before the pharmacist is told it stopped.
    if (step.outcome === "opted_out") await keepOptOut(inbound);
    const at = new Date().toISOString();
    const alert = step.forAPerson && pharmacistAlertDue(before, now) ? step.forAPerson : null;
    const answers = { ...withHandled(withAskedAt(before, step.answers, at), inbound.wamid), ...(alert ? { alerted_at: at } : {}) };
    const patch = { answers, last_inbound_at: at, ...(step.agreed ? { agreed_at: at, agreed_how: "button" } : {}), ...(step.pharmacy ? { pharmacy: step.pharmacy } : {}) };
    // A press with no row is an answer to a message that was sent; words with no row opened the chat.
    const landed = row ? await savePharmacistTurn(row.wa_id, row.last_inbound_at, patch) : await openPharmacist(inbound.waId, inbound.replyId ? "written_to" : "wrote_first", answers, patch);
    if (!landed) continue;

    for (const message of step.send) {
      const sent = await sendWhatsAppPayload({
        event: SATOSLIM_PHARMACISTS_REPLY_EVENT,
        logContext: { detail: { step: step.outcome }, inboundWamid: inbound.wamid },
        message,
        phoneNumberId: inbound.phoneNumberId,
        toWaId: inbound.waId,
      });
      if (!sent.ok) break;
    }
    if (alert) await tellAPerson(alert);
    return `pharmacist_${step.outcome}`;
  }
  throw new Error("The Satoslim pharmacist's chat kept changing while this message was read; it was not saved.");
}

/** Tells the Super Admin that a pharmacist waits. Never the number. Never throws. */
async function tellTheOwner(words: string): Promise<void> {
  if (!isProductionRuntime()) return;
  try {
    for (const chatId of await resolveAdminTelegramChatIds()) {
      await sendTelegramNotification({ actionUrl: "/admin/satoslim/chats", chatId, keepParagraphs: true, message: words.slice(0, 300), title: "A pharmacist is waiting for an answer" });
    }
  } catch (error) {
    logWarning("The Super Admin could not be told about a pharmacist", { error, labels: { event: "satoslim_pharmacists_alert_failed" } });
  }
}
