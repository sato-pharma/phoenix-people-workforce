import { emailReachesStandingAdmin } from "@/lib/email/admin-telegram-mirror";

/**
 * ONE NOTICE, ONE TELEGRAM MESSAGE FOR THE STANDING ADMIN (owner, 21 Dec 2026, "Fix the duplicates").
 *
 * Every automated email is copied to the standing admin's Telegram (admin-telegram-mirror.ts). A notice
 * addressed to HIM that goes by email AND Telegram therefore reached his chat twice: once as his own
 * notice, once as the copy of its email. 94 notices did that in the 30 days to 21 Dec 2026 —
 * resignations 29, deduction comments 17, interview reminders 19, business cards 9, the leave reminder 9,
 * the excuse reminder 7 ("Resignation Submitted" on Telegram, then "Resignation Notice — …" as the copy).
 *
 * The answer is yes — the copy is not needed — only when ALL of these hold, so a doubt keeps the copy:
 *  - the notice goes by both email and Telegram;
 *  - its recipient's address is the standing admin's own;
 *  - his Telegram is switched on, for this module too;
 *  - Telegram is allowed for this notice, in full (a notice Telegram may only send as a generic line
 *    keeps the copy, which is the one place he reads what it says);
 *  - his Telegram is connected.
 * The email side then withholds the copy only while his address is really among the email's recipients
 * (send-phoenix-email.ts), so a copy of mail going to other people is never lost to this.
 */
export function adminTelegramCoversNoticeEmail(input: {
  channels: readonly string[];
  connected: boolean;
  genericOnly: boolean;
  moduleTelegramOff: boolean;
  recipientEmail: string | null | undefined;
  telegramAllowed: boolean;
  telegramEnabled: boolean;
}): boolean {
  if (!input.channels.includes("email") || !input.channels.includes("telegram")) return false;
  if (!emailReachesStandingAdmin([input.recipientEmail])) return false;
  if (!input.telegramEnabled || input.moduleTelegramOff) return false;
  if (!input.telegramAllowed || input.genericOnly) return false;
  return input.connected;
}
