import { logError, logInfo } from "@/lib/observability/log";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import {
  decideInboundStep,
  effectiveAutoReplies,
  outgoingMessage,
  pickConversation,
  replyVars,
  SATOSLIM_REPLY_EVENT,
  satoslimCandidateSenders,
  splitSatoslimDelivery,
  type SatoslimInbound,
} from "./rules";
import {
  loadOrderForMessage,
  loadSatoslimQuestions,
  loadSatoslimReplyOverrides,
  loadSatoslimSettings,
  routableConversationsFor,
  updateSatoslimConversation,
  type SatoslimConversationRow,
} from "./store";

/**
 * The buyer's side of the Satoslim chat, called from the WhatsApp webhook (app/api/webhooks/whatsapp/route.ts).
 *
 * 🔴 ONLY A BUYER THE BOT IS TALKING TO LEAVES THE RECRUITMENT PIPELINE. A message on the Recruitment line is taken
 * only when its sender has a Satoslim chat whose template went out in the last seven days (sent, open, or done — a
 * "thank you" after the end is answered once by the bot, never asked for a CV by recruitment). Everything else goes on
 * exactly as before. Both halves NEVER throw: a failure here must not cost the webhook its 200, because Meta then
 * redelivers or disables the webhook the whole line depends on.
 *
 * Each answer is saved the moment it arrives, before anything is sent back. A free-form reply after the buyer's 24-hour
 * window has closed is refused by Meta (`window_closed`) and simply not sent.
 */

/** Takes the bot's buyers' messages out of a delivery. The same payload object comes back when there were none. */
export async function takeSatoslimMessages(payload: unknown, now = new Date()): Promise<{ payload: unknown; taken: SatoslimInbound[] }> {
  try {
    const lineId = recruitmentInboxLine().phoneNumberId;
    const senders = satoslimCandidateSenders(payload, lineId);
    if (senders.length === 0) return { payload, taken: [] };
    const rows = await routableConversationsFor(senders, now);
    const buyers = new Set(rows.filter((row) => row.wa_id && pickConversation([row], now)).map((row) => row.wa_id!));
    return splitSatoslimDelivery(payload, lineId, buyers);
  } catch (error) {
    logError("Satoslim WhatsApp split failed; the delivery goes on untouched", { error, labels: { event: "satoslim_whatsapp_split_threw" } });
    return { payload, taken: [] };
  }
}

export type SatoslimInboundOutcome = { wamid: string; outcome: string };

async function handleOne(inbound: SatoslimInbound, now: Date): Promise<string> {
  const conversation: SatoslimConversationRow | null = pickConversation(await routableConversationsFor([inbound.waId], now), now);
  if (!conversation) return "no_conversation";

  const [settings, questions, overrides, order] = await Promise.all([
    loadSatoslimSettings(),
    loadSatoslimQuestions(),
    loadSatoslimReplyOverrides(),
    loadOrderForMessage(conversation.easy_orders_id),
  ]);

  const step = decideInboundStep(
    {
      answers: conversation.answers ?? {},
      buyerDecision: conversation.buyer_decision,
      currentQuestionKey: conversation.current_question_key,
      doneReplySent: Boolean(conversation.done_reply_sent_at),
      status: conversation.status,
    },
    inbound,
    { buttons: settings.buttons, questions, replies: effectiveAutoReplies(overrides, "ar"), repliesEn: effectiveAutoReplies(overrides, "en"), vars: replyVars(order) },
  );

  // The answer lands first: a send that fails, or a crash after it, must never cost the buyer what they said.
  const at = new Date().toISOString();
  await updateSatoslimConversation(conversation.id, {
    last_inbound_at: at,
    ...(step.patch.status ? { status: step.patch.status } : {}),
    ...(step.patch.current_question_key !== undefined ? { current_question_key: step.patch.current_question_key } : {}),
    ...(step.patch.answers ? { answers: step.patch.answers } : {}),
    ...(step.patch.buyer_decision ? { buyer_decision: step.patch.buyer_decision } : {}),
    ...(step.patch.done_reply_sent ? { done_reply_sent_at: at } : {}),
  });

  let sentAny = false;
  for (const outgoing of step.send) {
    const sent = await sendWhatsAppPayload({
      event: SATOSLIM_REPLY_EVENT,
      logContext: { detail: { satoslimOrder: order?.order_number ?? null, step: step.outcome }, inboundWamid: inbound.wamid },
      message: outgoingMessage(outgoing, settings.buttons),
      phoneNumberId: inbound.phoneNumberId,
      toWaId: inbound.waId,
    });
    if (!sent.ok) {
      // window_closed is expected after 24 hours of silence; anything else is logged by the sending door itself.
      await updateSatoslimConversation(conversation.id, { failure: [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300) });
      break;
    }
    sentAny = true;
  }
  if (sentAny) await updateSatoslimConversation(conversation.id, { last_outbound_at: new Date().toISOString() });
  return step.outcome;
}

/** Handles the taken messages one by one, in order. Never throws. */
export async function handleSatoslimInbound(messages: SatoslimInbound[], now = new Date()): Promise<SatoslimInboundOutcome[]> {
  const outcomes: SatoslimInboundOutcome[] = [];
  for (const inbound of messages) {
    try {
      outcomes.push({ outcome: `satoslim_${await handleOne(inbound, now)}`, wamid: inbound.wamid });
    } catch (error) {
      logError("Satoslim WhatsApp reply handling threw", { error, labels: { event: "satoslim_whatsapp_inbound_threw", wamid: inbound.wamid } });
      outcomes.push({ outcome: "satoslim_error", wamid: inbound.wamid });
    }
  }
  if (outcomes.length > 0) logInfo("Satoslim WhatsApp replies handled", { context: { outcomes }, labels: { event: "satoslim_whatsapp_inbound" } });
  return outcomes;
}
