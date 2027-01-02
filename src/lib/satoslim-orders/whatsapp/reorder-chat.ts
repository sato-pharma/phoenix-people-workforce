// What the bot does with an answer to the reorder reminder (./reorder.ts), which arrives weeks after its order's chat.
//
// 🔴 THE OLD ORDER IS NEVER TOUCHED. No decision, offer or change is written on it, so nothing reaches Easy Orders: an
// offer picked here is a NEW order, which the team makes. The chat of the old order only keeps the words, is marked "Needs
// a person", and the team's line is told, as for any buyer who needs a person.
//
// An earlier buyer (./earlier-shape.ts) is answered the same way. Their order is older than the bot, so the chat is made when
// they first answer, and the store's link opens at the boxes they were offered.
//
// Fixed rules alone, no AI reading. A health question gets the owner's approved answers, as everywhere else.

import { logError } from "@/lib/observability/log";

import { alertSatoslimTeam } from "./alert";
import { readEasyOrdersRecord } from "./easy-orders-plan";
import { earlierOffer } from "./earlier-shape";
import { openEarlierChat } from "./earlier-store";
import { recordSatoslimOptOut, type SentReorderReminder } from "./reorder-store";
import { asksToStopMessages, reorderLink, SATOSLIM_REORDER_PAYLOADS, toldNotToTake } from "./reorder-shape";
import {
  alertDue,
  answerAsk,
  answersAfterAsk,
  askOutcome,
  effectiveAutoReplies,
  formatEgp,
  isWordlessMessage,
  keepLast,
  normaliseArabic,
  offerName,
  parseAsk,
  parseBuyerDecision,
  parseOfferChoice,
  replyIn,
  replyVars,
  typedAnswer,
  wasHandled,
  withAskedAt,
  withHandled,
  type SatoslimAnswers,
  type SatoslimInbound,
  type SatoslimOutgoing,
  type SatoslimStepContext,
} from "./rules";
import { sendSatoslimReplies } from "./send-replies";
import { loadOrderForMessage, loadSatoslimConversationOfOrder, loadSatoslimReplyOverrides, loadSatoslimSettings, saveSatoslimTurn } from "./store";

type ReorderNotes = { offers_shown?: boolean; handed?: boolean };

export type ReorderStep = {
  outcome: "opted_out" | "offers_sent" | "handed_over" | "faq_answered" | "not_text" | "kept";
  answers: SatoslimAnswers;
  send: SatoslimOutgoing[];
  /** What the team's line is told when the buyer is handed over. */
  forTheTeam?: string;
};

const THANKS = new Set(["شكرا", "متشكر", "متشكره", "تسلم", "تسلمي", "تسلمو", "ميرسي", "thanks", "thank", "thx"]);

/**
 * One answer to the reorder reminder: the answers to keep on the old order's chat, and what to send. `boxes` is what that
 * order shipped, for the store's link. Pure.
 */
export function decideReorderStep(before: SatoslimAnswers, inbound: Pick<SatoslimInbound, "replyId" | "text">, ctx: SatoslimStepContext, boxes: number | null): ReorderStep {
  const notes = (before.reorder ?? {}) as ReorderNotes;
  const text = (key: Parameters<typeof replyIn>[1], extra?: Parameters<typeof replyIn>[2]): SatoslimOutgoing => ({ kind: "text", text: replyIn(ctx, key, extra) });
  if (asksToStopMessages(inbound, true)) return { answers: before, outcome: "opted_out", send: [text("reorder_stopped")] };
  if (isWordlessMessage(inbound)) return { answers: before, outcome: "not_text", send: [text("not_text")] };

  const offers = (): ReorderStep => ({ answers: { ...before, reorder: { ...notes, offers_shown: true } }, outcome: "offers_sent", send: answerAsk("offers", inbound, ctx) });
  if (inbound.replyId === SATOSLIM_REORDER_PAYLOADS.again) {
    // The link is a message of its own: inside a list message WhatsApp may show an address as plain words.
    const listed = offers();
    return { ...listed, send: [...listed.send, { kind: "text", text: `${replyIn(ctx, "reorder_link")}\n${reorderLink(boxes)}` }] };
  }

  const offer = parseOfferChoice(inbound, { offersShown: notes.offers_shown === true });
  if (offer) {
    const words = `طلب جديد: ${offerName(offer)} بـ ${formatEgp(offer.price)} جنيه`;
    return {
      answers: { ...before, needs_human: keepLast(before.needs_human, words, 5), reorder: { ...notes, handed: true } },
      forTheTeam: words,
      outcome: "handed_over",
      send: [text("reorder_chosen", { offer: offerName(offer), price: formatEgp(offer.price) })],
    };
  }

  const said = typedAnswer(inbound);
  const ask = parseAsk(inbound);
  if (ask === "offers") return offers();
  if (ask) {
    const outcome = askOutcome(ask) === "handed_over" ? "handed_over" : "faq_answered";
    return { answers: answersAfterAsk(ask, before, said) ?? before, forTheTeam: said ?? undefined, outcome, send: answerAsk(ask, inbound, ctx) };
  }
  // "تمام", "اه" to "a new order?" is a yes: the offers. A thank you or a "no" is left in peace.
  const decision = parseBuyerDecision(inbound, ctx.buttons);
  if (decision === "confirmed") return offers();
  if (!said || decision === "cancel" || normaliseArabic(said).split(" ").some((word) => THANKS.has(word))) return { answers: before, outcome: "kept", send: [] };

  // Anything else is for a person. The buyer is told so once; what they write after it only joins the list.
  const answers = { ...before, needs_human: keepLast(before.needs_human, said, 5), reorder: { ...notes, handed: true } };
  if (notes.handed) return { answers, outcome: "kept", send: [] };
  return { answers, forTheTeam: said, outcome: "handed_over", send: [{ kind: "text", text: `${replyIn(ctx, "handoff")}\n\n${replyIn(ctx, "team_contact")}` }] };
}

