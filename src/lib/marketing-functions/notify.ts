// Marketing Functions — the notices. The bell, and since 2026-12-05 an email (owner: "make this module
// automate sending premium polished emails").
//
//   * He submits his month → his direct manager (Dr. Rasha for Dr. Ahmed) gets the bell and an email,
//     CC the Marketing Manager, BCC Omar Gawish.
//   * A reviewer stamps it Reviewed or reopens it → he gets the bell and an email, with the reviewer's
//     note and every per-item note.
//   * He withdraws it before review → his manager's bell only.
//   * The 1st of the month → the Group Product Manager and the Marketing Manager get last month's
//     summary (runMarketingFunctionsMonthlySummary).
//   * The 15th → each Product Manager whose draft still holds items with no status gets a reminder
//     listing them (runMarketingFunctionsMidMonthReminders). Both run from ONE morning job,
//     runMarketingFunctionsMorning ("marketing-functions-summary", 07:34 Cairo).
//
// Who and what is decided in email-content.ts (pure, tested); this file reads the directory and the
// sheet and sends. Best effort by design: a month that was submitted or reviewed is never lost because a
// notice could not go — a failure is logged, never thrown. Callers run these inside `afterResponse`.
// Every email goes through createSystemNotification → the durable outbox; nothing here calls a provider.

