// Phoenix Support — the digests: what is still waiting for an answer, said again (Phase 2: "two digests a
// day", "nothing at night").
//
// The owner's answer of 6 Dec 2026 was "Everything at once": every hand-over alerts him the moment it
// happens (handover.ts). So a digest NEVER carries news — it only repeats the tickets nobody has answered
// yet, so that one missed on a busy morning is not missed all day. Two kinds:
//   - "repeat"   at the hours he set (10:00 and 16:00 Cairo until he changes them);
//   - "morning"  at the hour his night ends: nothing was sent during the night, so this one message is
//                how what arrived then reaches Telegram.
// A ticket stops being repeated when it is answered, closed, or taken with "I'll handle it".
//
// WHO AND WHERE are the alert's own answers (`loadSupportAlertRecipients`): each Super Admin, and the
// stand-in while he is away; in their own chat with the Phoenix Support bot when they have one, else
// through the notification system — the bell, the notification bot and the phone. 🔴 NEVER EMAIL.
//
// One job runs every hour and decides by Cairo's clock which hour this is, so changing the hours on the
// screen needs no change to any schedule. An hour is answered once (`digest_state`), so a second fire in
// the same hour sends nothing.

import { cairoHourMinute } from "@/lib/crm/dates";
import { createSystemNotification } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { supportCairoTime } from "@/lib/support-bot/admin";
import { supportConsoleDigestText, type SupportConsoleDigestLine } from "@/lib/support-bot/console";
import { SUPPORT_BOT_NOTIFICATION_MODULE, loadSupportAlertRecipients } from "@/lib/support-bot/handover";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadSupportOwnerDesk, readSupportSetting, writeSupportSetting } from "@/lib/support-bot/owner-store";
import { SUPPORT_BOT_ADMIN_PATH, supportIsNight, type SupportOwnerDesk } from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, listSupportConversations, type SupportConversation } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";

export const SUPPORT_DIGEST_JOB_SLUG = "phoenix-support-digest";
export const SUPPORT_BOT_DIGEST_EVENT = "support_bot_digest";
/** The row of `support_bot_settings` that remembers the last hour a digest was answered for. */
export const SUPPORT_DIGEST_STATE_SETTING = "digest_state";

const LIST_LIMIT = 200;
/** "2026-12-06" on Cairo's calendar: en-CA writes a date that way. */
const CAIRO_DAY = new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "Africa/Cairo", year: "numeric" });

export type SupportDigestKind = "morning" | "repeat";

/**
 * Which digest a Cairo hour calls for. Pure — the whole timetable:
 * nothing inside the night; "morning" at the hour the night ends (when there is a night); "repeat" at the
 * hours the owner set. An hour that is both is the morning one, once.
 */
export function supportDigestKindAt(desk: Pick<SupportOwnerDesk, "digestHours" | "nightFromHour" | "nightToHour">, hourCairo: number): SupportDigestKind | null {
  if (supportIsNight(desk, hourCairo)) return null;
  if (desk.nightFromHour !== desk.nightToHour && hourCairo === desk.nightToHour) return "morning";
  return desk.digestHours.includes(hourCairo) ? "repeat" : null;
}

/**
 * A ticket that is still waiting for a human answer. Pure: it is with the owner, nobody pressed "I'll
 * handle it", and no reply has reached the person since they last wrote. An unreadable time counts as
 * waiting — a ticket repeated once too often costs a glance, one dropped costs an employee their answer.
 */
export function supportTicketIsWaiting(conversation: Pick<SupportConversation, "answeredAt" | "handlingAt" | "lastMessageAt" | "status">): boolean {
  if (conversation.status !== "handed_over" || conversation.handlingAt) return false;
  if (!conversation.answeredAt) return true;
  const answered = Date.parse(conversation.answeredAt);
  const last = Date.parse(conversation.lastMessageAt);
  return Number.isFinite(answered) && Number.isFinite(last) ? last > answered : true;
}

export function supportDigestLines(conversations: readonly SupportConversation[]): SupportConsoleDigestLine[] {
  return conversations
    .filter(supportTicketIsWaiting)
    .sort((left, right) => String(left.handedOverAt ?? left.createdAt).localeCompare(String(right.handedOverAt ?? right.createdAt)))
    .map((conversation) => ({
      personName: conversation.personName,
      summary: conversation.summary,
      ticketNumber: conversation.ticketNumber,
      waitingSinceText: supportCairoTime(conversation.handedOverAt ?? conversation.createdAt),
    }));
}

export type SupportDigestResult = {
  dryRun: boolean;
  /** Which digest this hour called for; null when the hour calls for none. */
  kind: SupportDigestKind | null;
  /** Why nothing was sent, when nothing was. */
  note: string | null;
  recipients: number;
  sentByNotification: number;
  sentInOwnChat: number;
  waiting: number;
};

export async function runSupportDigest(options: { dryRun?: boolean; now?: Date } = {}): Promise<SupportDigestResult> {
  const dryRun = options.dryRun === true;
  const now = options.now ?? new Date();
  const result: SupportDigestResult = { dryRun, kind: null, note: null, recipients: 0, sentByNotification: 0, sentInOwnChat: 0, waiting: 0 };
  // The database's own answer, not the half-minute copy: the hours and the stand-in are his to change at any moment.
  const desk = await loadSupportOwnerDesk({ fresh: true });
  const hour = cairoHourMinute(now).hour;
  result.kind = supportDigestKindAt(desk, hour);
  if (!result.kind) return { ...result, note: "This hour has no digest." };

  const stamp = `${CAIRO_DAY.format(now)}T${String(hour).padStart(2, "0")}`;
  const state = await readSupportSetting(SUPPORT_DIGEST_STATE_SETTING);
  const lastSent = state && typeof state === "object" && !Array.isArray(state) ? (state as Record<string, unknown>).lastSent : null;
  if (lastSent === stamp) return { ...result, note: "This hour's digest was already answered." };

  const lines = supportDigestLines(await listSupportConversations("handed_over", LIST_LIMIT));
  result.waiting = lines.length;
  const text = supportConsoleDigestText(result.kind, lines);
  if (!text) return { ...result, note: "Nothing is waiting." };

  const recipients = await loadSupportAlertRecipients(desk);
  result.recipients = recipients.length;
  if (dryRun) return { ...result, note: "Dry run: nothing was sent." };

  // Claimed BEFORE sending: a second fire in this hour must find it answered even if the first is still sending.
  await writeSupportSetting(SUPPORT_DIGEST_STATE_SETTING, { lastSent: stamp });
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
        eventType: "support_bot_digest",
        message: text,
        metadata: { idempotencyKey: `support_bot:digest:${stamp}:${recipientHrId}` },
        module: SUPPORT_BOT_NOTIFICATION_MODULE,
        priority: "normal",
        recipientHrId,
        title: `Phoenix Support — ${lines.length} ${lines.length === 1 ? "chat is" : "chats are"} waiting for you`,
      });
      result.sentByNotification += 1;
    } catch (error) {
      logError("A Phoenix Support digest could not be sent to one recipient.", { error: supportLoggable(error), labels: { event: "support_bot_digest_send_failed" } });
    }
  }
  return result;
}
