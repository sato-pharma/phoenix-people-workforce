// Phoenix Support — telling the owner a chat is his.
//
// WHO: every active Super Admin, by role — today that is Omar Gawish alone (owner, 5 Dec 2026: "If he
// cannot, he loop it to me, the HR manager Omar Gawish"; no desk in between) — and, ONLY while his away
// switch is on, the one stand-in he named (owner, 6 Dec 2026: "EVERYTHING").
//
// HOW (his answers of 6 Dec 2026):
//   - every hand-over alerts AT ONCE ("Everything at once"); the digests only repeat what still waits;
//   - on Telegram it arrives ONCE, in the recipient's own chat with the Phoenix Support bot, with the
//     ticket, a drafted reply and the buttons to send it, write another or take it over (console.ts). The
//     notification bot then does not repeat it. Somebody who never opened Phoenix Support on Telegram has
//     no such chat, and only then does the notification bot carry the alert, so it is never lost;
//   - the bell in Phoenix and the phone alert stay;
//   - AT NIGHT NOTHING IS SENT: the bell alone holds it, and one message when the night ends lists what
//     arrived (digest.ts).
// 🔴 NEVER EMAIL — the plan's accepted default, held twice: the channels are named here, and the event
// types are in OPERATOR_WATCH_EVENTS so a failed Telegram is not re-sent as an email
// (operator-watch-channel-guard.ts).
//
// WHEN: after the employee's own answer has gone (`afterResponse`), so nobody waits on it and a failure
// here can never fail the chat. The ticket is already saved as his before this is called (desk.ts).
//
// What it carries is the summary the desk wrote: the reason in his words, the customer's name when the
// rep's own screen named one, and the person's own words. Never a Telegram number, never an HR id.

import { claudeCodeRoutineConfig } from "@/lib/ai/claude-code-routine";
import { cairoHourMinute } from "@/lib/crm/dates";
import { hrIdsMatch } from "@/lib/hr-id";
import { afterResponse } from "@/lib/http/after-response";
import { createSystemNotification, type SystemNotificationChannel } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import { supportConsoleTicketMessage } from "@/lib/support-bot/console";
import type { SupportOwnerNotice } from "@/lib/support-bot/desk";
import { draftSupportReply } from "@/lib/support-bot/draft";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { loadActiveSupportAnswers, loadSupportOwnerDesk, recordSupportConsoleMessage } from "@/lib/support-bot/owner-store";
import { SUPPORT_BOT_ADMIN_PATH, formatSupportTicket, supportHandoverLabel, supportIsNight, type SupportOwnerDesk } from "@/lib/support-bot/rules";
import { findSupportChatOfPerson, getSupportConversation, loadSupportPerson, updateSupportConversation } from "@/lib/support-bot/store";
import { sendSupportBotMessage, supportBotPhoenixUrl } from "@/lib/support-bot/telegram-api";

export const SUPPORT_BOT_NOTIFICATION_MODULE = "support_requests";
export const SUPPORT_BOT_HANDOVER_EVENT = "support_bot_handover";
export const SUPPORT_BOT_FOLLOW_UP_EVENT = "support_bot_follow_up";

/** Where the alert opens: the Phoenix Support screen, on that ticket. */
export function supportTicketAdminUrl(conversationId: string): string {
  return `${SUPPORT_BOT_ADMIN_PATH}?ticket=${encodeURIComponent(conversationId)}`;
}

/** The alert's two lines. Pure, so the wording is tested without a database. */
export function supportOwnerNoticeText(notice: SupportOwnerNotice): { message: string; title: string } {
  const who = notice.personName?.trim() || "An employee";
  const ticket = formatSupportTicket(notice.ticketNumber);
  return notice.kind === "handover"
    ? { message: `${ticket} · ${notice.summary}`, title: `Phoenix Support — ${who} needs you` }
    : { message: `${ticket} · ${notice.summary}`, title: `Phoenix Support — ${who} wrote again` };
}