import { canonicalPersonHrId } from "@/lib/auth/identity-aliases";
import { todayInCairo } from "@/lib/date-only";
import { pickDeliverableEmail } from "@/lib/email/email-safety";
import { ADMIN_STANDING_EMAIL } from "@/lib/email/admin-telegram-mirror";
import { getEmployeeDirectoryRows, isActiveLifecycleStatus, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { cairoDateTime } from "@/lib/format/cairo-datetime";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { createSystemNotification, createSystemNotificationForRecipients } from "@/lib/notifications/system";

import {
  decisionAudience,
  decisionEmailContent,
  marketingManagerOf,
  midMonthReminderContent,
  monthlySummaryContent,
  needsMidMonthReminder,
  submittedAudience,
  submittedEmailContent,
  summaryRecipients,
  type EmailAudience,
  type EmailPerson,
  type SubmittedEmailContent,
} from "./email-content";
import { monthKeyOf, monthStartDate, monthTitle, shiftMonthKey } from "./months";
import { loadMonthSummaryRows, readMonthItemsForNotice } from "./service";

const MARKETING_FUNCTIONS_PAGE_PATH = "/employee-portals/marketing-functions";

/**
 * The owner's blind copy of every "submitted" email (owner, 2026-12-05: "Hossam bcc omar gawish"). A
 * named carve-out like the job offer's (offers/owner-copy.ts): the generic send path still adds none.
 */
export const MARKETING_FUNCTIONS_SUBMITTED_OWNER_BCC = ADMIN_STANDING_EMAIL;

type MonthRef = {
  id: string;
  author_hr_id: string;
  month: string;
  status: string;
  submitted_at?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
};

function sheetUrl(authorHrId: string, monthKey: string): string {
  const params = new URLSearchParams({ author: authorHrId, month: monthKey });
  return `${MARKETING_FUNCTIONS_PAGE_PATH}?${params.toString()}`;
}

function toPerson(row: EmployeeDirectoryRow): EmailPerson {
  return {
    hrId: row.hrId,
    name: row.displayName,
    email: pickDeliverableEmail(row.workEmail),
    jobTitle: row.jobTitle,
    managerHrId: row.managerHrId,
    active: isActiveLifecycleStatus(row.employmentStatus),
  };
}

async function directoryPeople(): Promise<EmailPerson[]> {
  return (await getEmployeeDirectoryRows({ includeInactive: true })).map(toPerson);
}

function personOf(people: readonly EmailPerson[], hrId: string | null | undefined): EmailPerson | null {
  const key = canonicalHrIdKey(hrId);
  if (!key) return null;
  return people.find((person) => canonicalHrIdKey(person.hrId) === key) ?? null;
}

/** Bell for the recipient; email only when the audience holds a To. One notice, one outbox row. */
async function sendNotice(input: {
  eventType: string;
  idempotencyKey: string;
  recipientHrId: string;
  subjectHrId: string;
  recordId: string;
  actionUrl: string;
  content: SubmittedEmailContent;
  audience: EmailAudience;
  bellMessage: string;
  bellTitle: string;
  ctaLabel: string;
  tone?: "neutral" | "success" | "warning";
}): Promise<boolean> {
  const recipientHrId = canonicalPersonHrId(input.recipientHrId);
  if (!recipientHrId) return false;
  const withEmail = input.audience.to.length > 0;
  try {
    await createSystemNotification({
      actionUrl: input.actionUrl,
      actorId: "system",
      category: "general",
      channels: withEmail ? ["in_app", "email"] : ["in_app"],
      email: withEmail
        ? {
            bcc: input.audience.bcc,
            cc: input.audience.cc,
            ctaHref: input.actionUrl,
            ctaLabel: input.ctaLabel,
            employeeHrId: input.subjectHrId,
            includeHrInbox: false,
            metrics: [...input.content.metrics, { label: "Status", value: input.content.status }],
            module: "marketing_functions",
            notificationType: "general",
            recipients: input.audience.to,
            subject: input.content.subject,
            summary: input.content.summary,
            title: input.content.title,
            tone: input.tone ?? "neutral",
          }
        : undefined,
      eventType: input.eventType,
      message: input.bellMessage,
      metadata: { idempotencyKey: input.idempotencyKey, monthId: input.recordId },
      module: "marketing_functions",
      priority: "normal",
      recipientHrId,
      recordId: input.recordId,
      subjectHrId: input.subjectHrId,
      title: input.bellTitle,
    });
    return true;
  } catch (error) {
    console.warn("[marketing-functions] a notice could not be created", error);
    return false;
  }
}

/** He submitted his month: his direct manager reviews it — bell and email, CC Marketing Manager, BCC owner. */
export async function notifyMonthSubmitted(month: MonthRef): Promise<number> {
  try {
    const monthKey = monthKeyOf(month.month);
    const title = monthTitle(monthKey);
    const [people, items] = await Promise.all([directoryPeople(), readMonthItemsForNotice(month.id)]);
    const author = personOf(people, month.author_hr_id);
    const manager = personOf(people, author?.managerHrId);
    if (!manager) return 0;
    const authorName = author?.name ?? month.author_hr_id;
    const content = submittedEmailContent({
      authorName,
      items,
      monthTitle: title,
      submittedAtLabel: cairoDateTime(month.submitted_at ?? new Date().toISOString()),
      todayIso: todayInCairo(),
    });
    const sent = await sendNotice({
      actionUrl: sheetUrl(month.author_hr_id, monthKey),
      audience: submittedAudience({
        author,
        manager,
        marketingManager: marketingManagerOf(people),
        ownerBcc: MARKETING_FUNCTIONS_SUBMITTED_OWNER_BCC,
      }),
      bellMessage: `${authorName} submitted the Monthly Marketing Functions sheet for ${title}. It is waiting for your review.`,
      bellTitle: "A Monthly Marketing Functions sheet is waiting for your review",
      content,
      ctaLabel: "Open the sheet",
      eventType: "marketing_functions.month_submitted",
      idempotencyKey: `marketing_functions:submitted:${month.id}:${month.submitted_at ?? ""}`,
      recipientHrId: manager.hrId,
      recordId: month.id,
      subjectHrId: month.author_hr_id,
      tone: "warning",
    });
    return sent ? 1 : 0;
  } catch (error) {
    console.warn("[marketing-functions] the submitted notice could not be prepared", error);
    return 0;
  }
}

/** A reviewer stamped his month Reviewed, or reopened it for him — bell and email to him. */
export async function notifyMonthReviewed(month: MonthRef, decision: "review" | "reopen", reviewerName: string): Promise<number> {
  try {
    const monthKey = monthKeyOf(month.month);
    const title = monthTitle(monthKey);
    const [people, items] = await Promise.all([directoryPeople(), readMonthItemsForNotice(month.id)]);
    const author = personOf(people, month.author_hr_id);
    const content = decisionEmailContent({ decision, items, monthTitle: title, note: month.review_note ?? null, reviewerName });
    const sent = await sendNotice({
      actionUrl: sheetUrl(month.author_hr_id, monthKey),
      audience: decisionAudience(author),
      bellMessage:
        decision === "review"
          ? `${reviewerName} reviewed your Monthly Marketing Functions sheet for ${title}.`
          : `${reviewerName} reopened your Monthly Marketing Functions sheet for ${title} so you can change it.`,
      bellTitle: decision === "review" ? "Your month was reviewed" : "Your month was reopened",
      content,
      ctaLabel: decision === "review" ? "Open the sheet" : "Open the sheet to change it",
      eventType: decision === "review" ? "marketing_functions.month_reviewed" : "marketing_functions.month_reopened",
      idempotencyKey: `marketing_functions:${decision}:${month.id}:${month.reviewed_at ?? new Date().toISOString()}`,
      recipientHrId: month.author_hr_id,
      recordId: month.id,
      subjectHrId: month.author_hr_id,
      tone: decision === "review" ? "success" : "warning",
    });
    return sent ? 1 : 0;
  } catch (error) {
    console.warn("[marketing-functions] the decision notice could not be prepared", error);
    return 0;
  }
}

/** He took his month back before review: his manager's bell only — no email. */
export async function notifyMonthWithdrawn(month: MonthRef): Promise<number> {
  try {
    const monthKey = monthKeyOf(month.month);
    const title = monthTitle(monthKey);
    const people = await directoryPeople();
    const author = personOf(people, month.author_hr_id);
    const manager = personOf(people, author?.managerHrId);
    const managerHrId = canonicalPersonHrId(manager?.hrId ?? "");
    if (!managerHrId) return 0;
    const authorName = author?.name ?? month.author_hr_id;
    await createSystemNotificationForRecipients(
      {
        actionUrl: sheetUrl(month.author_hr_id, monthKey),
        category: "general",
        channels: ["in_app"],
        eventType: "marketing_functions.month_withdrawn",
        message: `${authorName} took the Monthly Marketing Functions sheet for ${title} back to change it. It no longer waits for your review.`,
        metadata: { idempotencyKey: `marketing_functions:withdrawn:${month.id}:${new Date().toISOString()}`, monthId: month.id },
        module: "marketing_functions",
        priority: "normal",
        recordId: month.id,
        subjectHrId: month.author_hr_id,
        title: "A Monthly Marketing Functions sheet was withdrawn",
      },
      [managerHrId],
    );
    return 1;
  } catch (error) {
    console.warn("[marketing-functions] the withdrawn notice could not be created", error);
    return 0;
  }
}

/** Is today (Cairo) the day the summary of last month goes out? The 1st only. */
export function isMonthlySummaryDay(todayIso: string): boolean {
  return todayIso.slice(8, 10) === "01";
}

/**
 * The morning job: on the 1st (Cairo), last month's summary to the Group Product Manager and the
 * Marketing Manager — each their own bell and email, keyed per month and person so a re-run of the
 * morning sends nothing twice. Any other day it does nothing and says so.
 */
export async function runMarketingFunctionsMonthlySummary(
  options: { todayIso?: string } = {},
): Promise<{ skipped: boolean; reason?: string; monthKey?: string; sent: number; authors: number }> {
  const todayIso = options.todayIso ?? todayInCairo();
  if (!isMonthlySummaryDay(todayIso)) {
    return { authors: 0, reason: "Only on the 1st of the month.", sent: 0, skipped: true };
  }
  const monthKey = shiftMonthKey(monthKeyOf(todayIso), -1);
  const title = monthTitle(monthKey);
  const [people, rows] = await Promise.all([directoryPeople(), loadMonthSummaryRows(monthKey)]);
  const recipients = summaryRecipients(people);
  if (recipients.length === 0) {
    return { authors: rows.length, monthKey, reason: "No Group Product Manager or Marketing Manager holds the seat.", sent: 0, skipped: true };
  }
  const content = monthlySummaryContent({ asOfIso: monthStartDate(monthKeyOf(todayIso)), authors: rows, monthTitle: title });
  const pagePath = `${MARKETING_FUNCTIONS_PAGE_PATH}?${new URLSearchParams({ month: monthKey }).toString()}`;
  let sent = 0;
  for (const recipient of recipients) {
    const ok = await sendNotice({
      actionUrl: pagePath,
      audience: { bcc: [], cc: [], to: recipient.email ? [recipient.email] : [] },
      bellMessage: `${content.summary} ${content.status}`,
      bellTitle: `Monthly Marketing Functions · ${title} summary`,
      content,
      ctaLabel: "Open Monthly Marketing Functions",
      eventType: "marketing_functions.monthly_summary",
      idempotencyKey: `marketing_functions:monthly_summary:${monthKey}:${canonicalHrIdKey(recipient.hrId)}`,
      recipientHrId: recipient.hrId,
      recordId: `summary:${monthKey}`,
      subjectHrId: recipient.hrId,
    });
    if (ok) sent += 1;
  }
  return { authors: rows.length, monthKey, sent, skipped: false };
}

/** Is today (Cairo) the day the mid-month reminders go out? The 15th only. */
export function isMidMonthReminderDay(todayIso: string): boolean {
  return todayIso.slice(8, 10) === "15";
}

/**
 * On the 15th (Cairo): each active Product Manager whose month is still a draft with items carrying no
 * status gets one bell and one email, To himself alone, listing those items. Keyed per month and person,
 * so a re-run of the morning sends nothing twice. Any other day it does nothing and says so.
 */
export async function runMarketingFunctionsMidMonthReminders(
  options: { todayIso?: string } = {},
): Promise<{ skipped: boolean; reason?: string; monthKey?: string; sent: number; authors: number }> {
  const todayIso = options.todayIso ?? todayInCairo();
  if (!isMidMonthReminderDay(todayIso)) {
    return { authors: 0, reason: "Only on the 15th of the month.", sent: 0, skipped: true };
  }
  const monthKey = monthKeyOf(todayIso);
  const title = monthTitle(monthKey);
  const [people, rows] = await Promise.all([directoryPeople(), loadMonthSummaryRows(monthKey)]);
  let sent = 0;
  let due = 0;
  for (const row of rows) {
    if (!needsMidMonthReminder(row)) continue;
    const author = personOf(people, row.authorHrId);
    if (!author?.active) continue;
    due += 1;
    const content = midMonthReminderContent({ authorName: row.authorName, items: row.items, monthTitle: title, todayIso });
    const ok = await sendNotice({
      actionUrl: sheetUrl(row.authorHrId, monthKey),
      audience: decisionAudience(author),
      bellMessage: `${content.summary} ${content.status}`,
      bellTitle: `Monthly Marketing Functions · ${title}: set your mid-month statuses`,
      content,
      ctaLabel: "Open my sheet",
      eventType: "marketing_functions.mid_month_reminder",
      idempotencyKey: `marketing_functions:mid_month_reminder:${monthKey}:${canonicalHrIdKey(row.authorHrId)}`,
      recipientHrId: row.authorHrId,
      recordId: `mid-month:${monthKey}:${canonicalHrIdKey(row.authorHrId)}`,
      subjectHrId: row.authorHrId,
      tone: "warning",
    });
    if (ok) sent += 1;
  }
  return { authors: due, monthKey, sent, skipped: false };
}

/**
 * The module's one morning job ("marketing-functions-summary", 07:34 Cairo): the summary on the 1st and
 * the mid-month reminders on the 15th. Each half reports its own result; every other day both skip.
 */
export async function runMarketingFunctionsMorning(options: { todayIso?: string } = {}): Promise<{
  summary: Awaited<ReturnType<typeof runMarketingFunctionsMonthlySummary>>;
  midMonth: Awaited<ReturnType<typeof runMarketingFunctionsMidMonthReminders>>;
  sent: number;
  skipped: boolean;
}> {
  const summary = await runMarketingFunctionsMonthlySummary(options);
  const midMonth = await runMarketingFunctionsMidMonthReminders(options);
  return { midMonth, sent: summary.sent + midMonth.sent, skipped: summary.skipped && midMonth.skipped, summary };
}
