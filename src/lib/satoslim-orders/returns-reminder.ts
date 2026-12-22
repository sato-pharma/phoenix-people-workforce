import { systemDeployment } from "@/config/system-settings";
import { sendTemplatedEmail } from "@/lib/email-templates/service";

import { workEmailsOf } from "./daily-report";
import { cairoToday } from "./summary-shape";

/**
 * The daily 11:00 Cairo reminder to load the Satoslim returns (owner, 22 Dec 2026: every day an email to Ahmed Amin,
 * copied to Ahmed El Maraghy, at 11 AM, telling him not to forget, if there are returns, to upload them to Phoenix
 * that day).
 *
 * Easy Orders records no returns, so the sheet loaded on the Satoslim page is their only way into Phoenix, and by
 * 22 Dec 2026 none had ever been loaded. It goes every day, Fridays included, whatever was loaded before, and carries
 * no figure. It is written in Arabic, right to left ("make it arabic"). Both people are held by HR ID and their work emails are read live. The wording is editable in
 * /admin/email-templates under "Satoslim Returns Reminder".
 */

export const SATOSLIM_RETURNS_REMINDER_TO_HR_IDS = ["OF-0001"] as const;
export const SATOSLIM_RETURNS_REMINDER_CC_HR_IDS = ["B-185"] as const;

/** Ahmed Amin holds a portal seat, so the button opens the portal's Satoslim page, at its returns box. */
export const SATOSLIM_RETURNS_UPLOAD_PATH = "/employee-portals/satoslim#returns-sheet";

export type SatoslimReturnsReminderResult = { sent: true; day: string } | { sent: false; day: string; reason: string };

/** "الأربعاء، 23 ديسمبر 2026" for a Cairo day (YYYY-MM-DD), with the digits 0 to 9. */
function arabicLongDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

export async function sendSatoslimReturnsReminder(now: Date = new Date()): Promise<SatoslimReturnsReminderResult> {
  const day = cairoToday(now);
  const [to, cc] = await Promise.all([
    workEmailsOf(SATOSLIM_RETURNS_REMINDER_TO_HR_IDS),
    workEmailsOf(SATOSLIM_RETURNS_REMINDER_CC_HR_IDS),
  ]);
  if (to.length === 0) return { sent: false, day, reason: "No active work email is on record for OF-0001." };

  const result = await sendTemplatedEmail({
    context: {
      ctaLabel: "رفع المرتجعات",
      ctaUrl: `${systemDeployment.productionUrl}${SATOSLIM_RETURNS_UPLOAD_PATH}`,
      periodLabel: arabicLongDate(day),
      reportName: "التذكير اليومي بالمرتجعات",
    },
    fallbackTo: to,
    // One reminder a day, whatever the scheduler retries.
    idempotencyKey: `satoslim-returns-reminder:${day}`,
    origin: { eventType: "satoslim_returns_reminder", module: "satoslim" },
    overrides: { replaceRecipients: true, to, cc: cc.filter((email) => !to.includes(email)) },
    templateKey: "satoslim_returns_reminder",
  });
  // Email switched off, or the template made inactive: said in the run's answer, never reported as sent.
  if (result.skipped) return { sent: false, day, reason: result.reason };
  return { sent: true, day };
}
