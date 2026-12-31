/**
 * PHOENIX SENDS A NEW STARTER THEIR LOGIN BY ITSELF — who, when and what the Super Admin is told. Pure.
 *
 * Owner, 31 Dec 2026, asked "Should Phoenix send each new starter's login by itself?": "Send logins itself". Until
 * then somebody had to press for each one, and two people starting on 2 January had none two days before.
 *
 * 🔴 ONCE, AND ONLY TO SOMEBODY WHO HAS NEVER BEEN SENT ANYTHING. A second send replaces the first password, so a
 * person already sent a login by hand, by WhatsApp or as a copied link is left to the person who sent it, and one
 * whose email did not leave is reported and never tried again by itself.
 */

import type { NewHirePerson } from "./rules";

/** Recorded as the sender on the audit row, so the page and the log say a person did not press. */
export const STARTER_LOGIN_ACTOR = "system:starter-logins";

/**
 * From three days before the start date. A temporary password works for 7 days (temporary-password.ts), so it still
 * works on the first days at work; sent when the offer is accepted, weeks ahead, it would have run out.
 */
export const STARTER_LOGIN_DAYS_BEFORE = 3;

/** Until a week after it, for somebody whose record was made late. After that it is a person's decision. */
export const STARTER_LOGIN_DAYS_AFTER = 7;

/** A brake, far above a real morning (three starters on 2 Jan 2027). Whoever is left is sent the next morning. */
export const STARTER_LOGIN_MAX_PER_RUN = 10;

/** The two roles whose login never travels to a personal address by itself. */
const NEVER_BY_ITSELF = ["Super Admin", "CEO"];

function shiftDay(day: string, by: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

/** The start dates whose people are due on `today` (a Cairo date), both ends included. */
export function starterLoginWindow(today: string): { from: string; to: string } {
  return { from: shiftDay(today, -STARTER_LOGIN_DAYS_AFTER), to: shiftDay(today, STARTER_LOGIN_DAYS_BEFORE) };
}

export type StarterLoginPerson = NewHirePerson & { alreadySent: boolean };

/** Asked for the list and asked again just before each send. */
export function isDueForStarterLogin(person: StarterLoginPerson, today: string): boolean {
  if (person.alreadySent || !person.isActive || !person.forcePasswordReset || person.isTestPersona) return false;
  if (!person.role || NEVER_BY_ITSELF.includes(person.role)) return false;
  if (String(person.employmentStatus ?? "").trim().toLowerCase() !== "active") return false;
  const hired = String(person.hireDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hired)) return false;
  const { from, to } = starterLoginWindow(today);
  return hired >= from && hired <= to;
}

export type StarterLoginNews = {
  loginId: string;
  name: string;
  role: string;
  /** Already written for a reader, e.g. "2 January 2027". */
  startsOn: string;
  email: string | null;
  outcome: "sent" | "queued" | "no_email" | "not_delivered" | "failed" | "bounced";
  /** One notice per person and event: a second run the same morning, or the next day, says nothing twice. */
  key: string;
};

export function starterLoginTitle(news: StarterLoginNews): string {
  if (news.outcome === "sent") return `Login sent to ${news.name}`;
  if (news.outcome === "bounced") return `${news.name}'s login email came back`;
  if (news.outcome === "queued") return `${news.name}'s login has not left yet`;
  return `${news.name}'s login was not sent`;
}

/** Says what happened and the one thing to do. Never the password. */
export function starterLoginMessage(news: StarterLoginNews): string {
  const starts = `They start on ${news.startsOn}.`;
  if (news.outcome === "sent") return `Phoenix sent the username and a temporary password to ${news.email}. It works for 7 days. ${starts}`;
  if (news.outcome === "bounced") return `The email with the username and temporary password could not be delivered to ${news.email}. Correct the personal email on their employee record, then send the login again. ${starts}`;
  if (news.outcome === "queued") return `The email to ${news.email} did not leave at the first try, and Phoenix is still trying. If they do not have it by tomorrow, send the login again. ${starts}`;
  if (news.outcome === "no_email") return `There is no personal email on their employee record. Add it and Phoenix sends the login the next morning. ${starts}`;
  return `The email to ${news.email} did not leave, and Phoenix will not try again by itself. Send the login again. ${starts}`;
}
