// The reorder reminder's run (owner, 31 Dec 2026), called every hour by /api/cron/satoslim-reorder-reminder. Who is due and
// what is said: ./reorder-shape.ts. Modelled on the reminder to a silent buyer (./reminder.ts).
//
// 🔴 OFF UNTIL HE SWITCHES IT ON, AND BEHIND EVERY LOCK THE FIRST MESSAGE HAS: its own switch (default OFF), the bot's main
// switch, production only, a WhatsApp token and the line, 10:00 to 21:00 Cairo, and Meta having approved the template.
//
// 🔴 CLAIM BEFORE SEND. The order's row is written first; a run that loses that race sends nothing, and a reminder Meta
// refuses is never sent again.
//
// 🔴 THE ORDER CONFIRMATIONS COME FIRST. The line may start 250 chats in 24 hours, so reminders stop once 150 are started,
// counted by the same reader as the WhatsApp number warning; a count that cannot be read sends nothing.
// 🔴 NO TEST SEND IS EVER FIRED — the tests reach this with every door injected.

import { isProductionRuntime } from "@/config/system-settings";
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine, whatsAppApprovalsLine } from "@/lib/whatsapp-inbox/lines";
import { peopleMessagedSince } from "@/lib/whatsapp-inbox/number-warning";

import {
  healthStop,
  reorderForecast,
  reorderMessage,
  reorderRefusal,
  reorderRoom,
  SATOSLIM_REORDER_EVENT,
  SATOSLIM_REORDER_LATE_MS,
  SATOSLIM_REORDER_TEMPLATE,
} from "./reorder-shape";
import { buyerWords, claimReorderReminder, noteReorderRefusal, reorderCandidates, reorderRemindersToday, type ReorderCandidate } from "./reorder-store";
import { reminderHour, startGateRefusal, type SatoslimSettings } from "./rules";
import { loadSatoslimSettings } from "./store";

const DAY_MS = 24 * 60 * 60 * 1000;

export type SatoslimReorderResult = { outcome: "off" | "ran"; because: string | null; due: number; sent: number; failed: number; alreadyClaimed: number; heldBack: number };

type Line = { phoneNumberId: string; businessAccountId: string };

