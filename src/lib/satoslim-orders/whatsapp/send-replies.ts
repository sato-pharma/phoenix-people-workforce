import { logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";

import { outgoingMessage, SATOSLIM_REPLY_EVENT, type SatoslimButtonLabels, type SatoslimInbound, type SatoslimOutgoing } from "./rules";
import { updateSatoslimConversation } from "./store";

/**
 * Sends what one turn of a Satoslim chat answers, in order, after the turn has been saved. A refused message ends the
 * turn and is kept on the chat (`window_closed` is expected after 24 hours of silence; anything else is logged by the
 * sending door itself). 🔴 A refused address button is not a refused turn: the buyer is asked to type instead.
 */
export async function sendSatoslimReplies(input: {
  chatId: string;
  /** Who is answered, on which line, and the message it answers: none for the address page. */
  inbound: Pick<SatoslimInbound, "phoneNumberId" | "waId"> & { wamid: string | null };
  orderNumber: number | null;
  step: string;
  send: readonly SatoslimOutgoing[];
  buttons: SatoslimButtonLabels;
}): Promise<void> {
  const { inbound } = input;
  const sendOne = (outgoing: SatoslimOutgoing) =>
    sendWhatsAppPayload({
      event: SATOSLIM_REPLY_EVENT,
      logContext: { detail: { satoslimOrder: input.orderNumber, step: input.step }, inboundWamid: inbound.wamid },
      message: outgoingMessage(outgoing, input.buttons),
      phoneNumberId: inbound.phoneNumberId,
      toWaId: inbound.waId,
    });
  let sentAny = false;
  for (const outgoing of input.send) {
    let sent = await sendOne(outgoing);
    if (!sent.ok && sent.reason !== "window_closed" && outgoing.kind === "address_form") {
      logWarning("The Satoslim address button was refused; the buyer is asked to type", { labels: { event: "satoslim_whatsapp_address_form_refused", reason: sent.reason } });
      if (outgoing.fallback === null) continue;
      sent = await sendOne({ kind: "text", text: outgoing.fallback });
    }
    if (!sent.ok) {
      await updateSatoslimConversation(input.chatId, { failure: [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300) });
      break;
    }
    sentAny = true;
  }
  if (sentAny) await updateSatoslimConversation(input.chatId, { last_outbound_at: new Date().toISOString() });
}
