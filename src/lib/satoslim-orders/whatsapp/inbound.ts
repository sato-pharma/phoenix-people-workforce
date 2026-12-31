import { randomBytes } from "node:crypto";

import { hasAiApiKey } from "@/lib/ai/openai-client";
import { logError, logInfo } from "@/lib/observability/log";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { addressFormFlowId, addressFormToken, addressFormTokenIn, heldAddressForm } from "./address-form";
import { decideAddressForm } from "./address-form-answer";
import { alertSatoslimTeam } from "./alert";
import { handleReorderReply, keepOptOut } from "./reorder-chat";
import { asksToStopMessages, isReorderTap, toldNotToTake } from "./reorder-shape";
import { reorderRemindersTo } from "./reorder-store";
import {
  alertDue,
  decideInboundStep,
  effectiveAutoReplies,
  isRoutableConversation,
  pickConversation,
  reaskOutgoing,
  replyIn,
  replyVars,
  satoslimCandidateSenders,
  splitSatoslimDelivery,
  wasHandled,
  withAskedAt,
  withHandled,
  withVoiceNote,
  type SatoslimConversationState,
  type SatoslimInbound,
  type SatoslimStep,
  type SatoslimStepContext,
} from "./rules";
import { sendSatoslimReplies } from "./send-replies";
import { decideSmartStep, readSatoslimMessage, SATOSLIM_SMART_OUTCOMES, smartPlace, smartReadsLeft } from "./smart";
import { isSatoslimVoiceConfigured, isSatoslimVoiceNote, writeOutSatoslimVoice } from "./voice";
import {
  loadOrderForMessage,
  loadSatoslimReplyOverrides,
  loadSatoslimSettings,
  routableConversationsFor,
  saveSatoslimTurn,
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
 * THE ADDRESS FORM (address-form.ts) comes back as a message of its own: it is read against the chat its token names and
 * never by the rules for words. AN ANSWER TO THE REORDER REMINDER (reorder.ts) arrives weeks after its order's chat, so
 * whoever got one in the last seven days is taken here too, and is answered by reorder-chat.ts.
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
    const tapped = new Set(satoslimCandidateSenders(payload, lineId, isReorderTap));
    const [rows, reminded] = await Promise.all([routableConversationsFor(senders, now), reorderRemindersTo(senders, now, tapped)]);
    const buyers = new Set([...rows.filter((row) => row.wa_id && pickConversation([row], now)).map((row) => row.wa_id!), ...reminded.keys()]);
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
  if (inbound.formResponse) return handleAddressForm(inbound, inbound.formResponse, now);
  const tapped = isReorderTap(inbound);
  const reminder = (await reorderRemindersTo([inbound.waId], now, new Set(tapped ? [inbound.waId] : []))).get(inbound.waId) ?? null;
  // Kept across the attempts: a voice note is listened to once, and its own claim is not a duplicate.
  let heard: string | null | undefined;
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const conversation: SatoslimConversationRow | null = pickConversation(await routableConversationsFor([inbound.waId], now), now);
    // The reorder reminder's own buttons, or whatever a buyer writes after it, unless a newer order is being confirmed.
    if (reminder && (tapped || !conversation || Date.parse(reminder.sentAt) > Date.parse(conversation.template_sent_at ?? ""))) return handleReorderReply(inbound, reminder, now);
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
    const flowId = addressFormFlowId(settings);
    const ctx: SatoslimStepContext = {
      addressForm: flowId ? { at: new Date().toISOString(), flowId, token: addressFormToken(randomBytes(24).toString("base64url")) } : null,
      buttons: settings.buttons,
      replies: effectiveAutoReplies(overrides),
      vars: replyVars(order),
    };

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
    const byRules = (await stopMessages(state, message, inbound, ctx)) ?? decideInboundStep(state, message, ctx);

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
    // The reorder reminder counts from the confirmation, and never goes to a buyer told "do not take it".
    const next = {
      ...(step.patch.answers ?? before),
      ...(step.patch.buyer_decision === "confirmed" && conversation.buyer_decision !== "confirmed" ? { confirmed_at: at } : {}),
      ...(toldNotToTake(step.send, ctx) ? { told_not_to_take: true } : {}),
    };
    const handled = withHandled(withAskedAt(before, next, at), inbound.wamid);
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

    await sendSatoslimReplies({ buttons: settings.buttons, chatId: conversation.id, inbound, orderNumber: order?.order_number ?? null, send: step.send, step: step.outcome });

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

/**
 * "بلاش رسايل" in an ordinary chat: the number gets no reminder again, and the chat's own question is asked once more.
 * While the order still waits for an answer a bare "وقف" is left to the rules: it may mean the order. Null = not that, or
 * it could not be kept, and then the buyer is not told that it was.
 */
async function stopMessages(state: SatoslimConversationState, message: SatoslimInbound, inbound: SatoslimInbound, ctx: SatoslimStepContext): Promise<SatoslimStep | null> {
  if (!asksToStopMessages(message, state.status === "done")) return null;
  try {
    await keepOptOut(inbound);
  } catch (error) {
    logError("A Satoslim buyer's stop could not be kept", { error, labels: { event: "satoslim_whatsapp_opt_out_failed" } });
    return null;
  }
  return { outcome: "opted_out", patch: state.status === "sent" ? { status: "open" } : {}, send: [{ kind: "text", text: replyIn(ctx, "reorder_stopped") }, ...reaskOutgoing(state, ctx)] };
}

/**
 * A filled-in address form. 🔴 What is in it is never logged: only the outcome's name is. A form that names no chat of
 * this very number, or that decideAddressForm ignores, writes nothing at all.
 */
async function handleAddressForm(inbound: SatoslimInbound, responseJson: string, now: Date): Promise<string> {
  const token = addressFormTokenIn(responseJson);
  if (!token) return "form_ignored";
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const chat = (await routableConversationsFor([inbound.waId], now)).find((row) => heldAddressForm(row.answers)?.token === token && isRoutableConversation(row, now));
    if (!chat) return "form_ignored";
    const [settings, overrides, order] = await Promise.all([loadSatoslimSettings(), loadSatoslimReplyOverrides(), loadOrderForMessage(chat.easy_orders_id)]);
    const ctx: SatoslimStepContext = { buttons: settings.buttons, replies: effectiveAutoReplies(overrides), vars: replyVars(order) };
    const before = chat.answers ?? {};
    const state: SatoslimConversationState = { answers: before, buyerDecision: chat.buyer_decision, currentQuestionKey: chat.current_question_key, doneReplySent: Boolean(chat.done_reply_sent_at), status: chat.status };
    if (wasHandled(before, inbound.wamid)) return "duplicate";
    const at = new Date().toISOString();
    const step = decideAddressForm(state, { at, responseJson, token }, ctx);
    if (step.outcome === "form_ignored") return step.outcome;
    const { answers, buyer_decision, current_question_key, status } = step.patch;
    // Taken once: of two deliveries in the same second, the one that lost reads the chat again and finds it answered.
    const landed = await saveSatoslimTurn(chat.id, chat.last_inbound_at, {
      ...(buyer_decision ? { buyer_decision } : {}),
      ...(current_question_key !== undefined ? { current_question_key } : {}),
      ...(status ? { status } : {}),
      answers: withHandled(answers ?? before, inbound.wamid),
      last_inbound_at: at,
    });
    if (!landed) continue;
    await sendSatoslimReplies({ buttons: settings.buttons, chatId: chat.id, inbound, orderNumber: order?.order_number ?? null, send: step.send, step: step.outcome });
    return step.outcome;
  }
  throw new Error("The Satoslim chat kept changing while its address form was read; it was not saved.");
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
