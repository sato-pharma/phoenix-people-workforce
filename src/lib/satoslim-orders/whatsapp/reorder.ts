// The two paid messages' run, called every hour by /api/cron/satoslim-reorder-reminder: the reorder reminder (owner, 31 Dec
// 2026), then the message to earlier buyers (1 Jan 2027). Who is due and what is said: ./reorder-shape.ts and
// ./earlier-shape.ts. Modelled on the reminder to a silent buyer (./reminder.ts).
//
// 🔴 EACH IS OFF UNTIL HE SWITCHES IT ON, AND BEHIND EVERY LOCK THE FIRST MESSAGE HAS: its own switch (default OFF), the bot's
// main switch, production only, a WhatsApp token and the line, 10:00 to 21:00 Cairo, and Meta having approved the template.
//
// 🔴 CLAIM BEFORE SEND. The order's row is written first; a run that loses that race sends nothing, and a message Meta
// refuses is never sent again.
//
// 🔴 THE ORDER CONFIRMATIONS COME FIRST. The line may start 250 chats in 24 hours, so neither goes once 150 are started,
// counted by the same reader as the WhatsApp number warning; and neither goes while Meta calls the number anything but
// healthy. A count or an answer that cannot be read sends nothing. The two share one daily cap, and the reminder goes first.
// 🔴 NO TEST SEND IS EVER FIRED — the tests reach this with every door injected.

import { isProductionRuntime } from "@/config/system-settings";
import { logError, logInfo, logWarning } from "@/lib/observability/log";
import { sendWhatsAppPayload, type WhatsAppSendResult } from "@/lib/recruitment/inbound/whatsapp-interactive";
import { readTemplateStatus, type TemplateApprovalStatus } from "@/lib/whatsapp-inbox/graph";
import { recruitmentInboxLine, whatsAppApprovalsLine } from "@/lib/whatsapp-inbox/lines";
import { peopleMessagedSince, readWhatsAppNumber } from "@/lib/whatsapp-inbox/number-warning";

import { earlierHealthStop, earlierMessage, earlierRefusal, SATOSLIM_EARLIER_EVENT, SATOSLIM_EARLIER_TEMPLATE } from "./earlier-shape";
import { earlierCandidates, type EarlierCandidate } from "./earlier-store";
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
import { buyerWords, claimReorderReminder, noteReorderRefusal, reorderCandidates, reorderRemindersToday, type PaidMessageKind, type ReorderCandidate } from "./reorder-store";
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
  templateStatus: (line: Line, template: { name: string; language: string }) => Promise<TemplateApprovalStatus>;
  /** Meta calls the number's quality high and lets it send as usual. */
  lineHealthy: (line: Line) => Promise<boolean>;
  sentToday: (now: Date) => Promise<number>;
  /** Different people sent a message outside an open chat in the last 24 hours, on the lines that share the limit. */
  startedChats: (now: Date) => Promise<number>;
  candidates: (range: { from: Date; until: Date }, now: Date) => Promise<ReorderCandidate[]>;
  earlier: (now: Date) => Promise<EarlierCandidate[]>;
  words: (waId: string) => Promise<string[]>;
  claim: typeof claimReorderReminder;
  refused: typeof noteReorderRefusal;
  send: (input: { toWaId: string; phoneNumberId: string; message: Record<string, unknown> & { type: string }; orderNumber: number; event: string }) => Promise<WhatsAppSendResult>;
};

