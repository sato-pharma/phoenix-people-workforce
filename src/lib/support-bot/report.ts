// Phoenix Support — the weekly report (Phase 3: "the most common problems, solved against handed over,
// the most confusing screens, and the refusal rate against the 47% above").
//
// ONE message a week to the owner, in his own chat with the bot (else the bell, the notification bot and
// the phone — never email), on `SUPPORT_REPORT_WEEKDAY` at `SUPPORT_REPORT_HOUR` Cairo time, for the seven
// days before it. The same numbers are on the Report tab of the Phoenix Support screen at any moment.
//
// WHAT EACH LINE IS, so that no number here is a guess:
//   - chats opened: tickets created in the seven days;
//   - solved by the bot: closed with the person saying it was solved, and never passed to him;
//   - passed to you: tickets that reached him, and how many of those still wait for an answer (the digest's
//     own test, `supportTicketIsWaiting`);
//   - what reached you most: those tickets by the reason they were passed (`supportHandoverLabel`);
//   - what people asked about most: the fixed answers and guide pages the bot SENT, counted by which one —
//     the screens people need the most help with. A menu is not an answer and is not counted;
//   - validation refusals: the validations DECIDED in the seven days (`phoenix_crm_validation_reviews`,
//     test accounts out), refused against approved — beside the same measure before the bot started:
//     745 refused of 1,570 decided in the 30 days to 5 Dec 2026, which is the 47% of the plan;
//   - sent by the bot on its own, and the AI readings with their estimated cost (cost.ts).
// 🔴 A part that could not be read says so in words. It is never shown as a zero.

import { cairoDayOfWeek, cairoHourMinute } from "@/lib/crm/dates";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { createSystemNotification } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { loadSupportAiUsage, supportAiMeter, supportUsdText, type SupportAiMeter } from "@/lib/support-bot/cost";
import { supportTicketIsWaiting } from "@/lib/support-bot/digest";
import { findSupportGuide } from "@/lib/support-bot/guides";
import { SUPPORT_BOT_NOTIFICATION_MODULE, loadSupportAlertRecipients } from "@/lib/support-bot/handover";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { listSupportOutreachBetween, type SupportOutreach } from "@/lib/support-bot/outreach-store";
import { loadSupportOwnerDesk, readSupportSetting, writeSupportSetting } from "@/lib/support-bot/owner-store";
import { SUPPORT_BOT_ADMIN_PATH, SUPPORT_REPORT_HOUR, SUPPORT_REPORT_WEEKDAY, supportHandoverLabel } from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, listEverySupportConversation, listSupportMessagesOfTickets, type SupportConversation, type SupportMessage } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";
import { SUPPORT_WORDING } from "@/lib/support-bot/wording";

export const SUPPORT_BOT_REPORT_EVENT = "support_bot_report";
/** The row of `support_bot_settings` that remembers the last Cairo day a weekly report was sent for. */
export const SUPPORT_REPORT_STATE_SETTING = "report_state";
/** The report is still sent this late on its day when its own hour was missed; after that the week has none. */
const REPORT_LATEST_HOUR = 18;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TOP = 5;

/** Validations decided in the 30 days to 5 Dec 2026 22:00 Cairo, before the bot answered anybody: the plan's 47%. */
export const SUPPORT_REFUSAL_BASELINE = { approved: 825, rejected: 745 } as const;

// ── The numbers (pure) ──

export type SupportCountLine = { count: number; label: string };

export type SupportWeekNumbers = {
  /** Closed without reaching the owner and without the person saying it was solved. */
  closedUnsolved: number;
  handedOver: number;
  opened: number;
  solvedByBot: number;
  stillWithBot: number;
  topAsked: SupportCountLine[];
  topReasons: SupportCountLine[];
  /** Of `handedOver`: still waiting for a human answer. */
  waitingForAnswer: number;
};

/** The groups of wording.ts whose texts ANSWER something. A menu, a greeting and a hand-over line do not. */
const ANSWER_GROUPS = new Set(["help", "no_sign", "reasons", "steps", "validation"]);
const ANSWER_LABELS = new Map(SUPPORT_WORDING.filter((entry) => ANSWER_GROUPS.has(entry.group) && !entry.key.endsWith("_menu")).map((entry) => [entry.key, entry.when]));

