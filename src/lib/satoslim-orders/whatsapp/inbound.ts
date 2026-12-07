import { hasAiApiKey } from "@/lib/ai/openai-client";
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
  wasHandled,
  withHandled,
  type SatoslimConversationState,
  type SatoslimInbound,
  type SatoslimStepContext,
} from "./rules";
import { decideSmartStep, readSatoslimMessage, SATOSLIM_SMART_OUTCOMES, smartPlace, smartReadsLeft } from "./smart";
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
 * Where the rules cannot read a message — "not understood", or a free message after the chat ended — the smart layer
 * (smart.ts) asks AI what the buyer means, when its switch is on. It can only add to the rules: with no reading, the
 * rules' own reply goes. A message Meta delivers twice is answered once (`handled` on the chat).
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

  const before = conversation.answers ?? {};
  if (wasHandled(before, inbound.wamid)) return "duplicate";

  const state: SatoslimConversationState = {
    answers: before,
    buyerDecision: conversation.buyer_decision,
    currentQuestionKey: conversation.current_question_key,
    doneReplySent: Boolean(conversation.done_reply_sent_at),
    status: conversation.status,
  };
  const ctx: SatoslimStepContext = { buttons: settings.buttons, questions, replies: effectiveAutoReplies(overrides, "ar"), repliesEn: effectiveAutoReplies(overrides, "en"), vars: replyVars(order) };
  const byRules = decideInboundStep(state, inbound, ctx);

  // Only what the rules could not read reaches the AI, and only typed words: never a tap, never a wordless message.
  let step = byRules;
  let smartRead = false;
  if (settings.smartReplies && SATOSLIM_SMART_OUTCOMES.includes(byRules.outcome) && inbound.text && !inbound.replyId && smartReadsLeft(before) && hasAiApiKey()) {
    smartRead = true;
    const place = smartPlace(state, ctx);
    const facts = ctx.replies.smart_facts;
    const reading = await readSatoslimMessage({
      approved: { chronic: ctx.replies.faq_chronic, delivery: ctx.replies.faq_delivery, offers: ctx.replies.faq_offers, otherMedical: ctx.replies.faq_doctor, pregnancy: ctx.replies.faq_pregnancy },
      facts,
      language: before.language === "ar" || before.language === "en" ? before.language : null,
      message: inbound.text,
      options: place.options,
      order: { boxes: ctx.vars.units, number: ctx.vars.order, total: ctx.vars.total },
      where: place.where,
    });
    if (reading) step = decideSmartStep(state, inbound, reading, ctx, byRules, facts);
  }

  // The answer lands first: a send that fails, or a crash after it, must never cost the buyer what they said.
  const at = new Date().toISOString();
  const answers = withHandled(step.patch.answers ?? before, inbound.wamid);
  await updateSatoslimConversation(conversation.id, {
    answers: smartRead ? { ...answers, smart_reads: (typeof before.smart_reads === "number" ? before.smart_reads : 0) + 1 } : answers,
    last_inbound_at: at,
    ...(step.patch.status ? { status: step.patch.status } : {}),
    ...(step.patch.current_question_key !== undefined ? { current_question_key: step.patch.current_question_key } : {}),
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
