/**
 * The current employees with no mailbox on Turbify's list, and the message that says so (owner, 24 Dec
 * 2026, "Build it").
 *
 * WHY. On 24 Dec a colleague's mailbox was found deleted. Emails to him had bounced for 15 days, and
 * nobody knew. Turbify tells nobody when a mailbox goes, and it keeps a deleted one for 45 days only.
 *
 * This half runs on the WEBSITE. The robot service reads the console and posts the list here
 * (mailbox-watch-pass.ts), because it holds no Telegram token: a notice raised there is recorded as
 * skipped and never retried.
 */

import { addDaysToDateOnly } from "@/lib/date-only";
import {
  getEmployeeDirectoryRows,
  isActiveLifecycleStatus,
  type EmployeeDirectoryRow,
} from "@/lib/employees/employee-directory";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { COMPANY_MAIL_DOMAIN } from "@/lib/new-hire-mailbox/address";
import { createSystemNotification } from "@/lib/notifications/system";
import { cairoIsoWeekKey } from "@/lib/observability/search-console-index-watch";
import { resolveSuperAdminRecipients } from "@/lib/private-calendar/notify-admin";

import { MAILBOX_LIST_URL } from "./mailbox-list";

/** A joiner's mailbox is still being made. The New Hire Mailboxes page carries them until then. */
export const NEW_HIRE_GRACE_DAYS = 14;

/** Named in the message; the rest are counted, so Telegram never cuts the end off (TELEGRAM_MESSAGE_MAX). */
const NAMED_AT_MOST = 20;

export const MAILBOXES_PAGE = "/mailbox-offboarding";

export type NamedMailbox = { displayName: string; workEmail: string | null };

/** "A (a@…), B (b@…) and 4 more". */
export function mailboxesInWords(mailboxes: readonly NamedMailbox[]): string {
  const named = mailboxes.slice(0, NAMED_AT_MOST).map((one) => `${one.displayName} (${one.workEmail})`);
  const rest = mailboxes.length - named.length;
  return `${named.join(", ")}${rest > 0 ? ` and ${rest} more` : ""}`;
}

export type MailboxHolder = Pick<
  EmployeeDirectoryRow,
  "displayName" | "employmentStatus" | "hireDate" | "hrId" | "lastWorkingDate" | "workEmail"
>;

/**
 * Who works here today and has a company address that is not on the list. Dates are Cairo days.
 *
 * Not decided from the new-hire task: on 24 Dec 2026, 45 current employees still carried an open one
 * although their mailbox existed, so skipping those would have left a third of the company unwatched.
 */
export function peopleWithoutMailbox(input: {
  addresses: readonly string[];
  people: readonly MailboxHolder[];
  todayIso: string;
}): { missing: MailboxHolder[]; watched: number } {
  const listed = new Set(input.addresses.map((address) => address.trim().toLowerCase()));
  const settledSince = addDaysToDateOnly(input.todayIso, -NEW_HIRE_GRACE_DAYS) ?? input.todayIso;
  const watched = input.people.filter(
    (person) =>
      isActiveLifecycleStatus(person.employmentStatus)
      && (person.workEmail ?? "").trim().toLowerCase().endsWith(`@${COMPANY_MAIL_DOMAIN}`)
      && (!person.hireDate || person.hireDate < settledSince)
      && (!person.lastWorkingDate || person.lastWorkingDate >= input.todayIso),
  );
  return {
    missing: watched.filter((person) => !listed.has((person.workEmail ?? "").trim().toLowerCase())),
    watched: watched.length,
  };
}

/** Written as sentences: Telegram sends a system notice as one block, so a line per person would run together. */
export function mailboxMissingNotice(missing: readonly MailboxHolder[]): { message: string; title: string } {
  const one = missing.length === 1;
  return {
    message: [
      one
        ? `Turbify has no mailbox for ${mailboxesInWords(missing)}, who works here, so every email to them is lost.`
        : `Turbify has no mailbox for these current employees, so every email to them is lost: ${mailboxesInWords(missing)}.`,
      `A mailbox deleted in the last 45 days can be restored at ${MAILBOX_LIST_URL} by pressing Email user, typing the address, pressing Save, then restore.`,
      `This message comes once a week until ${one ? "it is" : "they are"} back.`,
    ].join("\n\n"),
    title: one ? `${missing[0].displayName} has no company mailbox` : `${missing.length} current employees have no company mailbox`,
  };
}

/**
 * Compare a complete list with the people who work here, and tell the Super Admin who is missing.
 *
 * One message per Cairo week for the same people; somebody new going missing sends another at once.
 * Throws when it cannot do its job, because a quiet answer here would read as "everybody has one".
 */
export async function checkMailboxList(
  addresses: readonly string[],
  now: Date = new Date(),
): Promise<{ missing: number; watched: number }> {
  const people = await getEmployeeDirectoryRows({ includeInactive: true });
  const { missing, watched } = peopleWithoutMailbox({ addresses, people, todayIso: currentCairoDateOnlyIso(now) });
  if (watched === 0) throw new Error("No current employee with a company address was read, so no mailbox was compared.");
  if (missing.length === 0) return { missing: 0, watched };

  const recipients = await resolveSuperAdminRecipients();
  if (recipients.length === 0) {
    throw new Error(`${missing.length} current employee(s) have no mailbox and there is nobody to tell: no active Super Admin was found.`);
  }
  const who = missing.map((person) => person.hrId).sort().join(",");
  const { message, title } = mailboxMissingNotice(missing);
  await Promise.all(
    recipients.map(({ hrId }) =>
      createSystemNotification({
        actionUrl: MAILBOXES_PAGE,
        actorId: "mailbox-watch",
        // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
        channels: ["in_app", "telegram", "push"],
        eventType: "employee_mailbox_missing",
        message,
        metadata: { idempotencyKey: `employee-mailbox-missing:${cairoIsoWeekKey(now.getTime())}:${who}:${hrId}` },
        module: "system",
        priority: "high",
        recipientHrId: hrId,
        telegram: { ctaLabel: "Open Mailboxes", ctaUrl: MAILBOXES_PAGE },
        title,
      }),
    ),
  );
  return { missing: missing.length, watched };
}
