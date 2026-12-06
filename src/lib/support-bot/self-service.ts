// Phoenix Support — the everyday questions the bot answers by itself (Phase 2 of docs/phoenix-support.md).
// Pure: the shapes of what is looked up and the small rules about them. No I/O, no clock, no model.
//
// 🔒 EVERY FACT IS THE PERSON'S OWN, READ AT THE MOMENT IT IS SENT, BY THE FUNCTION THEIR OWN PHOENIX PAGE
// USES. The bot keeps no copy and works nothing out for itself, so it can never disagree with the screen.
// The reads are in `self-service-live.ts`; the desk reaches them through `SupportSelfServicePorts`, so the
// whole flow runs in a test with no database.
//
// 🔒 NO FIGURE OF ANYBODY'S PAY IS EVER ONE OF THESE FACTS. A payslip question is answered with the address
// of the person's own Payslips page and nothing else (owner's plan: "a link, never a figure").
//
// 🔒 AN UNREADABLE FACT IS `null`, NEVER A ZERO. A leave balance that could not be read is said to be
// unreadable, with the page that shows it — a wrong "0 days" would be believed.
//
// THE BOT DOES NOT SEND THE PASSWORD-RESET CODE ITSELF, ON PURPOSE. Phoenix's own page asks for the code when
// the person types who they are, and asking cancels every earlier code — so one sent from the chat would be
// dead the moment the page opened. The bot gives the address and the steps; the page sends the code to the
// work address on record, exactly as it does for everybody.

/** What stands between a person and signing in, as their own account records it. */
export type SupportSignInState = {
  /** When a lock after several wrong passwords ends, as an ISO time; null when the account is not locked. */
  lockedUntil: string | null;
  /** Phoenix is waiting for this person to choose a password of their own. */
  mustChoosePassword: boolean;
  /** The temporary password they were sent has run out. */
  temporaryPasswordExpired: boolean;
};

/** One of the person's own requests, in the words their Phoenix page uses. Never an amount of money. */
export type SupportRequestLine = {
  /** The status as the page prints it ("Pending manager approval"). */
  status: string;
  /** The day it was sent, as a Cairo date (YYYY-MM-DD), or null when the record carries none. */
  submittedOn: string | null;
  /** What it is, as the page titles it ("Annual leave · 3 days"). */
  title: string;
};

/** A request of the person's that cannot move: the one who must decide it is no longer with the company. */
export type SupportStuckRequest = {
  title: string;
  /** The name of the person it waits on, for the owner's ticket only. Never sent to the employee. */
  waitingOn: string | null;
};

export type SupportRequestsReading = { requests: SupportRequestLine[]; stuck: SupportStuckRequest | null };

/** The live reads. Each returns null when the fact could not be read, and none of them throws. */
export type SupportSelfServicePorts = {
  /** Annual-leave days the person can ask for today, by the leave module's own function. */
  leaveBalanceDays(hrId: string): Promise<number | null>;
  /** The Product Managers of the person's own line, by name. Empty when the line has none on record. */
  productManagers(hrId: string): Promise<string[] | null>;
  requests(hrId: string): Promise<SupportRequestsReading | null>;
  signInState(hrId: string): Promise<SupportSignInState | null>;
};

/** Where each answer points, as the portal's own menu links it. */
export const SUPPORT_SELF_SERVICE_PATHS = {
  leaveReport: "/employee-portals/vacation-report",
  passwordReset: "/password-reset",
  payslips: "/employee-portals/payslips",
  reportIt: "/employee-portals/report-it",
  requests: "/employee-portals/approvals-hub",
} as const;

/** How many of the person's requests one message lists; the page behind the link holds the rest. */
export const SUPPORT_REQUESTS_SHOWN = 5;

/** True while a lock is still running. A lock in the past, or an unreadable time, is not a lock. */
export function supportSignInLocked(state: SupportSignInState, now: Date): boolean {
  const until = state.lockedUntil ? Date.parse(state.lockedUntil) : Number.NaN;
  return Number.isFinite(until) && until > now.getTime();
}

const CAIRO_CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" });

/** "14:35" on Cairo's clock for an ISO time; empty for a time that is not one. Server-side text only. */
export function supportCairoClock(iso: string | null | undefined): string {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? CAIRO_CLOCK.format(new Date(at)) : "";
}

/** A balance as a person reads it: whole days plainly, a half day as it is, never a rounding of either. */
export function supportLeaveDaysLabel(days: number): string {
  const safe = Number.isFinite(days) && days > 0 ? days : 0;
  return Number.isInteger(safe) ? String(safe) : String(Math.round(safe * 100) / 100);
}

/** The person's latest requests, one a line, newest first as the port returned them. */
export function supportRequestLines(requests: readonly SupportRequestLine[]): string {
  return requests
    .slice(0, SUPPORT_REQUESTS_SHOWN)
    .map((request) => `• ${request.title} — ${request.status}${request.submittedOn ? ` (${request.submittedOn})` : ""}`)
    .join("\n");
}

/** Product Managers as the reply names them: one a line. */
export function supportManagerLines(names: readonly string[]): string {
  return [...new Set(names.map((name) => name.trim()).filter(Boolean))].map((name) => `• ${name}`).join("\n");
}
