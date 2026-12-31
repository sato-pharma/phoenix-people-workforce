// Satoslim order-confirmation bot — ONE reminder to a buyer who never answered the first message (owner, 7 Dec 2026:
// "Reminder to silent buyers"). Called by /api/cron/satoslim-orders-sync after the confirmations.
//
// 🔴 OFF UNTIL HE SWITCHES IT ON, AND BEHIND EVERY LOCK THE FIRST MESSAGE HAS: its own switch on the Satoslim WhatsApp
// page (default OFF), the bot's main switch, production only, a WhatsApp token and the line, and Meta having approved
// the reminder template. It goes between 10:00 and 21:00 Cairo only, three to twenty hours after the first message,
// once per order for ever.
//
// 🔴 CLAIM BEFORE SEND. `reminder_sent_at` is stamped first, on a row where it is still empty; a run that loses that
// race sends nothing, so nobody is reminded twice. A reminder Meta refuses is NOT retried — the stamp stays.
// The reminder carries the first message's own three buttons, so a tap on it is read by the same rules.
// 🔴 NO TEST SEND IS EVER FIRED — the tests reach this with every door injected.

import { isProductionRuntime } from "@/config/system-settings";
import { logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine } from "@/lib/whatsapp-inbox/lines";

import {
  reminderDue,
  reminderHour,
  SATOSLIM_REMINDER_EVENT,
  SATOSLIM_REMINDER_TEMPLATE,
  satoslimReminderMessage,
  startGateRefusal,
  type SatoslimOrderForMessage,
  type SatoslimSettings,
} from "./rules";
import { satoslimOptOutsIfKept } from "./reorder-store";
import { claimSatoslimReminder, loadOrderForMessage, loadSatoslimSettings, silentSatoslimConversations, updateSatoslimConversation, type SatoslimConversationRow } from "./store";

/** The most reminders one run sends; the next run, two minutes later, takes the rest. */
export const SATOSLIM_REMINDERS_PER_RUN = 20;

export type SatoslimReminderResult = { outcome: "off" | "ran"; because: string | null; due: number; sent: number; failed: number; alreadyClaimed: number };

type Line = { phoneNumberId: string; businessAccountId: string };

export type SatoslimReminderDeps = {
  now: () => Date;
  production: () => boolean;
  settings: () => Promise<SatoslimSettings>;
  token: () => string | null;
  line: () => Line | null;
  templateStatus: (line: Line) => Promise<TemplateApprovalStatus>;
  silent: (now: Date) => Promise<SatoslimConversationRow[]>;
  /** Of these numbers, the ones that asked for no more reminders. */
  optedOut: (waIds: string[]) => Promise<Set<string>>;
  claim: (id: string, at: string) => Promise<boolean>;
  order: (easyOrdersId: string) => Promise<SatoslimOrderForMessage | null>;
  update: typeof updateSatoslimConversation;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimReminderDeps = {
  claim: claimSatoslimReminder,
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  now: () => new Date(),
  optedOut: satoslimOptOutsIfKept,
  order: loadOrderForMessage,
  production: isProductionRuntime,
  send: ({ message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({ event: SATOSLIM_REMINDER_EVENT, logContext: { detail: { satoslimOrder: orderNumber } }, message, phoneNumberId, toWaId }),
  settings: loadSatoslimSettings,
  silent: silentSatoslimConversations,
  templateStatus: (line) => readTemplateStatus(line.businessAccountId, SATOSLIM_REMINDER_TEMPLATE.name, SATOSLIM_REMINDER_TEMPLATE.language),
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
  update: updateSatoslimConversation,
};

const off = (because: string): SatoslimReminderResult => ({ alreadyClaimed: 0, because, due: 0, failed: 0, outcome: "off", sent: 0 });

const TEMPLATE_REFUSALS: Record<Exclude<TemplateApprovalStatus, "approved">, string> = {
  missing: "Meta has no reminder template yet.",
  pending: "Meta has not approved the reminder template yet.",
  rejected: "Meta rejected (or paused) the reminder template.",
};

export async function remindSilentSatoslimBuyers(options: { deps?: Partial<SatoslimReminderDeps> } = {}): Promise<SatoslimReminderResult> {
  const deps: SatoslimReminderDeps = { ...realDeps, ...options.deps };
  const settings = await deps.settings();
  if (!settings.reminderEnabled) return off("The reminder's switch on the Satoslim WhatsApp page is off.");
  const line = deps.line();
  const locked = startGateRefusal({ enabled: settings.enabled, hasLine: Boolean(line), hasToken: Boolean(deps.token()), production: deps.production() });
  if (locked || !line) return off(locked ?? "The Recruitment line is not set.");
  const now = deps.now();
  if (!reminderHour(now)) return off("Reminders go out between 10:00 and 21:00 Cairo only.");

  const silent = (await deps.silent(now)).filter((row) => row.wa_id && reminderDue(row, now));
  // 🔴 "Stop these messages" (reorder-shape.ts) stops this reminder too. Unread, nobody is reminded in this run.
  const optedOut = silent.length > 0 ? await deps.optedOut(silent.map((row) => row.wa_id!)) : new Set<string>();
  const due = silent.filter((row) => !optedOut.has(row.wa_id!));
  const result: SatoslimReminderResult = { alreadyClaimed: 0, because: null, due: due.length, failed: 0, outcome: "ran", sent: 0 };
  if (due.length === 0) return result;

  // Meta is asked once per run, and only when there is someone to remind.
  const status = await deps.templateStatus(line).catch(() => "pending" as const);
  if (status !== "approved") return { ...result, because: TEMPLATE_REFUSALS[status], outcome: "off" };

  // 🔴 The run's limit counts the chats whose order was read, never the chats merely looked at. An order that no
  // longer loads is passed over without using a place: cut to the limit first, twenty of them filled every run and
  // held back the reminder of every buyer after them.
  let taken = 0;
  for (const row of due) {
    if (taken >= SATOSLIM_REMINDERS_PER_RUN) break;
    const order = await deps.order(row.easy_orders_id);
    if (!order) continue;
    taken += 1;
    const at = new Date().toISOString();
    if (!(await deps.claim(row.id, at))) {
      result.alreadyClaimed += 1;
      continue;
    }
    const sent = await deps.send({ message: satoslimReminderMessage(order), orderNumber: order.order_number, phoneNumberId: line.phoneNumberId, toWaId: row.wa_id! });
    if (sent.ok) {
      result.sent += 1;
      await deps.update(row.id, { last_outbound_at: at });
    } else {
      result.failed += 1;
      await deps.update(row.id, { failure: `Reminder: ${[sent.reason, sent.detail].filter(Boolean).join(": ")}`.slice(0, 300) });
      logWarning("A Satoslim order reminder was refused", { labels: { event: "satoslim_whatsapp_reminder_refused", reason: sent.reason } });
    }
  }

  logInfo("Satoslim order reminders ran", {
    context: { alreadyClaimed: result.alreadyClaimed, due: result.due, failed: result.failed, sent: result.sent },
    labels: { event: "satoslim_whatsapp_reminder_run" },
  });
  return result;
}
