import { systemDeployment } from "@/config/system-settings";
import { renderPhoenixMetadataTableText } from "@/emails/phoenix-email-layout";
import { renderSatoslimReportBlocks } from "@/emails/satoslim-daily-email";
import { isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { sendTemplatedEmail } from "@/lib/email-templates/service";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { buildDailyReportContent, staleHours } from "./daily-report-content";
import { readSatoslimSummary } from "./summary";
import { cairoToday, monthStart, shiftDay } from "./summary-shape";

/**
 * The Satoslim daily email, 08:30 Cairo, about yesterday (owner, 6 Dec 2026, his pick "09:00, yesterday's orders";
 * moved to 08:30 on 10 Dec 2026: "make the email be sent at 8:30 a.m.").
 *
 * To the CEO, copied to the Finance and Admin Manager, the Marketing Manager, Ahmed Amin and the HR Manager (the
 * owner) — the three people he named on 6 Dec 2026, and the two he added on 10 Dec 2026 ("put Ahmed Amin in the CC
 * and Omar.Anwar in the CC").
 * They are held here by HR ID and their work emails are read live, so an address change reaches the email
 * without a code change. The wording is editable in /admin/email-templates under "Satoslim Daily Report".
 */

export const SATOSLIM_DAILY_REPORT_TO_HR_IDS = ["AA"] as const;
export const SATOSLIM_DAILY_REPORT_CC_HR_IDS = ["B-185", "A-9", "OF-0001", "B-10"] as const;

async function workEmailsOf(hrIds: readonly string[]): Promise<string[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("employees")
    .select("hr_id, work_email, employment_status")
    .in("hr_id", [...hrIds]);
  if (error) throw new Error(`The Satoslim report's recipients could not be read: ${error.message}`);
  const emails: string[] = [];
  for (const row of (data ?? []) as Array<{ work_email: string | null; employment_status: string | null }>) {
    if (isTerminalEmploymentStatus(row.employment_status)) continue;
    const email = String(row.work_email ?? "").trim().toLowerCase();
    if (email && !emails.includes(email)) emails.push(email);
  }
  return emails;
}

export type SatoslimDailyReportResult =
  | { sent: true; day: string; orders: number; returns: number }
  | { sent: false; day: string; reason: string };

export async function sendSatoslimDailyReport(now: Date = new Date()): Promise<SatoslimDailyReportResult> {
  const day = shiftDay(cairoToday(now), -1);
  const [yesterday, monthToDate] = await Promise.all([readSatoslimSummary(day, day), readSatoslimSummary(monthStart(day), day)]);

  // A failed read is never mailed as "no orders" — the run fails, and the job monitor turns red.
  if (!yesterday.ok || !monthToDate.ok) throw new Error("The Satoslim orders could not be read, so the daily email was not sent.");
  // Nothing has ever been copied from Easy Orders (no key yet, or the key was refused): there is no report to send.
  if (!yesterday.sync?.lastSuccessAt) return { sent: false, day, reason: "The Satoslim order copy has never run successfully." };

  const [to, cc] = await Promise.all([workEmailsOf(SATOSLIM_DAILY_REPORT_TO_HR_IDS), workEmailsOf(SATOSLIM_DAILY_REPORT_CC_HR_IDS)]);
  if (to.length === 0) return { sent: false, day, reason: "The CEO's employee record has no work email." };

  const content = buildDailyReportContent({
    day,
    yesterday: yesterday.summary,
    monthToDate: monthToDate.summary,
    staleForHours: staleHours(yesterday.sync.lastSuccessAt, now),
  });

  await sendTemplatedEmail({
    context: {
      amount: content.amount,
      ctaLabel: "Open the Satoslim dashboard",
      ctaUrl: `${systemDeployment.productionUrl}/admin/satoslim?range=yesterday`,
      // The headline figures and zebra tables of Satoslim's own identity (src/emails/satoslim-daily-email.ts);
      // the plain-text part keeps the label/value lines.
      detailsTable: renderSatoslimReportBlocks(content),
      detailsTableText: renderPhoenixMetadataTableText(content.rows),
      periodLabel: content.periodLabel,
      subject: content.subject,
      summary: content.summary,
    },
    fallbackTo: to,
    // One email per day, whatever the scheduler retries.
    idempotencyKey: `satoslim-daily-report:${day}`,
    origin: { eventType: "satoslim_daily_report", module: "satoslim" },
    overrides: { replaceRecipients: true, to, cc: cc.filter((email) => !to.includes(email)) },
    templateKey: "satoslim_daily_report",
  });
  return { sent: true, day, orders: yesterday.summary.totals.orders, returns: yesterday.summary.returns.orders };
}
