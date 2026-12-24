/**
 * The current employees with no mailbox on Turbify's list, or with one that was never opened, and the
 * messages that say so (owner, 24 Dec 2026, "Build it", then "Fix their mailboxes").
 *
 * WHY. On 24 Dec a colleague's mailbox was found deleted. Emails to him had bounced for 15 days, and
 * nobody knew. Turbify tells nobody when a mailbox goes, and it keeps a deleted one for 45 days only.
 *
 * The same evening two representatives were found whose mailbox was on the list and had never worked. It
 * was Pending: made two weeks after they joined, and neither of them was ever sent its invitation. Mail to
 * a Pending mailbox bounces with "mailbox not found", so being on the list is not enough.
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

import { MAILBOX_LIST_URL, type MailboxList } from "./mailbox-list";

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
 * Who works here today and has a company address that is not on the list, or is there and was never opened.
 * Dates are Cairo days.
 *
 * Not decided from the new-hire task: on 24 Dec 2026, 45 current employees still carried an open one
 * although their mailbox existed, so skipping those would have left a third of the company unwatched.
 */
export function peopleWithoutMailbox(input: {
  list: MailboxList;
  people: readonly MailboxHolder[];
  todayIso: string;
}): { missing: MailboxHolder[]; neverOpened: MailboxHolder[]; watched: number } {
  const key = (address: string | null) => (address ?? "").trim().toLowerCase();
  const listed = new Set(input.list.addresses.map(key));
  const unopened = new Set(input.list.neverOpened.map(key));
  const settledSince = addDaysToDateOnly(input.todayIso, -NEW_HIRE_GRACE_DAYS) ?? input.todayIso;
  const watched = input.people.filter(
    (person) =>
      isActiveLifecycleStatus(person.employmentStatus)
      && key(person.workEmail).endsWith(`@${COMPANY_MAIL_DOMAIN}`)
      && (!person.hireDate || person.hireDate < settledSince)
      && (!person.lastWorkingDate || person.lastWorkingDate >= input.todayIso),
  );
  return {
    missing: watched.filter((person) => !listed.has(key(person.workEmail))),
    neverOpened: watched.filter((person) => unopened.has(key(person.workEmail))),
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

export function mailboxNeverOpenedNotice(neverOpened: readonly MailboxHolder[]): { message: string; title: string } {
  const one = neverOpened.length === 1;
  return {
    message: [
      one
        ? `${mailboxesInWords(neverOpened)} works here, and this mailbox was made in Turbify but never opened, so every email to it is lost.`
        : `These current employees' mailboxes were made in Turbify but never opened, so every email to them is lost: ${mailboxesInWords(neverOpened)}.`,
      `To fix ${one ? "it" : "one"}, open ${MAILBOX_LIST_URL}, search for the address, press Resend invitation (the envelope) and send it to the person's own personal email. They open the link, accept Yahoo's terms and choose a password.`,
      `This message comes once a week until ${one ? "it is" : "they are"} opened.`,
    ].join("\n\n"),
    title: one ? `${neverOpened[0].displayName}'s company mailbox was never opened` : `${neverOpened.length} company mailboxes were never opened`,
  };
}

/**
 * Compare a complete list with the people who work here, and tell the Super Admin who gets no email.
 *
 * Missing: one message per Cairo week for the same people, and another at once when somebody new goes
 * missing, because a deleted mailbox can be restored for 45 days only. Never opened: one a week whoever is
 * on it, because nothing runs out, and people open theirs one by one.
 * Throws when it cannot do its job, because a quiet answer here would read as "everybody has one".
 */
export async function checkMailboxList(
  list: MailboxList,
  now: Date = new Date(),
): Promise<{ missing: number; neverOpened: number; watched: number }> {
  const people = await getEmployeeDirectoryRows({ includeInactive: true });
  const { missing, neverOpened, watched } = peopleWithoutMailbox({ list, people, todayIso: currentCairoDateOnlyIso(now) });
  if (watched === 0) throw new Error("No current employee with a company address was read, so no mailbox was compared.");

  const week = cairoIsoWeekKey(now.getTime());
  if (missing.length > 0) {
    const who = missing.map((person) => person.hrId).sort().join(",");
    await tellSuperAdmins(mailboxMissingNotice(missing), `employee-mailbox-missing:${week}:${who}`);
  }
  if (neverOpened.length > 0) {
    await tellSuperAdmins(mailboxNeverOpenedNotice(neverOpened), `employee-mailbox-never-opened:${week}`);
  }
  return { missing: missing.length, neverOpened: neverOpened.length, watched };
}

async function tellSuperAdmins({ message, title }: { message: string; title: string }, oncePer: string): Promise<void> {
  const recipients = await resolveSuperAdminRecipients();
  if (recipients.length === 0) throw new Error(`"${title}", and there is nobody to tell: no active Super Admin was found.`);
  await Promise.all(
    recipients.map(({ hrId }) =>
      createSystemNotification({
        actionUrl: MAILBOXES_PAGE,
        actorId: "mailbox-watch",
        // Never email: operator-watch-channel-guard.ts holds the same rule when Telegram fails.
        channels: ["in_app", "telegram", "push"],
        eventType: "employee_mailbox_missing",
        message,
        metadata: { idempotencyKey: `${oncePer}:${hrId}` },
        module: "system",
        priority: "high",
        recipientHrId: hrId,
        telegram: { ctaLabel: "Open Mailboxes", ctaUrl: MAILBOXES_PAGE },
        title,
      }),
    ),
  );
}