/** What a sent text was about, in the owner's words; null for a text that answers nothing. Pure. */
export function supportAnswerLabel(wordingKey: string | null | undefined): string | null {
  const key = String(wordingKey ?? "").trim();
  if (!key) return null;
  const answer = ANSWER_LABELS.get(key);
  if (answer) return answer;
  // The assistant's own replies (owner, 9 Dec 2026): one line for all of them, as each is written for its chat.
  if (key === "assistant") return "Step-by-step help the bot wrote";
  const guide = key.startsWith("guide_") ? findSupportGuide(key.slice("guide_".length)) : null;
  return guide ? `Guide page — ${guide.title.en}` : null;
}

function top(counts: ReadonlyMap<string, number>): SupportCountLine[] {
  return [...counts.entries()]
    .map(([label, count]) => ({ count, label }))
    .sort((left, right) => right.count - left.count || left.label.localeCompare(right.label))
    .slice(0, TOP);
}

/** One window's numbers from the tickets and what was said on them. Pure. */
export function supportWeekNumbers(input: { conversations: readonly SupportConversation[]; from: Date; messages: readonly SupportMessage[]; to: Date }): SupportWeekNumbers {
  const inWindow = input.conversations.filter((conversation) => {
    const at = Date.parse(conversation.createdAt);
    return Number.isFinite(at) && at >= input.from.getTime() && at < input.to.getTime();
  });
  const ids = new Set(inWindow.map((conversation) => conversation.id));
  const reached = inWindow.filter((conversation) => conversation.handedOverAt !== null);
  const kept = inWindow.filter((conversation) => conversation.handedOverAt === null);
  const reasons = new Map<string, number>();
  for (const conversation of reached) {
    const label = supportHandoverLabel(conversation.handoverReason);
    reasons.set(label, (reasons.get(label) ?? 0) + 1);
  }
  const asked = new Map<string, number>();
  for (const message of input.messages) {
    if (!ids.has(message.conversationId) || message.author !== "bot" || message.direction !== "out") continue;
    const label = supportAnswerLabel(message.wordingKey);
    if (label) asked.set(label, (asked.get(label) ?? 0) + 1);
  }
  return {
    closedUnsolved: kept.filter((conversation) => conversation.status === "closed" && conversation.solved !== true).length,
    handedOver: reached.length,
    opened: inWindow.length,
    solvedByBot: kept.filter((conversation) => conversation.status === "closed" && conversation.solved === true).length,
    stillWithBot: kept.filter((conversation) => conversation.status !== "closed").length,
    topAsked: top(asked),
    topReasons: top(reasons),
    waitingForAnswer: reached.filter(supportTicketIsWaiting).length,
  };
}

/** Refused out of decided, as a whole percentage; null when nothing was decided. Pure. */
export function supportRefusalRate(counts: { approved: number; rejected: number }): number | null {
  const decided = counts.approved + counts.rejected;
  return decided > 0 ? Math.round((counts.rejected / decided) * 100) : null;
}

export type SupportOutreachCounts = { guides: number; outageNotices: number; reminders: number };

/** Messages that REACHED somebody, by kind. A claim that failed or never finished is not counted as sent. Pure. */
export function supportOutreachCounts(rows: readonly Pick<SupportOutreach, "kind" | "status">[]): SupportOutreachCounts {
  const sent = rows.filter((row) => row.status === "sent");
  return {
    guides: sent.filter((row) => row.kind === "joiner_guide").length,
    outageNotices: sent.filter((row) => row.kind === "outage").length,
    reminders: sent.filter((row) => row.kind === "returned_reminder").length,
  };
}

export type SupportWeeklyReport = {
  /** Null when the AI readings could not be read. */
  ai: SupportAiMeter | null;
  fromText: string;
  numbers: SupportWeekNumbers;
  /** Null when what the bot sent on its own could not be read. */
  outreach: SupportOutreachCounts | null;
  /** Null when the validation decisions could not be read. */
  refusals: { approved: number; rejected: number } | null;
  toText: string;
};

const many = (count: number, one: string, more: string): string => `${count} ${count === 1 ? one : more}`;
const listed = (lines: readonly SupportCountLine[]): string[] => lines.map((line) => `• ${line.label} — ${line.count}`);