export type SatoslimReorderDeps = {
  now: () => Date;
  production: () => boolean;
  settings: () => Promise<SatoslimSettings>;
  token: () => string | null;
  line: () => Line | null;
  templateStatus: (line: Line) => Promise<TemplateApprovalStatus>;
  sentToday: (now: Date) => Promise<number>;
  /** Different people sent a message outside an open chat in the last 24 hours, on the lines that share the limit. */
  startedChats: (now: Date) => Promise<number>;
  candidates: (range: { from: Date; until: Date }, now: Date) => Promise<ReorderCandidate[]>;
  words: (waId: string) => Promise<string[]>;
  claim: typeof claimReorderReminder;
  refused: typeof noteReorderRefusal;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimReorderDeps = {
  candidates: reorderCandidates,
  claim: claimReorderReminder,
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  now: () => new Date(),
  production: isProductionRuntime,
  refused: noteReorderRefusal,
  send: ({ message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({ event: SATOSLIM_REORDER_EVENT, logContext: { detail: { satoslimOrder: orderNumber } }, message, phoneNumberId, toWaId }),
  sentToday: reorderRemindersToday,
  settings: loadSatoslimSettings,
  startedChats: (now) => {
    const approvals = whatsAppApprovalsLine();
    return peopleMessagedSince([recruitmentInboxLine().phoneNumberId, ...(approvals ? [approvals.phoneNumberId] : [])], new Date(now.getTime() - DAY_MS));
  },
  templateStatus: (line) => readTemplateStatus(line.businessAccountId, SATOSLIM_REORDER_TEMPLATE.name, SATOSLIM_REORDER_TEMPLATE.language),
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
  words: buyerWords,
};

const nothing = (outcome: SatoslimReorderResult["outcome"], because: string | null, due = 0): SatoslimReorderResult => ({ alreadyClaimed: 0, because, due, failed: 0, heldBack: 0, outcome, sent: 0 });

const TEMPLATE_REFUSALS: Record<Exclude<TemplateApprovalStatus, "approved">, string> = {
  missing: "Meta has no reorder reminder yet.",
  pending: "Meta has not approved the reorder reminder yet.",
  rejected: "Meta rejected (or paused) the reorder reminder.",
};

export async function sendSatoslimReorderReminders(options: { deps?: Partial<SatoslimReorderDeps> } = {}): Promise<SatoslimReorderResult> {
  const deps: SatoslimReorderDeps = { ...realDeps, ...options.deps };
  const settings = await deps.settings();
  if (!settings.reorderEnabled) return nothing("off", "The reorder reminder's switch on the Satoslim WhatsApp page is off.");
  const line = deps.line();
  const locked = startGateRefusal({ enabled: settings.enabled, hasLine: Boolean(line), hasToken: Boolean(deps.token()), production: deps.production() });
  if (locked || !line) return nothing("off", locked ?? "The Recruitment line is not set.");
  const now = deps.now();
  if (!reminderHour(now)) return nothing("off", "Reminders go out between 10:00 and 21:00 Cairo only.");

  const [sentToday, startedChats] = await Promise.all([deps.sentToday(now), deps.startedChats(now)]);
  const room = reorderRoom({ cap: settings.reorderDailyCap, sentToday, startedChats });
  if (room === 0) return nothing("ran", sentToday >= settings.reorderDailyCap ? "Today's limit is reached." : "The line has started its share of chats for today; the order confirmations come first.");

  const due = (await deps.candidates({ from: new Date(now.getTime() - SATOSLIM_REORDER_LATE_MS), until: now }, now))
    .filter((candidate) => reorderRefusal(candidate.facts, now) === null)
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  if (due.length === 0) return nothing("ran", null);

  // Meta is asked once per run, and only when there is someone to remind.
  const status = await deps.templateStatus(line).catch(() => "pending" as const);
  if (status !== "approved") return nothing("off", TEMPLATE_REFUSALS[status], due.length);

  const result = nothing("ran", null, due.length);
  const messaged = new Set<string>();
  for (const candidate of due) {
    if (result.sent + result.failed >= room) break;
    const waId = candidate.waId!;
    if (messaged.has(waId)) continue;
    // 🔴 The last look: everything the buyer ever wrote on this line. Unread words send nothing, and claim nothing.
    const stop = await deps.words(waId).then(healthStop, (error: unknown) => {
      logError("A Satoslim buyer's messages could not be read, so no reorder reminder goes to them this hour", { error, labels: { event: "satoslim_reorder_words_unread" } });
      return "unread" as const;
    });
    if (stop) {
      result.heldBack += 1;
      continue;
    }
    if (!(await deps.claim({ at: new Date().toISOString(), easyOrdersId: candidate.easyOrdersId, waId }))) {
      result.alreadyClaimed += 1;
      continue;
    }
    messaged.add(waId);
    const sent = await deps
      .send({ message: reorderMessage(candidate.firstName), orderNumber: candidate.orderNumber, phoneNumberId: line.phoneNumberId, toWaId: waId })
      .catch((error: unknown): WhatsAppSendResult => ({ detail: `the send threw: ${error instanceof Error ? error.message : String(error)}`, ok: false, reason: "failed" }));
    if (sent.ok) {
      result.sent += 1;
      continue;
    }
    result.failed += 1;
    logWarning("A Satoslim reorder reminder was refused", { labels: { event: "satoslim_reorder_reminder_refused", reason: sent.reason } });
    await deps.refused(candidate.easyOrdersId, [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300));
  }

  logInfo("Satoslim reorder reminders ran", {
    context: { alreadyClaimed: result.alreadyClaimed, due: result.due, failed: result.failed, heldBack: result.heldBack, sent: result.sent },
    labels: { event: "satoslim_reorder_reminder_run" },
  });
  return result;
}

/**
 * How many of the buyers who have confirmed so far would be messaged in the next 30 days, and what it costs, whatever the
 * switches say. What a buyer wrote is judged by what their chat keeps: the last look at their whole inbox is the run's.
 */
export async function readSatoslimReorderForecast(cap: number, now = new Date()): Promise<{ buyers: number; costUsd: number }> {
  const range = { from: new Date(now.getTime() - SATOSLIM_REORDER_LATE_MS), until: new Date(now.getTime() + 30 * DAY_MS) };
  const times = (await reorderCandidates(range, now)).flatMap((candidate) => {
    const refusal = reorderRefusal(candidate.facts, now);
    return refusal === null || refusal === "not_due_yet" ? [candidate.dueAt.getTime()] : [];
  });
  return reorderForecast(times, cap, now);
}