const realDeps: SatoslimReorderDeps = {
  candidates: reorderCandidates,
  claim: claimReorderReminder,
  earlier: async (now) => (await earlierCandidates(now)).first,
  line: () => {
    const line = recruitmentInboxLine();
    return line.phoneNumberId && line.businessAccountId ? { businessAccountId: line.businessAccountId, phoneNumberId: line.phoneNumberId } : null;
  },
  lineHealthy: async (line) => {
    const reading = await readWhatsAppNumber(line.phoneNumberId, process.env.WHATSAPP_ACCESS_TOKEN?.trim() ?? "");
    return reading?.quality === "high" && reading.sending === "normal";
  },
  now: () => new Date(),
  production: isProductionRuntime,
  refused: noteReorderRefusal,
  send: ({ event, message, orderNumber, phoneNumberId, toWaId }) =>
    sendWhatsAppPayload({ event, logContext: { detail: { satoslimOrder: orderNumber } }, message, phoneNumberId, toWaId }),
  sentToday: reorderRemindersToday,
  settings: loadSatoslimSettings,
  startedChats: (now) => {
    const approvals = whatsAppApprovalsLine();
    return peopleMessagedSince([recruitmentInboxLine().phoneNumberId, ...(approvals ? [approvals.phoneNumberId] : [])], new Date(now.getTime() - DAY_MS));
  },
  templateStatus: (line, template) => readTemplateStatus(line.businessAccountId, template.name, template.language),
  token: () => process.env.WHATSAPP_ACCESS_TOKEN?.trim() || null,
  words: buyerWords,
};

const nothing = (outcome: SatoslimReorderResult["outcome"], because: string | null, due = 0): SatoslimReorderResult => ({ alreadyClaimed: 0, because, due, failed: 0, heldBack: 0, outcome, sent: 0 });

const TEMPLATE_REFUSALS: Record<Exclude<TemplateApprovalStatus, "approved">, (what: string) => string> = {
  missing: (what) => `Meta has no ${what} yet.`,
  pending: (what) => `Meta has not approved the ${what} yet.`,
  rejected: (what) => `Meta rejected (or paused) the ${what}.`,
};

/** One buyer either message may go to: already judged, and `message` null when there is nothing to offer. */
type Receiver = { easyOrdersId: string; orderNumber: number; waId: string; message: (Record<string, unknown> & { type: string }) | null };

type PaidMessage = {
  kind: PaidMessageKind;
  /** As the page and the log call it. */
  what: string;
  event: string;
  template: { name: string; language: string };
  on: (settings: SatoslimSettings) => boolean;
  /** Everybody it may go to now, first in line first. */
  receivers: (deps: SatoslimReorderDeps, now: Date) => Promise<Receiver[]>;
  /** Why the buyer's own words, read once more before the send, hold it back. */
  stop: (texts: string[]) => string | null;
};

const REMINDER: PaidMessage = {
  event: SATOSLIM_REORDER_EVENT,
  kind: "reminder",
  on: (settings) => settings.reorderEnabled,
  receivers: async (deps, now) =>
    (await deps.candidates({ from: new Date(now.getTime() - SATOSLIM_REORDER_LATE_MS), until: now }, now))
      .filter((candidate) => reorderRefusal(candidate.facts, now) === null)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .map(({ easyOrdersId, firstName, orderNumber, waId }) => ({ easyOrdersId, message: reorderMessage(firstName), orderNumber, waId: waId! })),
  stop: healthStop,
  template: SATOSLIM_REORDER_TEMPLATE,
  what: "reorder reminder",
};

const EARLIER: PaidMessage = {
  event: SATOSLIM_EARLIER_EVENT,
  kind: "earlier",
  on: (settings) => settings.earlierEnabled,
  receivers: async (deps, now) =>
    (await deps.earlier(now))
      .filter((candidate) => earlierRefusal(candidate.facts, now) === null)
      .map(({ easyOrdersId, facts, firstName, orderNumber, waId }) => ({ easyOrdersId, message: earlierMessage(firstName, facts.boxes), orderNumber, waId: waId! })),
  stop: earlierHealthStop,
  template: SATOSLIM_EARLIER_TEMPLATE,
  what: "message to earlier buyers",
};

type RunOptions = { deps?: Partial<SatoslimReorderDeps> };