/** The report as he reads it: one Telegram message. Pure. */
export function supportWeeklyReportText(report: SupportWeeklyReport): string {
  const { numbers } = report;
  const baseline = supportRefusalRate(SUPPORT_REFUSAL_BASELINE);
  const parts: string[] = [`Phoenix Support — the seven days from ${report.fromText} to ${report.toText} (Cairo)`];

  if (numbers.opened === 0) {
    parts.push("Nobody opened a chat with the bot in these seven days.");
  } else {
    parts.push(
      [
        `Chats opened: ${numbers.opened}`,
        `• Solved by the bot: ${numbers.solvedByBot}`,
        `• Passed to you: ${numbers.handedOver}${numbers.handedOver > 0 ? ` (${numbers.waitingForAnswer === 0 ? "all answered" : `${numbers.waitingForAnswer} still waiting for an answer`})` : ""}`,
        `• Closed without being solved: ${numbers.closedUnsolved}`,
        `• Still open with the bot: ${numbers.stillWithBot}`,
      ].join("\n"),
    );
    if (numbers.topReasons.length > 0) parts.push(["What reached you most:", ...listed(numbers.topReasons)].join("\n"));
    if (numbers.topAsked.length > 0) parts.push(["What people needed help with most:", ...listed(numbers.topAsked)].join("\n"));
  }

  if (!report.refusals) {
    parts.push("Validation refusals: could not be read just now.");
  } else {
    const rate = supportRefusalRate(report.refusals);
    const decided = report.refusals.approved + report.refusals.rejected;
    parts.push(
      rate === null
        ? `Validation refusals: no validation was decided in these seven days. Before Phoenix Support it was ${baseline}%.`
        : `Validation refusals: ${rate}% (${report.refusals.rejected} of ${many(decided, "validation", "validations")} decided), against ${baseline}% before Phoenix Support.`,
    );
  }

  parts.push(
    report.outreach
      ? `Sent by the bot on its own: ${many(report.outreach.outageNotices, "outage notice", "outage notices")}, ${many(report.outreach.reminders, "reminder for a returned request", "reminders for a returned request")}, ${many(report.outreach.guides, "new-joiner page", "new-joiner pages")}.`
      : "Sent by the bot on its own: could not be read just now.",
  );

  if (!report.ai) {
    parts.push("AI readings: could not be read just now.");
  } else if (report.ai.calls === 0) {
    parts.push("AI readings: none.");
  } else {
    const usd = supportUsdText(report.ai.estimatedUsd);
    const unpriced = report.ai.unpricedCalls > 0 ? ` ${many(report.ai.unpricedCalls, "reading has", "readings have")} no price on file and ${report.ai.unpricedCalls === 1 ? "is" : "are"} not in that figure.` : "";
    parts.push(`AI readings: ${report.ai.calls}${usd ? `, about ${usd} (an estimate; the invoice is the authority).` : ", with no price on file to estimate from."}${usd ? unpriced : ""}`);
  }
  return parts.join("\n\n");
}

// ── Reading it ──

const CAIRO_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Cairo", year: "numeric" });

/** Validations decided between two moments, test accounts out. Another module's table, READ here and never written. */
async function loadRefusalCounts(from: Date, to: Date): Promise<{ approved: number; rejected: number }> {
  const one = async (status: "approved" | "rejected"): Promise<number> => {
    const { count, error } = await getSupabaseAdmin()
      .from("phoenix_crm_validation_reviews")
      .select("id", { count: "exact", head: true })
      .eq("status", status)
      .gte("decided_at", from.toISOString())
      .lt("decided_at", to.toISOString())
      .or("is_test.is.null,is_test.eq.false");
    if (error) throw error;
    return count ?? 0;
  };
  const [approved, rejected] = await Promise.all([one("approved"), one("rejected")]);
  return { approved, rejected };
}

async function orNull<T>(what: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    logError(`The Phoenix Support report could not read ${what}; the report says so instead of showing a zero.`, { error: supportLoggable(error), labels: { event: "support_bot_report_part_failed" } });
    return null;
  }
}

