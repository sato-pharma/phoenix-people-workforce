/**
 * New hire mailboxes — every word the notice says, and nothing that reads or writes. Imports only a
 * type, so tests/new-hire-mailbox.test.ts checks what the notice says by running it.
 */

import type { SystemNotificationChannel } from "@/lib/notifications/system";

/** The admin-editable audience key (see role-recipients.ts). Defaults to Super Admin alone. */
export const NEW_HIRE_MAILBOX_AUDIENCE = "new_hire_mailbox_alert" as const;
export const NEW_HIRE_MAILBOX_MODULE = "new_hire_mailbox" as const;
export const NEW_HIRE_MAILBOX_EVENT_TYPE = "employee_added" as const;

/**
 * In-app and Telegram, and NEVER email — the owner's choice when he asked for this on 2026-09-18.
 * Email is also the one channel that makes no sense here: the notice is about a mailbox that does
 * not exist yet. Push is absent because nobody asked for it.
 */
export const NEW_HIRE_MAILBOX_CHANNELS: readonly SystemNotificationChannel[] = ["in_app", "telegram"];

/** The page every notice lands on. The same page serves both shells; /hr/ rewrites onto it. */
const NEW_HIRE_MAILBOX_PATH = "/new-hire-mailboxes" as const;

export function newHireMailboxHref(hrId?: string | null): string {
  const trimmed = String(hrId ?? "").trim();
  return trimmed ? `${NEW_HIRE_MAILBOX_PATH}?hrId=${encodeURIComponent(trimmed)}` : NEW_HIRE_MAILBOX_PATH;
}

/** Turbify's own control panel, for looking at a mailbox by hand: it publishes no API. */
export const TURBIFY_CONTROL_PANEL_URL = "https://ecp.turbify.com/";

/** How early the robot makes a mailbox. Its own limit is ROBOT_MAX_DAYS_BEFORE_HIRE; a test holds them equal. */
export const DAYS_BEFORE_FIRST_DAY = 14;

/** The name the app password is given in Turbify, so it can be found and deleted later. */
const NEW_HIRE_APP_PASSWORD_NAME = "Phoenix email" as const;

export type NewHireMailboxSubject = {
  displayName: string;
  /** The address Phoenix proposes, or the one HR typed. Null when there was nothing to build it from. */
  emailAddress: string | null;
  hireDate: string | null;
  hrId: string;
  jobTitle: string | null;
  lineName: string | null;
  /** Where Turbify's invitation goes. Null when the record has none, undefined when it was not read. */
  personalEmail?: string | null;
};

/** A missing value prints as this rather than as a blank a reader takes for a rendering fault. */
export const NOT_RECORDED = "Not recorded";
export const NO_ADDRESS_YET = "Type one on their employee record";
export const NO_PERSONAL_EMAIL = "No personal email on their record";

function stated(value: string | null | undefined, fallback = NOT_RECORDED): string {
  const text = String(value ?? "").trim();
  return text.length > 0 ? text : fallback;
}

/**
 * A DATE-ONLY value (`employees.hire_date`), which parses as UTC midnight: formatting it in UTC keeps
 * it on its own calendar day. The Cairo rule governs instants, not calendar days.
 */
export function formatHireDate(value: string | null | undefined): string {
  const text = String(value ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return NOT_RECORDED;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC", year: "numeric" })
    .format(new Date(`${text}T00:00:00Z`));
}

/** True when a person must add something before the robot can invite this hire. */
function needsSomething(subject: NewHireMailboxSubject): boolean {
  return !subject.emailAddress || subject.personalEmail === null;
}

export function newHireMailboxTitle(subject: NewHireMailboxSubject): string {
  return needsSomething(subject)
    ? `New employee — company email needed: ${subject.displayName}`
    : `New employee: ${subject.displayName}`;
}

/**
 * The body, read on a phone: who, and what is missing, if anything. Phoenix makes the mailbox and
 * Turbify sends the invitation, so with both addresses on the record there is nothing to do.
 */
export function newHireMailboxMessage(subject: NewHireMailboxSubject): string {
  const who = subject.displayName;
  if (!subject.emailAddress) {
    const both = subject.personalEmail === null
      ? " Add their personal email there too, because the invitation is sent to it."
      : "";
    return `${who} has been added without a company email. Type it on their employee record, and Phoenix makes the mailbox in its next morning run.${both}`;
  }
  if (subject.personalEmail === null) {
    return `${who} has been added without a personal email. Add it to their employee record: Phoenix makes ${subject.emailAddress} and has the invitation sent there, and it waits until there is one.`;
  }
  const where = subject.personalEmail ?? "their personal email";
  return `${who} has been added. Phoenix makes ${subject.emailAddress} in its morning run, from ${DAYS_BEFORE_FIRST_DAY} days before their first day, and Turbify sends the invitation to ${where}. They open it and choose their own password. Nothing for you to do.`;
}

/** The two rows the page words differently once the invitation has gone. */
export const EMAIL_TO_CREATE = "Email to create";
export const INVITATION_GOES_TO = "Invitation goes to";

/** The detail rows the in-app notice carries. No mobile number and no HR id: neither is needed. */
export function newHireMailboxDetails(subject: NewHireMailboxSubject): Array<{ label: string; value: string }> {
  return [
    { label: "Employee", value: subject.displayName },
    { label: "Job title", value: stated(subject.jobTitle) },
    { label: "Line", value: stated(subject.lineName) },
    { label: "Hiring date", value: formatHireDate(subject.hireDate) },
    { label: EMAIL_TO_CREATE, value: stated(subject.emailAddress, NO_ADDRESS_YET) },
    {
      label: INVITATION_GOES_TO,
      value: stated(subject.personalEmail, subject.personalEmail === null ? NO_PERSONAL_EMAIL : NOT_RECORDED),
    },
  ];
}

/** What happens for each new hire, as the page says it above the queue. */
export const NEW_HIRE_MAILBOX_STEPS: readonly string[] = [
  `Every morning Phoenix makes the address on the card in Turbify, from ${DAYS_BEFORE_FIRST_DAY} days before the person's first day.`,
  "Turbify sends the invitation to their own personal email. The card shows where it went and when.",
  "They open it, accept the terms and choose their own password. Nobody at the company sees it.",
  `To read their mail in Phoenix, they make an app password named "${NEW_HIRE_APP_PASSWORD_NAME}" in that mailbox and connect it on My email.`,
];
