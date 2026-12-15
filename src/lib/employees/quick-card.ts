// The admin topbar's EMPLOYEE QUICK CARD (owner, 9 Dec 2026, picked from "what can i add beside
// calendar and calc"): type part of a name or an HR ID, see who it is — title, where they sit, who
// they report to, when they joined — reach them by email or phone with one tap (owner, 9 Dec 2026:
// "show email and mobile number clickable") — and open their Employee 360.
//
// THE CARD CARRIES NO PAY AND NO ID NUMBER. The full directory row holds salaries, the bank account
// and the national ID; the quick card is a GLANCE, read from a topbar on every admin page, so
// `toQuickCard` copies the fields below by name and nothing else leaves the server. The work email
// and the mobile are on it because he asked for them, and only for people the seat's own directory
// already shows it. A new field reaches the browser only by being written into `EmployeeQuickCard`
// here — pinned by tests/employee-quick-card.test.ts, which fails if a pay, bank or national-ID
// field, or the personal email, appears.
//
// Who may search whom is decided before this file is called, by the employees API's own read check and
// `quickCardPeopleForAccess` (src/lib/employees/quick-card-access.ts).

import { deskCalendarShortDate } from "@/lib/desk-calendar/month-grid";
import { deskDateDifference, deskDifferenceLabel } from "@/lib/desk-calendar/working-days";
import type { EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { canonicalHrIdForDisplay } from "@/lib/hr-id";
import { toDialableLocalMobile } from "@/lib/reports/organogram-whatsapp";

export const QUICK_CARD_LIMIT = 8;
export const QUICK_CARD_MIN_QUERY = 2;
/** A query longer than any name or HR ID is cut, never searched whole. */
export const QUICK_CARD_MAX_QUERY = 80;

export type EmployeeQuickCardSource = Pick<
  EmployeeDirectoryRow,
  | "areaName"
  | "departmentName"
  | "displayName"
  | "employmentStatus"
  | "fullName"
  | "hireDate"
  | "hrId"
  | "jobTitle"
  | "lastWorkingDate"
  | "lineName"
  | "managerName"
  | "mobileNumber"
  | "nickname"
  | "probationEndDate"
  | "resignationDate"
  | "workEmail"
>;

export type EmployeeQuickCard = {
  /** False for a resigned, terminated or never-joined record: shown, but after the current staff. */
  current: boolean;
  /** Nickname-aware, the way every live screen shows a person — never the legal full name. */
  displayName: string;
  /** The work email, or null when none is on record or it is not an address. */
  email: string | null;
  /** `mailto:` for `email`; null with it. */
  emailHref: string | null;
  /** "Hired 12 March 2024", or null when no hire date is on record. */
  hiredLabel: string | null;
  hrId: string;
  jobTitle: string | null;
  managerName: string | null;
  /**
   * An Egyptian mobile in the form a person dials — `01280955558`, its lost leading 0 put back (owner,
   * 9 Dec 2026: seven in ten were stored as `1280955558` by a spreadsheet import). Any other number as
   * it is on record. Null when the field holds no number.
   */
  mobile: string | null;
  /** `tel:` for `mobile`, spaces and dashes out, so a phone dials it; null with `mobile`. */
  mobileHref: string | null;
  /** Department · line · area, whichever of the three are on record. */
  placeLabel: string | null;
  /** "Probation ends 3 January 2027", only while that date is still ahead. */
  probationLabel: string | null;
  /** Null when the viewer's seat cannot open this person's Employee 360: no link rather than a refusal. */
  profileHref: string | null;
  /** "2 years 9 months" — to today for current staff, to the last working day for a leaver. */
  serviceLabel: string | null;
  statusLabel: string;
};

const NOT_CURRENT = new Set(["declined_offer", "historical_payroll_record", "resigned", "system_placeholder", "terminated"]);

/** Somebody who works here now: not resigned, terminated, never joined, or a system record. */
export function isCurrentQuickCardStatus(status: string | null | undefined): boolean {
  return !NOT_CURRENT.has(status ?? "");
}

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  declined_offer: "Declined the offer",
  historical_payroll_record: "Past payroll record",
  resigned: "Resigned",
  system_placeholder: "System record",
  terminated: "Terminated",
};

function statusLabel(status: string | null): string {
  if (!status) return "Status not on record";
  const known = STATUS_LABELS[status];
  if (known) return known;
  const words = status.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Status not on record";
}

