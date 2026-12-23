// Satoslim order-confirmation bot — the buyer's SECOND phone (23 Dec 2026). Rules: ./second-phone-shape.ts. Called by
// /api/cron/satoslim-orders-sync right after the refused confirmations are marked (whatsapp/delivery.ts), so a buyer
// whose first number cannot take WhatsApp is tried on the other number they typed about four minutes after ordering,
// and before the note asking the store's team to phone them is written.
//
// 🔴 BEHIND EVERY LOCK THE FIRST MESSAGE HAS: the bot's switch, production only, a WhatsApp token and the line. It
// sends the first message's own approved template, to a number the buyer typed on that same order, once per order for
// ever, never to an order older than two hours, and never past the daily cap of the second number.
//
// 🔴 CLAIM BEFORE SEND. The chat is moved onto the second number and back to "claimed" in one conditional write (still
// refused, still silent); a run that loses that race sends nothing. A chat is never left "claimed": a send Meta
// refuses at once puts it back on the first number as it was, with the look recorded, so it is not tried again.
// 🔴 NO TEST SEND IS EVER FIRED — the tests reach this with every door injected.

import { isProductionRuntime } from "@/config/system-settings";
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import { easyOrdersApiKey, fetchOrderByNumber, type FetchOrderResult } from "../easy-orders-client";
import { SATOSLIM_TEMPLATE_EVENT, SATOSLIM_TEMPLATES_PER_DAY, satoslimTemplateMessage, sendsTodayToNumber, startGateRefusal, type SatoslimAnswers, type SatoslimSettings } from "./rules";
import { secondPhoneDue, secondPhoneWaId, withSecondPhone, type SatoslimSecondPhoneOutcome } from "./second-phone-shape";
import {
  claimSatoslimSecondPhone,
  loadSatoslimSettings,
  recentClaimsToNumber,
  satoslimChatsForSecondPhone,
  saveSatoslimTurn,
  updateSatoslimConversation,
  type SatoslimChatForSecondPhone,
} from "./store";

/** The most chats one run reads from the store for a second phone; the next run, two minutes later, takes the rest. */
export const SATOSLIM_SECOND_PHONES_PER_RUN = 3;

/** No new chat is started after this long: the sync route's whole run has 60 seconds, and this is its last step. */
export const SATOSLIM_SECOND_PHONE_TIME_MS = 15_000;

export type SatoslimSecondPhoneResult = {
  outcome: "off" | "ran";
  because: string | null;
  /** The chats whose order was read from the store this run. */
  looked: number;
  sent: number;
  /** No second phone to try: none typed, not a mobile, the first one again, the daily cap, or the order gone. */
  nothingToTry: number;
  /** Meta refused the send to the second phone at once. */
  refused: number;
  /** The store could not be read; the next run looks again. */
  unread: number;
};

export type SatoslimSecondPhoneDeps = {
  now: () => Date;
  clock: () => number;
  production: () => boolean;
  settings: () => Promise<SatoslimSettings>;
  token: () => string | null;
  line: () => { phoneNumberId: string } | null;
  apiKey: () => string | null;
  chats: (now: Date) => Promise<SatoslimChatForSecondPhone[]>;
  fetchOrder: (apiKey: string, orderNumber: number) => Promise<FetchOrderResult>;
  claimsToNumber: (waId: string, now: Date) => Promise<Array<{ status: string; created_at: string }>>;
  /** Records a look that sent nothing, only where the buyer is still silent. */
  record: (id: string, answers: SatoslimAnswers) => Promise<boolean>;
  claim: typeof claimSatoslimSecondPhone;
  update: typeof updateSatoslimConversation;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimSecondPhoneDeps = {
  apiKey: easyOrdersApiKey,
  chats: satoslimChatsForSecondPhone,
  claim: claimSatoslimSecondPhone,
  claimsToNumber: recentClaimsToNumber,
  clock: () => Date.now(),
  fetchOrder: fetchOrderByNumber,
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId ? { phoneNumberId: line.phoneNumberId } : null;
  },
  now: () => new Date(),
  production: isProductionRuntime,
  record: (id, answers) => saveSatoslimTurn(id, null, { answers }),
  send: ({ message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({ event: SATOSLIM_TEMPLATE_EVENT, logContext: { detail: { satoslimOrder: orderNumber, secondPhone: true } }, message, phoneNumberId, toWaId }),
  settings: loadSatoslimSettings,
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
  update: updateSatoslimConversation,
};

const off = (because: string): SatoslimSecondPhoneResult => ({ because, looked: 0, nothingToTry: 0, outcome: "off", refused: 0, sent: 0, unread: 0 });

/** The chat's end state, asked twice; a second failure is logged as an error, because the chat now waits as claimed. */
async function saveTwice(deps: SatoslimSecondPhoneDeps, id: string, patch: Parameters<SatoslimSecondPhoneDeps["update"]>[1]): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await deps.update(id, patch);
      return;
    } catch (error) {
      if (attempt === 2) logError("A Satoslim chat could not be saved after its second-phone confirmation; it stays claimed", { error, labels: { event: "satoslim_whatsapp_second_phone_claim_stuck" } });
    }
  }
}