export const sendSatoslimReorderReminders = (options: RunOptions = {}): Promise<SatoslimReorderResult> => sendPaid(REMINDER, { ...realDeps, ...options.deps });

/** Called after the reminder's run, so it takes only what that one left of the day's cap. */
export const sendSatoslimEarlierMessages = (options: RunOptions = {}): Promise<SatoslimReorderResult> => sendPaid(EARLIER, { ...realDeps, ...options.deps });

async function sendPaid(paid: PaidMessage, deps: SatoslimReorderDeps): Promise<SatoslimReorderResult> {
  const settings = await deps.settings();
  if (!paid.on(settings)) return nothing("off", `The ${paid.what}'s switch on the Satoslim WhatsApp page is off.`);
  const line = deps.line();
  const locked = startGateRefusal({ enabled: settings.enabled, hasLine: Boolean(line), hasToken: Boolean(deps.token()), production: deps.production() });
  if (locked || !line) return nothing("off", locked ?? "The Recruitment line is not set.");
  const now = deps.now();
  if (!reminderHour(now)) return nothing("off", "These messages go out between 10:00 and 21:00 Cairo only.");

  const [sentToday, startedChats] = await Promise.all([deps.sentToday(now), deps.startedChats(now)]);
  const room = reorderRoom({ cap: settings.reorderDailyCap, sentToday, startedChats });
  if (room === 0) return nothing("ran", sentToday >= settings.reorderDailyCap ? "Today's limit is reached." : "The line has started its share of chats for today; the order confirmations come first.");

  const due = await paid.receivers(deps, now);
  if (due.length === 0) return nothing("ran", null);

  // Meta is asked once per run, and only when there is someone to write to.
  const [status, healthy] = await Promise.all([deps.templateStatus(line, paid.template).catch(() => "pending" as const), deps.lineHealthy(line).catch(() => false)]);
  if (status !== "approved") return nothing("off", TEMPLATE_REFUSALS[status](paid.what), due.length);
  if (!healthy) return nothing("off", "Meta does not call the number healthy now, and the order confirmations need it.", due.length);

  const result = nothing("ran", null, due.length);
  const messaged = new Set<string>();
  for (const { easyOrdersId, message, orderNumber, waId } of due) {
    if (result.sent + result.failed >= room) break;
    if (!message || messaged.has(waId)) continue;
    // 🔴 The last look: everything the buyer ever wrote on this line. Unread words send nothing, and claim nothing.
    const stop = await deps.words(waId).then(paid.stop, (error: unknown) => {
      logError("A Satoslim buyer's messages could not be read, so no paid message goes to them this hour", { error, labels: { event: "satoslim_reorder_words_unread" } });
      return "unread" as const;
    });
    if (stop) {
      result.heldBack += 1;
      continue;
    }
    if (!(await deps.claim({ at: new Date().toISOString(), easyOrdersId, kind: paid.kind, waId }))) {
      result.alreadyClaimed += 1;
      continue;
    }
    messaged.add(waId);
    const sent = await deps
      .send({ event: paid.event, message, orderNumber, phoneNumberId: line.phoneNumberId, toWaId: waId })
      .catch((error: unknown): WhatsAppSendResult => ({ detail: `the send threw: ${error instanceof Error ? error.message : String(error)}`, ok: false, reason: "failed" }));
    if (sent.ok) {
      result.sent += 1;
      continue;
    }
    result.failed += 1;
    logWarning(`A Satoslim ${paid.what} was refused`, { labels: { event: "satoslim_reorder_reminder_refused", reason: sent.reason } });
    await deps.refused(easyOrdersId, [sent.reason, sent.detail].filter(Boolean).join(": ").slice(0, 300));
  }

  logInfo(`The Satoslim ${paid.what} ran`, {
    context: { alreadyClaimed: result.alreadyClaimed, due: result.due, failed: result.failed, heldBack: result.heldBack, kind: paid.kind, sent: result.sent },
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
