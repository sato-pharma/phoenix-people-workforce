import { hasAiApiKey } from "@/lib/ai/openai-client";
import { logError, logInfo } from "@/lib/observability/log";
import { sendWhatsAppPayload } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { alertSatoslimTeam } from "./alert";
import {
  alertDue,
  decideInboundStep,
  effectiveAutoReplies,
  outgoingMessage,
  pickConversation,
  replyIn,
  replyVars,
  SATOSLIM_REPLY_EVENT,
  satoslimCandidateSenders,
  splitSatoslimDelivery,
  wasHandled,
  withAskedAt,
  withHandled,
  withVoiceNote,
  type SatoslimConversationState,
  type SatoslimInbound,
  type SatoslimStepContext,
} from "./rules";
import { decideSmartStep, readSatoslimMessage, SATOSLIM_SMART_OUTCOMES, smartPlace, smartReadsLeft } from "./smart";
import { isSatoslimVoiceConfigured, isSatoslimVoiceNote, writeOutSatoslimVoice } from "./voice";
import {
  loadOrderForMessage,
  loadSatoslimReplyOverrides,
  loadSatoslimSettings,
  routableConversationsFor,
  saveSatoslimTurn,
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
 * A VOICE NOTE is written out (voice.ts) and then handled exactly like the same words typed. A buyer who needs a
 * person is given the team's number, and the team's line is alerted (alert.ts) — at most once per chat in six hours.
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

/** How many times one message is read again when another message of the same buyer was saved first. */
const SAVE_ATTEMPTS = 4;

/**
 * 🔴 TWO MESSAGES OF ONE BUYER CAN ARRIVE AS TWO DELIVERIES IN THE SAME SECOND. Each turn is saved only where the chat
 * has not moved since it was read (`saveSatoslimTurn`); the turn that lost reads the chat again and answers from where
 * it now stands, so neither answer, nor its handled mark, is overwritten by the other.
 */
async function handleOne(inbound: SatoslimInbound, now: Date): Promise<string> {
  // Kept across the attempts: a voice note is listened to once, and its own claim is not a duplicate.
  let heard: string | null | undefined;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const conversation: SatoslimConversationRow | null = pickConversation(await routableConversationsFor([inbound.waId], now), now);
    if (!conversation) return "no_conversation";

    const [settings, overrides, order] = await Promise.all([loadSatoslimSettings(), loadSatoslimReplyOverrides(), loadOrderForMessage(conversation.easy_orders_id)]);

    const before = conversation.answers ?? {};
    if (heard === undefined && wasHandled(before, inbound.wamid)) return "duplicate";
    let version = conversation.last_inbound_at;

    const state: SatoslimConversationState = {
      answers: before,
      buyerDecision: conversation.buyer_decision,
      currentQuestionKey: conversation.current_question_key,
      doneReplySent: Boolean(conversation.done_reply_sent_at),
      status: conversation.status,
    };
    const ctx: SatoslimStepContext = { buttons: settings.buttons, replies: effectiveAutoReplies(overrides), vars: replyVars(order) };

    // A voice note is listened to first, then read like typed words. The message is claimed BEFORE the listening: the
    // webhook is slow for these seconds, and a redelivery arriving meanwhile must find it already taken.
    if (heard === undefined && settings.smartReplies && isSatoslimVoiceNote(inbound) && smartReadsLeft(before) && isSatoslimVoiceConfigured()) {
      const claimedAt = new Date().toISOString();
      if (!(await saveSatoslimTurn(conversation.id, version, { answers: withHandled(before, inbound.wamid), last_inbound_at: claimedAt }))) continue;
      version = claimedAt;
      heard = await writeOutSatoslimVoice(inbound.mediaId, inbound.mediaMime);
    }
    let smartRead = heard !== undefined;
    const message: SatoslimInbound = heard ? { ...inbound, text: heard } : inbound;
    const byRules = decideInboundStep(state, message, ctx);

    // Only what the rules could not read reaches the AI, and only typed words: never a tap, never a wordless message.
    let step = byRules;
    if (settings.smartReplies && SATOSLIM_SMART_OUTCOMES.includes(byRules.outcome) && message.text && !message.replyId && smartReadsLeft(before) && hasAiApiKey(process.env, "satoslim_whatsapp")) {
      smartRead = true;
      const facts = ctx.replies.smart_facts;
      const reading = await readSatoslimMessage({
        approved: { delivery: replyIn(ctx, "team_contact"), medical: replyIn(ctx, "faq_doctor"), offers: replyIn(ctx, "faq_offers") },
        facts,
        message: message.text,
        order: { boxes: ctx.vars.units, number: ctx.vars.order, total: ctx.vars.total },
        where: smartPlace(state).where,
      });
      if (reading) step = decideSmartStep(state, message, reading, ctx, byRules, facts);
    }

    // The answer lands first: a send that fails, or a crash after it, must never cost the buyer what they said.
    const at = new Date().toISOString();
    // A question passed to the team is stamped with this turn's time, so one asked after "Answered" waits again.
    const handled = withHandled(withAskedAt(before, step.patch.answers ?? before, at), inbound.wamid);
    // What the bot heard in a voice note is kept, so the chats page shows the words in place of the recording.
    const answers = heard ? withVoiceNote(handled, inbound.wamid, heard) : handled;
    const saved = smartRead ? { ...answers, smart_reads: (typeof before.smart_reads === "number" ? before.smart_reads : 0) + 1 } : answers;
    const landed = await saveSatoslimTurn(conversation.id, version, {
      answers: saved,
      last_inbound_at: at,
      ...(step.patch.status ? { status: step.patch.status } : {}),
      ...(step.patch.current_question_key !== undefined ? { current_question_key: step.patch.current_question_key } : {}),
      ...(step.patch.buyer_decision ? { buyer_decision: step.patch.buyer_decision } : {}),
      ...(step.patch.done_reply_sent ? { done_reply_sent_at: at } : {}),
    });
    // The buyer's other message was saved first: nothing was written or sent here, so this one is read again.
    if (!landed) continue;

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

    // The team's line is told, once per chat in six hours, with the order number and the buyer's own words. The stamp
    // is written only where no newer message has been saved since this turn — it never overwrites that message's answers.
    if (step.outcome === "handed_over" && alertDue(before, now)) {
      const alerted = await alertSatoslimTeam({ enabled: settings.teamAlerts, orderNumber: order?.order_number ?? null, words: message.text ?? "" });
      if (alerted === "sent") await saveSatoslimTurn(conversation.id, at, { answers: { ...saved, alerted_at: new Date().toISOString() } });
    }
    return step.outcome;
  }
  throw new Error("The Satoslim chat kept changing while this message was read; it was not saved.");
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
