/**
 * Who a page means when it holds an HR ID or a printed name, and the small helpers every Fino source shares. Server only.
 */
import { resolveNavigationMode, type AccessContext } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import { resolveEmployee360VisibleRows } from "@/lib/employee-360/access";
import { getEmployeeDirectoryRows, type EmployeeDirectoryRow } from "@/lib/employees/employee-directory";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logStructured } from "@/lib/observability/log";

import type { FinoWho } from "./answers.ts";
import type { FinoQuestionId } from "./questions.ts";
import type { FinoAnswer, FinoText } from "./types.ts";
import { jobText } from "./words.ts";

/** One question being answered: who asks, on which Cairo day, and where this person's own menu keeps a page. */
export type Ask = {
  access: AccessContext;
  /** Empty only while the owner looks at an office seat, which has nobody in it (View as Seat). */
  hrId: string;
  /** The address of the question's page on this person's own side of Phoenix: the admin menu or the employee portal. */
  page: (id: FinoQuestionId) => string;
  today: string;
  /** The month (`2026-11`) or the day (`2026-12-28`) the person chose, already checked. Absent: the question's own. */
  when?: string;
};

/** `may` is the page's own gate. `answer` calls the page's own function, and throws when it could not be read. */
export type Source = { answer: (ask: Ask) => Promise<FinoAnswer>; may: (access: AccessContext) => Promise<boolean> };

export const inPortal = (access: AccessContext) => resolveNavigationMode(access) === "employee-portal";

/** Read as every key here is, by `canonicalHrIdKey`. */
export const CEO_HR_ID = canonicalHrIdKey("AA");

export type People = {
  /** A person by HR ID. `fallback` is the name the page holds, for somebody who is not in the directory. */
  who: (hrId: string | null | undefined, fallback?: { job?: string | null; name?: string | null }) => FinoWho;
  /** Somebody the page gives by a printed name only, display or full. */
  named: (name: string | null | undefined) => FinoText | null;
};

export async function loadPeople(access: AccessContext): Promise<People> {
  const rows = await getEmployeeDirectoryRows({ includeInactive: true });
  const byId = new Map<string, EmployeeDirectoryRow>();
  const byName = new Map<string, FinoText>();
  const opens = await opensEmployee360(access, rows);
  for (const row of rows) {
    const key = canonicalHrIdKey(row.hrId);
    if (key) byId.set(key, row);
    // A page prints the display name or the full one; Fino says the display name for both.
    for (const name of [row.fullName, row.displayName]) if (name?.trim()) byName.set(name.trim().toLowerCase(), nameOf(row));
  }
  return {
    named: (name) => {
      const text = String(name ?? "").trim();
      return text ? byName.get(text.toLowerCase()) ?? { ar: text, en: text } : null;
    },
    who: (hrId, fallback) => {
      const row = byId.get(canonicalHrIdKey(hrId) ?? "");
      if (row) return { href: opens(row.hrId) ? profileHref(access, row.hrId) : null, job: jobText(row.jobTitle, row.gender), name: nameOf(row) };
      const name = fallback?.name?.trim() || "—";
      return { href: null, job: jobText(fallback?.job), name: { ar: name, en: name } };
    },
  };
}

/** Whose Employee 360 this person can open: a name is a link only where the page behind it opens. */
async function opensEmployee360(access: AccessContext, rows: EmployeeDirectoryRow[]): Promise<(hrId: string) => boolean> {
  if (isPageFencedForRole(access.role, "/employee-360")) return () => false;
  if (access.scope === "system" || access.role === "Super Admin") return () => true;
  const visible = new Set((await resolveEmployee360VisibleRows(rows, access)).map((row) => canonicalHrIdKey(row.hrId)));
  return (hrId) => visible.has(canonicalHrIdKey(hrId));
}

export const nameOf = (row: Pick<EmployeeDirectoryRow, "displayName" | "nameAr">): FinoText => ({ ar: row.nameAr?.trim() || row.displayName, en: row.displayName });
export const profileHref = (access: AccessContext, hrId: string) => `${inPortal(access) ? "/employee-portals" : ""}/employee-360/${encodeURIComponent(hrId)}`;

/** The job offers this person may hear about: the Talent Acquisition seat never sees somebody who applied to HR itself. */
export async function offersFor(access: AccessContext) {
  const [{ listOffers }, { fenceApplies, isHrTitledInterview }] = await Promise.all([import("@/lib/offers/service"), import("@/lib/recruitment/workspace/fence")]);
  const offers = await listOffers();
  return fenceApplies(access) ? offers.filter((offer) => !isHrTitledInterview(offer.title)) : offers;
}

/** The Cairo day of a stored moment; a plain day stays the day it is. */
export const cairoDay = (moment: string) => (/^\d{4}-\d{2}-\d{2}$/.test(moment) ? moment : currentCairoDateOnlyIso(new Date(moment)));

/** A page that did not answer. The person is told; this line is for whoever looks at why. */
export function unreadable(what: string, error: unknown) {
  logStructured("WARNING", "Fino could not read a page", {
    context: { reason: String((error as { message?: unknown } | null)?.message ?? error), what },
    labels: { event: "fino_source_unreadable" },
  });
}