const SAVE_ATTEMPTS = 4;

/** Handles one answer to the reorder reminder. The turn is saved before anything is sent, as in inbound.ts. */
export async function handleReorderReply(inbound: SatoslimInbound, reminder: SentReorderReminder, now: Date): Promise<string> {
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const chat = await loadSatoslimConversationOfOrder(reminder.easyOrdersId);
    if (!chat && reminder.kind === "earlier") {
      await openEarlierChat(reminder, inbound.waId);
      continue;
    }
    if (!chat) return "no_conversation";
    const before = chat.answers ?? {};
    if (wasHandled(before, inbound.wamid)) return "duplicate";
    const [settings, overrides, order] = await Promise.all([loadSatoslimSettings(), loadSatoslimReplyOverrides(), loadOrderForMessage(chat.easy_orders_id)]);
    const ctx: SatoslimStepContext = { buttons: settings.buttons, replies: effectiveAutoReplies(overrides), vars: replyVars(order) };
    // Phoenix's replacement of the order, when there is one, is the order that shipped.
    const { replacement } = readEasyOrdersRecord(before);
    const shipped = replacement && !replacement.undone ? replacement.boxes : (order?.units ?? null);
    const step = decideReorderStep(before, inbound, ctx, reminder.kind === "earlier" && shipped ? (earlierOffer(shipped)?.boxes ?? shipped) : shipped);

    // 🔴 The stop is kept before the buyer is told it stopped.
    if (step.outcome === "opted_out") await keepOptOut(inbound);
    const at = new Date().toISOString();
    const told = toldNotToTake(step.send, ctx) ? { ...step.answers, told_not_to_take: true } : step.answers;
    const saved = withHandled(withAskedAt(before, told, at), inbound.wamid);
    if (!(await saveSatoslimTurn(chat.id, chat.last_inbound_at, { answers: saved, last_inbound_at: at }))) continue;

    const orderNumber = order?.order_number ?? null;
    await sendSatoslimReplies({ buttons: settings.buttons, chatId: chat.id, inbound, orderNumber, send: step.send, step: `reorder_${step.outcome}` });
    if (step.outcome === "handed_over" && alertDue(before, now)) {
      const alerted = await alertSatoslimTeam({ enabled: settings.teamAlerts, orderNumber, words: step.forTheTeam ?? "" });
      if (alerted === "sent") await saveSatoslimTurn(chat.id, at, { answers: { ...saved, alerted_at: new Date().toISOString() } });
    }
    return `reorder_${step.outcome}`;
  }
  throw new Error("The Satoslim chat kept changing while the answer to its reorder reminder was read; it was not saved.");
}

/** Keeps a number's stop, asked twice. Throws when it could not be kept: the buyer is then not told that it was. */
export async function keepOptOut(inbound: Pick<SatoslimInbound, "replyId" | "waId">): Promise<void> {
  const how = inbound.replyId ? "button" : "typed";
  try {
    await recordSatoslimOptOut(inbound.waId, how);
  } catch (error) {
    logError("A Satoslim buyer's stop could not be kept; asking the database again", { error, labels: { event: "satoslim_whatsapp_opt_out_retry" } });
    await recordSatoslimOptOut(inbound.waId, how);
  }
}