/** Lower case, accents off, punctuation to spaces: "Abdel-Rahman" finds "abdel rahman". */
function fold(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** "B-10", "b10" and "B 10" are one HR ID. */
function compactId(text: string | null | undefined): string {
  return (text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isoDay(value: string | null | undefined): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value ?? "");
  return match ? match[1] : null;
}

function serviceLabel(fromIso: string, toIso: string): string | null {
  if (toIso < fromIso) return null;
  const difference = deskDateDifference(fromIso, toIso);
  if (!difference) return null;
  // Days only matter in the first month; after that "2 years 9 months" is what a person says.
  return deskDifferenceLabel(difference.years || difference.months ? { ...difference, days: 0 } : difference);
}

/** A work email that a mail app can open: one @, something on both sides, no spaces. */
function contactEmail(value: string | null | undefined): string | null {
  const email = (value ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** The digits a phone dials (a leading + kept), or null when fewer than six are on record. */
function dialable(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 6) return null;
  return (raw.startsWith("+") ? "+" : "") + digits;
}

/** The one place a directory row becomes what the browser is sent. Fields are copied by name. */
export function toQuickCard(row: EmployeeQuickCardSource, todayIso: string, opensProfile = true): EmployeeQuickCard {
  const current = isCurrentQuickCardStatus(row.employmentStatus);
  const hire = isoDay(row.hireDate);
  const leftOn = isoDay(row.lastWorkingDate) ?? isoDay(row.resignationDate);
  const serviceEnd = current ? todayIso : leftOn;
  const probationEnd = isoDay(row.probationEndDate);
  const place = [row.departmentName, row.lineName, row.areaName].map((part) => part?.trim()).filter(Boolean);
  const shownId = canonicalHrIdForDisplay(row.hrId) ?? row.hrId;
  const email = contactEmail(row.workEmail);
  // The repair every other reader of this column uses (WhatsApp, password links, the organogram);
  // a number it cannot read with confidence is shown as stored, never "repaired" by a guess.
  const localMobile = toDialableLocalMobile(row.mobileNumber);
  const dial = localMobile ?? dialable(row.mobileNumber);
  return {
    current,
    displayName: row.displayName?.trim() || row.fullName,
    email,
    emailHref: email ? `mailto:${email}` : null,
    hiredLabel: hire ? `Hired ${deskCalendarShortDate(hire)}` : null,
    hrId: shownId,
    jobTitle: row.jobTitle?.trim() || null,
    managerName: row.managerName?.trim() || null,
    mobile: dial ? (localMobile ?? (row.mobileNumber ?? "").trim()) : null,
    mobileHref: dial ? `tel:${dial}` : null,
    placeLabel: place.length ? place.join(" · ") : null,
    probationLabel: current && probationEnd && probationEnd >= todayIso ? `Probation ends ${deskCalendarShortDate(probationEnd)}` : null,
    profileHref: opensProfile ? `/employee-360/${encodeURIComponent(shownId)}` : null,
    serviceLabel: hire && serviceEnd ? serviceLabel(hire, serviceEnd) : null,
    statusLabel: statusLabel(row.employmentStatus),
  };
}

/**
 * How well a row answers the query, lower is better; null for no match.
 *   0 — the HR ID exactly ("b10" finds B-10)
 *   1 — the start of an HR ID, when the query has a digit in it ("cn-00" finds CN-0013)
 *   2 — the name starts with the query
 *   3 — every word of the query starts a word of the name ("moh ali")
 *   4 — every word of the query is somewhere in the name
 */
function matchScore(row: EmployeeQuickCardSource, foldedQuery: string, idQuery: string, hasDigit: boolean): number | null {
  const id = compactId(row.hrId);
  if (idQuery && id === idQuery) return 0;
  if (hasDigit && idQuery.length >= 2 && id.startsWith(idQuery)) return 1;
  if (!foldedQuery) return null;
  const names = [row.displayName, row.fullName, row.nickname].map(fold).filter(Boolean);
  if (names.some((name) => name.startsWith(foldedQuery))) return 2;
  const terms = foldedQuery.split(" ");
  const words = names.join(" ").split(" ");
  if (terms.every((term) => words.some((word) => word.startsWith(term)))) return 3;
  const haystack = names.join(" ");
  if (terms.every((term) => haystack.includes(term))) return 4;
  return null;
}

/** The best matches for a query, current staff ahead of leavers at the same score, at most `limit`. */
export function findEmployeeQuickCards(
  rows: readonly EmployeeQuickCardSource[],
  query: string,
  todayIso: string,
  limit: number = QUICK_CARD_LIMIT,
  opensProfile: (row: EmployeeQuickCardSource) => boolean = () => true,
): EmployeeQuickCard[] {
  const trimmed = query.slice(0, QUICK_CARD_MAX_QUERY).trim();
  if (trimmed.length < QUICK_CARD_MIN_QUERY) return [];
  const foldedQuery = fold(trimmed);
  const idQuery = compactId(trimmed);
  const hasDigit = /\d/.test(trimmed);
  const scored: Array<{ card: EmployeeQuickCard; score: number }> = [];
  for (const row of rows) {
    const score = matchScore(row, foldedQuery, idQuery, hasDigit);
    if (score === null) continue;
    scored.push({ card: toQuickCard(row, todayIso, opensProfile(row)), score });
  }
  scored.sort(
    (left, right) =>
      left.score - right.score ||
      Number(right.card.current) - Number(left.card.current) ||
      left.card.displayName.localeCompare(right.card.displayName, "en"),
  );
  return scored.slice(0, Math.max(0, limit)).map((entry) => entry.card);
}
