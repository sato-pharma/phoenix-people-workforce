import { isProductionRuntime } from "@/config/system-settings";
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import {
  claimOverDailyCap,
  orderSkipReason,
  SATOSLIM_SKIP_WORDS,
  SATOSLIM_TEMPLATE_EVENT,
  satoslimTemplateMessage,
  sendsTodayToNumber,
  startGateRefusal,
  waIdFromPhone,
  type SatoslimAnswers,
  type SatoslimOrderForMessage,
  type SatoslimSettings,
} from "./rules";
import { isPhoenixReplacementOrder } from "./easy-orders-plan";
import { claimSatoslimConversation, loadSatoslimSettings, recentClaimsToNumber, satoslimReplacementClaims, updateSatoslimConversation } from "./store";

/**
 * Greeting the buyers of the orders the order sync just found. Called by /api/cron/satoslim-orders-sync after the sync.
 *
 * 🔴 OFF UNTIL HE SAYS, BY FOUR LOCKS THAT NEED NO MERGE: the switch on /admin/satoslim/whatsapp (default OFF),
 * production only (`isProductionRuntime`), a WhatsApp token and the Recruitment line's number id, and Meta having
 * approved the template. `dryRun` reads and counts, passes no lock, writes nothing and sends nothing.
 *
 * 🔴 CLAIM BEFORE SEND. The conversation row is inserted first (unique on the order); a run that loses the race sends
 * nothing, so an order is never greeted twice. 🔴 NO TEST SEND IS EVER FIRED — the tests reach the pure rules only.
 * 🔴 AN ORDER PHOENIX MADE IS NEVER GREETED: the order that replaces one whose buyer picked an offer on WhatsApp
 * (easy-orders-writes.ts) is claimed as skipped — that buyer already answered.
 */

export type SatoslimStartResult = {
  outcome: "dry_run" | "off" | "ran";
  because: string | null;
  orders: number;
  sent: number;
  failed: number;
  skipped: number;
  alreadyClaimed: number;
};

type Line = { phoneNumberId: string; businessAccountId: string };

export type SatoslimStartDeps = {
  now: () => Date;
  production: () => boolean;
  settings: () => Promise<SatoslimSettings>;
  token: () => string | null;
  line: () => Line | null;
  templateStatus: (line: Line, settings: SatoslimSettings) => Promise<TemplateApprovalStatus>;
  claimsToNumber: (waId: string, now: Date) => Promise<Array<{ id?: string; status: string; created_at: string; answers?: SatoslimAnswers | null }>>;
  /** Every recent chat with a replacement made or in flight, whatever its number (store.ts). */
  replacementClaims: (now: Date) => Promise<Array<{ answers?: SatoslimAnswers | null }>>;
  claim: typeof claimSatoslimConversation;
  update: typeof updateSatoslimConversation;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimStartDeps = {
  claim: claimSatoslimConversation,
  claimsToNumber: recentClaimsToNumber,
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  now: () => new Date(),
  production: isProductionRuntime,
  replacementClaims: satoslimReplacementClaims,
  send: ({ message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({
      event: SATOSLIM_TEMPLATE_EVENT,
      logContext: { detail: { satoslimOrder: orderNumber } },
      message,
      phoneNumberId,
      toWaId,
    }),
  settings: loadSatoslimSettings,
  templateStatus: (line, settings) => readTemplateStatus(line.businessAccountId, settings.templateName, settings.templateLanguage),
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
  update: updateSatoslimConversation,
};

function empty(outcome: SatoslimStartResult["outcome"], because: string | null, orders: number): SatoslimStartResult {
  return { alreadyClaimed: 0, because, failed: 0, orders, outcome, sent: 0, skipped: 0 };
}

const TEMPLATE_REFUSALS: Record<Exclude<TemplateApprovalStatus, "approved"> | "unreadable", string> = {
  // 🔴 A read that failed is said as one (19 Dec 2026 audit: it used to read "Meta has not approved the template yet").
  unreadable: "Meta could not be asked whether the template is approved; the orders wait for the next run.",
  missing: "Meta has no template by that name and language on the Recruitment line's account — submit it from the Satoslim WhatsApp page.",
  pending: "Meta has not approved the template yet.",
  rejected: "Meta rejected (or paused) the template — reword it and submit it again.",
};

/** The chat's end state, asked twice; a second failure is logged as an error, because the chat now waits as claimed. */
async function saveTwice(deps: SatoslimStartDeps, id: string, patch: Parameters<SatoslimStartDeps["update"]>[1]): Promise<void> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await deps.update(id, patch);
      return;
    } catch (error) {
      if (attempt === 2) logError("A Satoslim chat could not be saved after its confirmation; it stays claimed", { error, labels: { event: "satoslim_whatsapp_claim_stuck" } });
    }
  }
}

