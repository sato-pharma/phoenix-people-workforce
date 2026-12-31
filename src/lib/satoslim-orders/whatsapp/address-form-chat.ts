// The Satoslim address page's server half: which chat a page belongs to, and one answer taken into it.
//
// 🔴 WHAT THE BUYER WROTE IS NEVER LOGGED, and neither is the token: only the outcome's name is. A page that belongs to no
// chat, or that addressPageStanding calls closed, writes nothing at all.

import { logError, logInfo } from "@/lib/observability/log";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { SATOSLIM_ADDRESS_TOKEN } from "./address-form";
import { addressPageStanding, decideAddressForm, type SatoslimAddressFields } from "./address-form-answer";
import { effectiveAutoReplies, replyVars, type SatoslimConversationState, type SatoslimStepContext } from "./rules";
import { sendSatoslimReplies } from "./send-replies";
import { loadOrderForMessage, loadSatoslimReplyOverrides, loadSatoslimSettings, satoslimChatByAddressToken, saveSatoslimTurn, type SatoslimConversationRow } from "./store";

/** How many times an answer is read again when the buyer wrote in the chat in the same moment. */
const SAVE_ATTEMPTS = 4;

export type SatoslimAddressPageState = "form" | "done" | "closed";

function stateOf(chat: SatoslimConversationRow): SatoslimConversationState {
  return { answers: chat.answers ?? {}, buyerDecision: chat.buyer_decision, currentQuestionKey: chat.current_question_key, doneReplySent: Boolean(chat.done_reply_sent_at), status: chat.status };
}

/** What the page shows. Turning the switch off closes the pages already sent. Throws when the database cannot be read. */
export async function openSatoslimAddressPage(token: string, now = new Date()): Promise<SatoslimAddressPageState> {
  if (!SATOSLIM_ADDRESS_TOKEN.test(token)) return "closed";
  const chat = await satoslimChatByAddressToken(token);
  if (!chat) return "closed";
  const standing = addressPageStanding(stateOf(chat), token, now.toISOString());
  return standing === "form" && !(await loadSatoslimSettings()).addressFormEnabled ? "closed" : standing;
}

/** One answer from the page: saved first, then thanked for in the chat. "form" = a needed part is missing. */
export async function takeSatoslimAddress(token: string, fields: SatoslimAddressFields, now = new Date()): Promise<SatoslimAddressPageState> {
  if (!SATOSLIM_ADDRESS_TOKEN.test(token)) return "closed";
  for (let attempt = 1; attempt <= SAVE_ATTEMPTS; attempt += 1) {
    const chat = await satoslimChatByAddressToken(token);
    if (!chat) return "closed";
    const [settings, overrides, order] = await Promise.all([loadSatoslimSettings(), loadSatoslimReplyOverrides(), loadOrderForMessage(chat.easy_orders_id)]);
    const ctx: SatoslimStepContext = { buttons: settings.buttons, replies: effectiveAutoReplies(overrides), vars: replyVars(order) };
    const at = now.toISOString();
    const step = decideAddressForm(stateOf(chat), { at, fields, token }, ctx);
    if (step.outcome === "form_answered") return "done";
    if (!settings.addressFormEnabled) return "closed";
    if (step.outcome !== "address_corrected") return step.outcome === "form_closed" ? "closed" : "form";
    const { answers, buyer_decision, current_question_key, status } = step.patch;
    // Taken once: of two presses in the same second, the one that lost reads the chat again and finds it answered.
    const landed = await saveSatoslimTurn(chat.id, chat.last_inbound_at, {
      ...(buyer_decision ? { buyer_decision } : {}),
      ...(current_question_key !== undefined ? { current_question_key } : {}),
      ...(status ? { status } : {}),
      ...(answers ? { answers } : {}),
      last_inbound_at: new Date().toISOString(),
    });
    if (!landed) continue;
    logInfo("Satoslim address page answered", { labels: { event: "satoslim_address_page", outcome: step.outcome } });
    // The address is saved by now, so a thank-you that cannot go never turns the page into an error.
    if (chat.wa_id) {
      await sendSatoslimReplies({
        buttons: settings.buttons,
        chatId: chat.id,
        inbound: { phoneNumberId: recruitmentInboxLine().phoneNumberId, waId: chat.wa_id, wamid: null },
        orderNumber: order?.order_number ?? null,
        send: step.send,
        step: step.outcome,
      }).catch((error: unknown) => logError("The thanks for a Satoslim address could not be sent; the address is saved", { error, labels: { event: "satoslim_address_page_thanks_failed" } }));
    }
    return "done";
  }
  throw new Error("The Satoslim chat kept changing while its address was read; it was not saved.");
}