/** The seven days up to `now`. Throws when the tickets themselves cannot be read; every other part says so in the text. */
export async function loadSupportWeeklyReport(now: Date): Promise<SupportWeeklyReport> {
  const from = new Date(now.getTime() - WEEK_MS);
  const conversations = await listEverySupportConversation();
  const inWindow = conversations.filter((conversation) => Date.parse(conversation.createdAt) >= from.getTime());
  const messages = await listSupportMessagesOfTickets(inWindow.map((conversation) => conversation.id));
  const [refusals, outreach, usage] = await Promise.all([
    orNull("the validation decisions", () => loadRefusalCounts(from, now)),
    orNull("what the bot sent on its own", () => listSupportOutreachBetween(from, now, 5000)),
    orNull("the AI readings", () => loadSupportAiUsage(from, now)),
  ]);
  return {
    ai: usage ? supportAiMeter(usage) : null,
    fromText: CAIRO_DATE.format(from),
    numbers: supportWeekNumbers({ conversations, from, messages, to: now }),
    outreach: outreach ? supportOutreachCounts(outreach) : null,
    refusals,
    toText: CAIRO_DATE.format(now),
  };
}

// ── Sending it ──

/** Is this the hour the weekly report goes out? Pure: its day, from its own hour until late afternoon. */
export function supportReportIsDue(weekdayCairo: number, hourCairo: number): boolean {
  return weekdayCairo === SUPPORT_REPORT_WEEKDAY && hourCairo >= SUPPORT_REPORT_HOUR && hourCairo < REPORT_LATEST_HOUR;
}

export type SupportReportResult = { dryRun: boolean; note: string | null; recipients: number; sentByNotification: number; sentInOwnChat: number };

export async function runSupportWeeklyReport(options: { dryRun?: boolean; now: Date }): Promise<SupportReportResult> {
  const dryRun = options.dryRun === true;
  const { now } = options;
  const result: SupportReportResult = { dryRun, note: null, recipients: 0, sentByNotification: 0, sentInOwnChat: 0 };
  if (!supportReportIsDue(cairoDayOfWeek(now), cairoHourMinute(now).hour)) return { ...result, note: "This hour has no weekly report." };

  const stamp = currentCairoDateOnlyIso(now);
  const state = await readSupportSetting(SUPPORT_REPORT_STATE_SETTING);
  const lastSent = state && typeof state === "object" && !Array.isArray(state) ? (state as Record<string, unknown>).lastSent : null;
  if (lastSent === stamp) return { ...result, note: "This week's report was already sent." };

  const text = supportWeeklyReportText(await loadSupportWeeklyReport(now));
  // The Super Admin alone: the stand-in does employees' chats and nothing else.
  const desk = await loadSupportOwnerDesk({ fresh: true });
  const recipients = await loadSupportAlertRecipients({ ...desk, away: false, standInHrId: null });
  result.recipients = recipients.length;
  if (dryRun) return { ...result, note: "Dry run: nothing was sent." };

  // Claimed BEFORE sending: a second fire today must find it sent even while the first is still sending.
  await writeSupportSetting(SUPPORT_REPORT_STATE_SETTING, { lastSent: stamp });
  const screen = supportBotPhoenixUrl(SUPPORT_BOT_ADMIN_PATH);
  for (const recipientHrId of recipients) {
    try {
      const chatId = await findSupportChatOfPerson(recipientHrId);
      const sent = chatId ? await sendSupportBotMessage({ buttons: screen ? [[{ kind: "link", label: "Open Phoenix Support", url: screen }]] : null, chatId, text }) : null;
      if (sent?.ok) {
        result.sentInOwnChat += 1;
        continue;
      }
      await createSystemNotification({
        actionUrl: SUPPORT_BOT_ADMIN_PATH,
        category: "general",
        channels: ["in_app", "telegram", "push"],
        eventType: SUPPORT_BOT_REPORT_EVENT,
        message: text,
        metadata: { idempotencyKey: `support_bot:report:${stamp}:${recipientHrId}` },
        module: SUPPORT_BOT_NOTIFICATION_MODULE,
        priority: "normal",
        recipientHrId,
        title: "Phoenix Support — the weekly report",
      });
      result.sentByNotification += 1;
    } catch (error) {
      logError("The Phoenix Support weekly report could not be sent to one recipient.", { error: supportLoggable(error), labels: { event: "support_bot_report_send_failed" } });
    }
  }
  return result;
}