export async function sendSatoslimToSecondPhones(options: { deps?: Partial<SatoslimSecondPhoneDeps> } = {}): Promise<SatoslimSecondPhoneResult> {
  const deps: SatoslimSecondPhoneDeps = { ...realDeps, ...options.deps };
  const settings = await deps.settings();
  const line = deps.line();
  const locked = startGateRefusal({ enabled: settings.enabled, hasLine: Boolean(line), hasToken: Boolean(deps.token()), production: deps.production() });
  if (locked || !line) return off(locked ?? "The Recruitment line is not set.");
  const apiKey = deps.apiKey();
  if (!apiKey) return off("Easy Orders is not connected on this server (no key).");

  const now = deps.now();
  const started = deps.clock();
  const due = (await deps.chats(now)).filter(({ chat, order }) => secondPhoneDue(chat, order, now)).slice(0, SATOSLIM_SECOND_PHONES_PER_RUN);
  const result: SatoslimSecondPhoneResult = { because: null, looked: 0, nothingToTry: 0, outcome: "ran", refused: 0, sent: 0, unread: 0 };

  for (const { chat, order } of due) {
    if (deps.clock() - started > SATOSLIM_SECOND_PHONE_TIME_MS) break;
    const fetched = await deps.fetchOrder(apiKey, order.order_number);
    // The store's minute is spent: this chat and the rest wait for the next run, unrecorded.
    if (fetched.kind === "rate-limited") {
      result.unread += 1;
      break;
    }
    if (fetched.kind === "failed") {
      result.unread += 1;
      logWarning("A Satoslim order could not be read for its second phone", { context: { status: fetched.status }, labels: { event: "satoslim_whatsapp_second_phone_read_failed" } });
      continue;
    }
    result.looked += 1;
    const at = new Date().toISOString();
    const look = (outcome: SatoslimSecondPhoneOutcome): SatoslimAnswers => withSecondPhone(chat.answers, { at, first: chat.wa_id, outcome });
    const nothing = async (outcome: SatoslimSecondPhoneOutcome) => {
      result.nothingToTry += 1;
      await deps.record(chat.id, look(outcome)).catch((error: unknown) => {
        logWarning("A Satoslim second-phone look could not be recorded; the store is asked again next run", { error, labels: { event: "satoslim_whatsapp_second_phone_record_failed" } });
        return false;
      });
    };

    if (fetched.kind === "missing") {
      await nothing("gone");
      continue;
    }
    const second = secondPhoneWaId(fetched.order.phone_alt, chat.wa_id);
    if (!second) {
      await nothing("none");
      continue;
    }
    // 🔴 The daily cap is the second number's own: a buyer with several orders is never sent a fourth confirmation.
    const sentToday = sendsTodayToNumber(await deps.claimsToNumber(second, now), now);
    if (sentToday >= SATOSLIM_TEMPLATES_PER_DAY) {
      await nothing("cap");
      continue;
    }

    if (!(await deps.claim(chat.id, { answers: look("sent"), waId: second }))) continue;
    const sent = await deps
      .send({ message: satoslimTemplateMessage(settings, { ...order, customer_phone: `+${second}` }), orderNumber: order.order_number, phoneNumberId: line.phoneNumberId, toWaId: second })
      .catch((error: unknown): WhatsAppSendResult => ({ detail: `the send threw: ${error instanceof Error ? error.message : String(error)}`, ok: false, reason: "failed" }));
    const sentAt = new Date().toISOString();
    if (sent.ok) {
      result.sent += 1;
      await saveTwice(deps, chat.id, { current_question_key: null, failure: null, last_outbound_at: sentAt, status: "sent", template_sent_at: sentAt });
    } else {
      // Back on the first number exactly as it was, so the note asking the store's team to phone the buyer still goes.
      result.refused += 1;
      await saveTwice(deps, chat.id, { answers: look("refused"), failure: chat.failure, status: "failed", wa_id: chat.wa_id });
      logWarning("A Satoslim confirmation to the buyer's second phone was refused", { labels: { event: "satoslim_whatsapp_second_phone_refused", reason: sent.reason } });
    }
  }

  if (result.looked > 0 || result.unread > 0) {
    logInfo("Satoslim second phones ran", { context: { ...result }, labels: { event: "satoslim_whatsapp_second_phone_run" } });
  }
  return result;
}