/**
 * WHICH CHANNELS ONE ALERT USES. Pure — this is the whole rule:
 *   night                          → the bell only; nothing rings, nothing is sent;
 *   it reached their own chat      → the bell and the phone; the notification bot does not repeat it;
 *   they have no chat with the bot → the bell, the notification bot and the phone, as before Phase 2.
 */
export function supportAlertChannels(input: { inOwnChat: boolean; night: boolean }): SystemNotificationChannel[] {
  if (input.night) return ["in_app"];
  return input.inOwnChat ? ["in_app", "push"] : ["in_app", "telegram", "push"];
}

/**
 * WHO IS ALERTED. Pure: every active Super Admin, and the stand-in ONLY while the away switch is on and
 * only when they may still be served (an active login, not a test account, not somebody who has left —
 * the caller asks `loadSupportPerson`). Nobody is named twice.
 */
export function supportAlertRecipients(input: { desk: Pick<SupportOwnerDesk, "away" | "standInHrId">; standInServed: boolean; superAdminHrIds: readonly string[] }): string[] {
  // One person, one alert: two logins of one Super Admin, or one HR ID written in two letter cases, is one recipient.
  const recipients: string[] = [];
  for (const hrId of input.superAdminHrIds) {
    if (hrId.trim() && !recipients.some((kept) => hrIdsMatch(kept, hrId))) recipients.push(hrId);
  }
  const standIn = input.desk.away ? input.desk.standInHrId : null;
  if (standIn && input.standInServed && !recipients.some((hrId) => hrIdsMatch(hrId, standIn))) recipients.push(standIn);
  return recipients;
}

/**
 * Everybody who is alerted right now, by HR ID. Used by the digest too, so the two can never disagree.
 * A Super Admin is alerted only when they may be served themself (`loadSupportPerson`: an active login that
 * is not a test account, an employment that has not ended) — the same test the desk's own gate applies.
 */
export async function loadSupportAlertRecipients(desk: SupportOwnerDesk): Promise<string[]> {
  const superAdmins = await resolveSuperAdminRecipients();
  const served: string[] = [];
  for (const recipient of superAdmins) {
    if (await loadSupportPerson(recipient.hrId).catch(() => null)) served.push(recipient.hrId);
  }
  const standInServed = desk.away && desk.standInHrId ? Boolean(await loadSupportPerson(desk.standInHrId).catch(() => null)) : false;
  return supportAlertRecipients({ desk, standInServed, superAdminHrIds: served });
}

export function supportNowIsNight(desk: SupportOwnerDesk, now: Date): boolean {
  return supportIsNight(desk, cairoHourMinute(now).hour);
}

/**
 * A reply drafted for whoever answers, saved on the ticket. Null — and nothing saved — when there is
 * nothing to draft from or the model gave nothing usable. The ticket is read AGAIN right before the draft
 * is written: drafting takes seconds, and the person may have written more in the meantime.
 */
async function draftFor(notice: SupportOwnerNotice): Promise<string | null> {
  const conversation = await getSupportConversation(notice.conversationId);
  if (!conversation || conversation.status !== "handed_over" || !conversation.lastSaid) return null;
  const answers = await loadActiveSupportAnswers();
  const draft = await draftSupportReply({
    answers: answers.map((answer) => ({ answerText: answer.answerText, question: answer.question })),
    language: conversation.language,
    reason: supportHandoverLabel(notice.reason),
    said: conversation.lastSaid,
  });
  if (!draft) return null;
  const fresh = await getSupportConversation(notice.conversationId);
  // A draft answers the words it was written from: once the person has written again, nothing is saved or shown.
  if (!fresh || fresh.status !== "handed_over" || fresh.lastMessageAt !== conversation.lastMessageAt) return null;
  await updateSupportConversation(fresh, { draft });
  return draft;
}

