// A pharmacist's chat on the Satoslim number (owner, 1 Jan 2027). Called from ./inbound.ts for the messages
// `pharmacistTakes` picks; the turn is saved before anything is sent, as for a buyer.
//
// 🔴 A PERSON ANSWERS WHAT THE PICTURES DO NOT (owner, 1 Jan 2027, naming both): A-9 the questions, from his own WhatsApp;
// OF-0001 the invoices. Each is rung by ./pharmacists-bell.ts, once a pharmacist in six hours.

import { systemDeployment } from "@/config/system-settings";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";

import { ringForPharmacist } from "./pharmacists-bell";
import { decidePharmacistStep, PHARMACIST_ALERTED, pharmacistAlertDue, SATOSLIM_PHARMACISTS_REPLY_EVENT } from "./pharmacists-shape";
import { openPharmacist, pharmacistRow, readPharmacistsPrivate, savePharmacistTurn } from "./pharmacists-store";
import { keepOptOut } from "./reorder-chat";
import { wasHandled, withAskedAt, withHandled, type SatoslimInbound } from "./rules";

const SAVE_ATTEMPTS = 4;

/** Handles one message of a pharmacist. */
export async function handlePharmacist(inbound: SatoslimInbound, now: Date, ring: typeof ringForPharmacist = ringForPharmacist): Promise<string> {
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const row = await pharmacistRow(inbound.waId);
    const before = row?.answers ?? {};
    if (wasHandled(before, inbound.wamid)) return "duplicate";
    const at = new Date().toISOString();
    const step = decidePharmacistStep(row, inbound, { baseUrl: systemDeployment.productionUrl, closed: await readPharmacistsPrivate(), now, stamp: at });

    // 🔴 The stop is kept before the pharmacist is told it stopped.
    if (step.outcome === "opted_out") await keepOptOut(inbound);
    const alert = step.forAPerson && pharmacistAlertDue(step.forAPerson, before, now) ? step.forAPerson : null;
    const answers = { ...withHandled(withAskedAt(before, step.answers, at), inbound.wamid), ...(alert ? { [PHARMACIST_ALERTED[alert]]: at } : {}) };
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
    if (alert) await ring(alert, inbound.wamid);
    return `pharmacist_${step.outcome}`;
  }
  throw new Error("The Satoslim pharmacist's chat kept changing while this message was read; it was not saved.");
}