export async function startSatoslimConfirmations(
  freshOrders: SatoslimOrderForMessage[],
  options: { dryRun?: boolean; deps?: Partial<SatoslimStartDeps> } = {},
): Promise<SatoslimStartResult> {
  const deps: SatoslimStartDeps = { ...realDeps, ...options.deps };
  if (options.dryRun) return { ...empty("dry_run", null, freshOrders.length), skipped: freshOrders.filter((order) => !waIdFromPhone(order.customer_phone)).length };
  if (freshOrders.length === 0) return empty("ran", null, 0);

  const settings = await deps.settings();
  const line = deps.line();
  const locked = startGateRefusal({ enabled: settings.enabled, hasLine: Boolean(line), hasToken: Boolean(deps.token()), production: deps.production() });
  if (locked || !line) return empty("off", locked ?? "The Recruitment line is not set.", freshOrders.length);

  const now = deps.now();
  // Read once a run: a replacement can arrive on a number with no chat of its own (the agency changed the phone).
  const replacementsAnywhere = (await deps.replacementClaims(now)).map((chat) => ({ ...chat, otherNumber: true }));
  const result = empty("ran", null, freshOrders.length);
  const sentThisRun = new Map<string, number>();
  let templateChecked = false;

  for (const order of freshOrders) {
    const waId = waIdFromPhone(order.customer_phone);
    const chatsOfNumber = waId ? await deps.claimsToNumber(waId, now) : [];
    const priorToday = sendsTodayToNumber(chatsOfNumber, now);
    const skip = isPhoenixReplacementOrder(order, [...chatsOfNumber, ...replacementsAnywhere]) ? "replacement" : orderSkipReason(order, { now, sentTodayToNumber: priorToday + (waId ? (sentThisRun.get(waId) ?? 0) : 0) });
    if (skip) {
      // Recorded so the page can say why this buyer got nothing; the insert is also the claim, so a later run never
      // greets the order late.
      const claimed = await deps.claim({ easyOrdersId: order.easy_orders_id, failure: SATOSLIM_SKIP_WORDS[skip], status: "skipped", waId });
      if (claimed) result.skipped += 1;
      else result.alreadyClaimed += 1;
      continue;
    }

    // Meta is asked once per run, and only when there is someone to greet.
    if (!templateChecked) {
      const status = await deps.templateStatus(line, settings).catch((error: unknown) => {
        logWarning("The Satoslim template's status could not be read", { error, labels: { event: "satoslim_whatsapp_template_status_failed" } });
        return "unreadable" as const;
      });
      if (status !== "approved") return { ...result, because: TEMPLATE_REFUSALS[status], outcome: "off" };
      templateChecked = true;
    }

    const id = await deps.claim({ easyOrdersId: order.easy_orders_id, status: "claimed", waId });
    if (!id) {
      result.alreadyClaimed += 1;
      continue;
    }
    // 🔴 The cap again, now that the claim is in: a run that overlapped this one may have claimed the same number.
    const afterClaim = await deps.claimsToNumber(waId!, now).catch(() => null);
    if (afterClaim && claimOverDailyCap(afterClaim, id, now)) {
      result.skipped += 1;
      await saveTwice(deps, id, { failure: SATOSLIM_SKIP_WORDS.daily_cap, status: "skipped" });
      continue;
    }
    sentThisRun.set(waId!, (sentThisRun.get(waId!) ?? 0) + 1);
    // 🔴 A chat is never left "claimed" (19 Dec 2026 audit): a claimed chat routes no reply, so a send that threw, or
    // a save that failed once after the send, must still end the chat "sent" or "failed".
    const sent = await deps
      .send({ message: satoslimTemplateMessage(settings, order), orderNumber: order.order_number, phoneNumberId: line.phoneNumberId, toWaId: waId! })
      .catch((error: unknown): WhatsAppSendResult => ({ detail: `the send threw: ${error instanceof Error ? error.message : String(error)}`, ok: false, reason: "failed" }));
    const at = new Date().toISOString();
    if (sent.ok) {
      result.sent += 1;
      await saveTwice(deps, id, { current_question_key: null, last_outbound_at: at, status: "sent", template_sent_at: at });
    } else {
      result.failed += 1;
      const failure = [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300);
      await saveTwice(deps, id, { failure, status: "failed" });
      logWarning("A Satoslim order confirmation was refused", { labels: { event: "satoslim_whatsapp_template_refused", reason: sent.reason } });
    }
  }

  logInfo("Satoslim order confirmations ran", {
    context: { alreadyClaimed: result.alreadyClaimed, failed: result.failed, orders: result.orders, sent: result.sent, skipped: result.skipped },
    labels: { event: "satoslim_whatsapp_start_run" },
  });
  return result;
}