/** The ticket in the recipient's own chat with Phoenix Support. True when it was delivered there. */
export async function sendSupportTicketToOwnChat(recipientHrId: string, notice: SupportOwnerNotice, draft: string | null, options: { claude?: boolean } = {}): Promise<boolean> {
  const chatId = await findSupportChatOfPerson(recipientHrId);
  if (!chatId) return false;
  const message = supportConsoleTicketMessage(
    { conversationId: notice.conversationId, draft, kind: notice.kind, personName: notice.personName, summary: notice.summary, ticketNumber: notice.ticketNumber },
    (path) => supportBotPhoenixUrl(path),
    { claude: options.claude === true && notice.kind === "handover" },
  );
  const sent = await sendSupportBotMessage({ buttons: message.buttons, chatId, text: message.text });
  if (!sent.ok) return false;
  // Remembered so that a reply swiped onto this message is known to be about this ticket.
  // 🔴 It ARRIVED, whatever happens to the remembering: answering "not delivered" here would have the
  // notification bot send the same alert a second time. The buttons under it still work without the record.
  if (sent.messageId) {
    await recordSupportConsoleMessage({ chatId, conversationId: notice.conversationId, kind: "ticket", telegramMessageId: sent.messageId }).catch((error) => {
      logError("A Phoenix Support alert reached the owner's chat but could not be remembered; a swipe on it will not be read as a reply.", {
        error: supportLoggable(error),
        labels: { event: "support_bot_console_record_failed" },
      });
    });
  }
  return true;
}

export async function notifySupportOwner(notice: SupportOwnerNotice): Promise<void> {
  await afterResponse("support-bot-owner-notice", async () => {
    // Read from the database itself, not the half-minute copy: who is alerted changes the moment he
    // switches away on or off.
    const desk = await loadSupportOwnerDesk({ fresh: true });
    const night = supportNowIsNight(desk, new Date());
    const recipients = await loadSupportAlertRecipients(desk);
    const { message, title } = supportOwnerNoticeText(notice);
    // The draft is written on the ticket whatever the hour: it is there when the screen is opened.
    const draft =
      notice.kind === "handover"
        ? await draftFor(notice).catch((error) => {
            logError("Phoenix Support could not save a drafted reply.", { error: supportLoggable(error), labels: { event: "support_bot_draft_save_failed" } });
            return null;
          })
        : null;
    // A hand-over happens once a ticket; a follow-up alert is already spaced by the desk, so its key is the minute.
    const stamp = notice.kind === "handover" ? "once" : new Date().toISOString().slice(0, 16);
    // "Ask Claude to look into it" is offered when the task is set up, and to the Super Admin alone — never to
    // the stand-in, who does employees' chats and nothing else (his answer of 6 Dec 2026).
    const claudeReady = claudeCodeRoutineConfig() !== null;
    const isStandIn = (hrId: string) => Boolean(desk.away && desk.standInHrId && hrIdsMatch(hrId, desk.standInHrId));
    await Promise.allSettled(
      recipients.map(async (recipientHrId) => {
        const inOwnChat = night
          ? false
          : await sendSupportTicketToOwnChat(recipientHrId, notice, draft, { claude: claudeReady && !isStandIn(recipientHrId) }).catch((error) => {
              logError("Phoenix Support could not reach the owner's own chat; the notification bot carries the alert.", { error: supportLoggable(error), labels: { event: "support_bot_console_send_failed" } });
              return false;
            });
        await createSystemNotification({
          actionUrl: supportTicketAdminUrl(notice.conversationId),
          category: "general",
          channels: supportAlertChannels({ inOwnChat, night }),
          // Written out here, not through a variable, so the notification-type registry's reader can follow it.
          eventType: notice.kind === "handover" ? SUPPORT_BOT_HANDOVER_EVENT : SUPPORT_BOT_FOLLOW_UP_EVENT,
          message,
          metadata: {
            idempotencyKey: `support_bot:${notice.conversationId}:${notice.kind}:${stamp}:${recipientHrId}`,
            supportConversationId: notice.conversationId,
          },
          module: SUPPORT_BOT_NOTIFICATION_MODULE,
          priority: "high",
          recipientHrId,
          recordId: notice.conversationId,
          subjectHrId: notice.hrId,
          title,
        });
      }),
    );
  });
}
