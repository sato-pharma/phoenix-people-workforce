// Phoenix Support — telling the owner a chat is his.
//
// WHO: every active Super Admin, by role — today that is Omar Gawish alone (owner, 5 Dec 2026: "If he
// cannot, he loop it to me, the HR manager Omar Gawish"; no desk in between).
// HOW: the bell, his notification Telegram and his phone. 🔴 NEVER EMAIL — the plan's accepted default,
// held twice: the channels are named here, and both event types are in OPERATOR_WATCH_EVENTS so a failed
// Telegram is not re-sent as an email (operator-watch-channel-guard.ts).
// WHEN: after the employee's own answer has gone (`afterResponse`), so nobody waits on it and a failure
// here can never fail the chat. The ticket is already saved as his before this is called (desk.ts).
//
// What it carries is the summary the desk wrote: the reason in his words, the customer's name when the
// rep's own screen named one, and the person's own words. Never a Telegram number, never an HR id.

import { afterResponse } from "@/lib/http/after-response";
import { createSystemNotification } from "@/lib/notifications/system";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";
import type { SupportOwnerNotice } from "@/lib/support-bot/desk";
import { SUPPORT_BOT_ADMIN_PATH, formatSupportTicket } from "@/lib/support-bot/rules";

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

export async function notifySupportOwner(notice: SupportOwnerNotice): Promise<void> {
  await afterResponse("support-bot-owner-notice", async () => {
    const recipients = await resolveSuperAdminRecipients();
    const { message, title } = supportOwnerNoticeText(notice);
    // A hand-over happens once a ticket; a follow-up alert is already spaced by the desk, so its key is the minute.
    const stamp = notice.kind === "handover" ? "once" : new Date().toISOString().slice(0, 16);
    await Promise.allSettled(
      recipients.map((recipient) =>
        createSystemNotification({
          actionUrl: supportTicketAdminUrl(notice.conversationId),
          category: "general",
          channels: ["in_app", "telegram", "push"],
          // Written out here, not through a variable, so the notification-type registry's reader can follow it.
          eventType: notice.kind === "handover" ? SUPPORT_BOT_HANDOVER_EVENT : SUPPORT_BOT_FOLLOW_UP_EVENT,
          message,
          metadata: {
            idempotencyKey: `support_bot:${notice.conversationId}:${notice.kind}:${stamp}:${recipient.hrId}`,
            supportConversationId: notice.conversationId,
          },
          module: SUPPORT_BOT_NOTIFICATION_MODULE,
          priority: "high",
          recipientHrId: recipient.hrId,
          recordId: notice.conversationId,
          subjectHrId: notice.hrId,
          title,
        }),
      ),
    );
  });
}
