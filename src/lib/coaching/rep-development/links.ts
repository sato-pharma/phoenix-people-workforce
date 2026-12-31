// THE DOORS REP DEVELOPMENT OPENS ONTO THE MODULES AROUND IT, AND THE LIST'S FILTERS (owner, 9 Dec
// 2026: "combo boxes for searches, filters, links to needed modules … functional, usable, and easy").
//
// A door is shown only when THREE things hold, and the destination page still asks its own gate:
//   1. the viewer holds the destination's permission (the page resolves `grants` with canAccess);
//   2. the destination's own navigation row names his role in this shell (system-navigation.ts);
//   3. he is not the Medical Rep the forms are about. The Team Coaching Skills Survey is never shown
//      to the person rated (owner and OF-0006, 2026-10-31), so the rep is offered no door at all.
//
// PURE: no database, no session. Pinned by tests/rep-development-links.test.ts, which also proves
// every address here is a real page.

import type { PhoenixRole } from "@/lib/auth/permissions";

import {
  isRepDevelopmentStepKey,
  repDevelopmentStepOwners,
  repDevelopmentSteps,
  type RepDevelopmentStepOwner,
} from "@/lib/coaching/rep-development/next-step";
import {
  competencySurveyTitle,
  fieldCoachingTitle,
  repDevelopmentStatus,
  repDevelopmentTabs,
} from "@/lib/coaching/rep-development/vocabulary";

export type RepDevelopmentLinkGrants = {
  /** employee_profile:read */
  employeeProfile: boolean;
  /** coaching_skills_survey:read */
  skillsSurvey: boolean;
  /** crm_visits:read */
  kpis: boolean;
  /** coaching:read */
  coaching: boolean;
};

export type RepDevelopmentModuleLinkKey = "employee360" | "skillsSurvey" | "kpis" | "coachingReports";

export type RepDevelopmentModuleLink = {
  key: RepDevelopmentModuleLinkKey;
  label: string;
  href: string;
  /** What the viewer finds there, in a few words. */
  note: string;
};

const portalSurveyRoles: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>([
  "District Manager",
  "Regional Manager",
  "National Sales Manager",
  "Training Manager",
]);
const portalTeamCoachingRoles: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["District Manager", "National Sales Manager"]);
const adminKpiRoles: ReadonlySet<PhoenixRole> = new Set<PhoenixRole>(["Super Admin", "SFE Manager", "CEO"]);

function personPath(base: string, hrId: string | null | undefined): string {
  return hrId ? `${base}/${encodeURIComponent(hrId)}` : base;
}

/**
 * The related modules this viewer is offered, in reading order. With `repHrId` the two modules that
 * have a page per person open on that Medical Rep; without it they open on their own list.
 */
export function repDevelopmentModuleLinks(input: {
  variant: "portal" | "admin";
  role: PhoenixRole;
  /** The viewer is the Medical Rep the forms are about. */
  isRep: boolean;
  grants: RepDevelopmentLinkGrants;
  repHrId?: string | null;
}): RepDevelopmentModuleLink[] {
  if (input.isRep) return [];
  const { variant, role, grants, repHrId } = input;
  const portal = variant === "portal";
  const links: RepDevelopmentModuleLink[] = [];

  if (grants.employeeProfile) {
    links.push({
      href: personPath(portal ? "/employee-portals/employee-360" : "/employee-360", repHrId),
      key: "employee360",
      label: "Employee 360",
      note: repHrId ? "This rep's sales, visits and record in one report" : "Any rep's sales, visits and record in one report",
    });
  }
  if (grants.skillsSurvey && (!portal || portalSurveyRoles.has(role))) {
    links.push({
      href: personPath(portal ? "/employee-portals/coaching-skills-survey" : "/coaching/skills-survey", repHrId),
      key: "skillsSurvey",
      label: "Coaching Skills Survey",
      note: repHrId ? "This rep's quarterly skills rating" : "The quarterly skills rating of each team",
    });
  }
  if (grants.kpis && (portal ? portalSurveyRoles.has(role) : adminKpiRoles.has(role))) {
    links.push({
      href: portal ? "/employee-portals/kpis" : "/admin/kpis",
      key: "kpis",
      label: "KPIs",
      note: "Call rate, coverage and frequency per rep",
    });
  }
  if (grants.coaching) {
    if (!portal) {
      links.push({ href: "/coaching", key: "coachingReports", label: "Coaching Evaluations", note: "The earlier coaching reports, kept to read" });
    } else if (role === "Training Manager") {
      links.push({
        href: "/employee-portals/training-manager/field-coaching",
        key: "coachingReports",
        label: "Field Coaching",
        note: "The earlier coaching reports, kept to read",
      });
    } else if (portalTeamCoachingRoles.has(role)) {
      links.push({
        href: "/employee-portals/coaching",
        key: "coachingReports",
        label: "Team Coaching Reports",
        note: "The earlier coaching reports, kept to read",
      });
    }
  }
  return links;
}

// ─── The list's filters ───────────────────────────────────────────────────────

/** What the list is filtered on. Every key is optional; an absent one filters nothing. */
export type RepDevelopmentListFilters = {
  line?: string;
  manager?: string;
  district?: string;
  /** "with" a Field Coaching Report this year, "without" one, or "overdue" for a visit (./settings.ts). */
  coaching?: "with" | "without" | "overdue";
  /** A status key of the Competency Survey. */
  competency?: string;
  /** A status key of the appraisal. */
  appraisal?: string;
  /** The next step: "mine" (the viewer's own), "none" (nothing waiting), or one step's key. */
  action?: string;
};

export const repDevelopmentFilterKeys = ["line", "manager", "district", "coaching", "competency", "appraisal", "action"] as const;
export type RepDevelopmentFilterKey = (typeof repDevelopmentFilterKeys)[number];

/** The slice of a list row the filters read. */
export type RepDevelopmentFilterRow = {
  lineName: string | null;
  managerName: string | null;
  districtName: string | null;
  coaching: { count: number; overdue?: boolean };
  competency: string;
  appraisal: { status: string };
  next: { key: string; mine: boolean } | null;
};

/** The filters an address carries. An unknown or empty value is dropped, never guessed. */
export function parseRepDevelopmentFilters(read: (key: string) => string | null | undefined): RepDevelopmentListFilters {
  const filters: RepDevelopmentListFilters = {};
  for (const key of repDevelopmentFilterKeys) {
    const value = (read(key) ?? "").trim();
    if (!value) continue;
    if (key === "coaching") {
      if (value === "with" || value === "without" || value === "overdue") filters.coaching = value;
      continue;
    }
    if (key === "action") {
      if (value === "mine" || value === "none" || isRepDevelopmentStepKey(value)) filters.action = value;
      continue;
    }
    filters[key] = value;
  }
  return filters;
}

export function repDevelopmentRowMatches(row: RepDevelopmentFilterRow, filters: RepDevelopmentListFilters): boolean {
  if (filters.line && row.lineName !== filters.line) return false;
  if (filters.manager && row.managerName !== filters.manager) return false;
  if (filters.district && row.districtName !== filters.district) return false;
  if (filters.coaching === "with" && row.coaching.count === 0) return false;
  if (filters.coaching === "without" && row.coaching.count > 0) return false;
  if (filters.coaching === "overdue" && !row.coaching.overdue) return false;
  if (filters.competency && row.competency !== filters.competency) return false;
  if (filters.appraisal && row.appraisal.status !== filters.appraisal) return false;
  if (filters.action === "mine" && !row.next?.mine) return false;
  if (filters.action === "none" && row.next !== null) return false;
  if (filters.action && filters.action !== "mine" && filters.action !== "none" && row.next?.key !== filters.action) return false;
  return true;
}

/** The distinct values a filter can offer, A to Z. A filter with fewer than two is not worth showing. */
export function repDevelopmentFilterValues(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    const text = (value ?? "").trim();
    if (text) seen.add(text);
  }
  return [...seen].sort((left, right) => left.localeCompare(right));
}

/** The address query for a set of filters, in a fixed order, with the year kept when it is not the latest. */
export function repDevelopmentFilterQuery(filters: RepDevelopmentListFilters, year?: number | null): string {
  const params = new URLSearchParams();
  if (year) params.set("year", String(year));
  for (const key of repDevelopmentFilterKeys) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  return params.toString();
}

function statusWords(key: string): string {
  return Object.hasOwn(repDevelopmentStatus, key) ? repDevelopmentStatus[key as keyof typeof repDevelopmentStatus] : key;
}

/**
 * The filters in words, for the sheet a filtered list is saved as: a file that is silent about its
 * filter is one somebody later reads as the whole team. With no filter it says so.
 */
export function describeRepDevelopmentFilters(filters: RepDevelopmentListFilters, year: number): string {
  const parts: string[] = [];
  if (filters.line) parts.push(`Line: ${filters.line}`);
  if (filters.manager) parts.push(`District Manager: ${filters.manager}`);
  if (filters.district) parts.push(`District: ${filters.district}`);
  if (filters.coaching === "with") parts.push(`${fieldCoachingTitle}: with a report in ${year}`);
  if (filters.coaching === "without") parts.push(`${fieldCoachingTitle}: no report yet in ${year}`);
  if (filters.coaching === "overdue") parts.push(`${fieldCoachingTitle}: visit overdue`);
  if (filters.competency) parts.push(`${competencySurveyTitle}: ${statusWords(filters.competency)}`);
  if (filters.appraisal) parts.push(`${repDevelopmentTabs.appraisal}: ${statusWords(filters.appraisal)}`);
  if (filters.action === "mine") parts.push("Next step: waiting for the person who saved this file");
  else if (filters.action === "none") parts.push("Next step: nothing waiting");
  else if (filters.action && isRepDevelopmentStepKey(filters.action)) parts.push(`Next step: ${repDevelopmentSteps[filters.action].label}`);
  return parts.length === 0 ? "No filter: every Medical Representative the reader can open" : `Filters: ${parts.join("; ")}`;
}

// ─── The list as an Excel sheet ───────────────────────────────────────────────
// What is saved is what is showing: the same rows, in the same order. An average, a rating and a
// count of days are never added down the rows.

export const repDevelopmentExportColumns: Array<{ key: string; label: string; numeric?: boolean; excludeFromTotal?: boolean; width?: number }> = [
  { key: "name", label: "Medical Representative", width: 30 },
  { key: "line", label: "Line", width: 16 },
  { key: "district", label: "District", width: 22 },
  { key: "manager", label: "District Manager", width: 28 },
  { key: "reports", label: "Coaching reports", numeric: true, width: 16 },
  { key: "average", label: "Coaching average", numeric: true, excludeFromTotal: true, width: 16 },
  { key: "lastVisit", label: "Last visit", width: 14 },
  { key: "daysSinceVisit", label: "Days since last visit", numeric: true, excludeFromTotal: true, width: 18 },
  { key: "overdue", label: "Coaching overdue", width: 16 },
  { key: "competency", label: competencySurveyTitle, width: 28 },
  { key: "appraisal", label: repDevelopmentTabs.appraisal, width: 28 },
  { key: "finalRating", label: "Final rating", numeric: true, excludeFromTotal: true, width: 12 },
  { key: "rating", label: "Rating", width: 24 },
  { key: "nextStep", label: "Next step", width: 44 },
];

const appraisalExportKeys: ReadonlySet<string> = new Set(["appraisal", "finalRating", "rating"]);

/** The sheet's columns for this viewer: without the appraisal's three where it is closed to him (access.ts). */
export function repDevelopmentExportColumnsFor(appraisalOpen: boolean): typeof repDevelopmentExportColumns {
  return appraisalOpen ? repDevelopmentExportColumns : repDevelopmentExportColumns.filter((column) => !appraisalExportKeys.has(column.key));
}

/** The slice of a list row the sheet reads. */
export type RepDevelopmentExportSource = {
  name: string;
  lineName: string | null;
  districtName: string | null;
  managerName: string | null;
  coaching: { count: number; average: number | null; lastVisitDate: string | null; overdue?: boolean; daysSinceVisit?: number | null };
  competency: string;
  appraisal: { status: string; finalRating: number | null; rating: string | null; provisional: boolean };
  next: { label: string; owner: RepDevelopmentStepOwner } | null;
};

/**
 * One rep as a row of the sheet. A figure that does not exist is an empty cell, never a zero. The
 * next step always names whose it is — "waiting for you" means nothing once the file is passed on.
 */
export function repDevelopmentExportRow(rep: RepDevelopmentExportSource): Record<string, string | number | null> {
  return {
    appraisal: statusWords(rep.appraisal.status),
    average: rep.coaching.average,
    competency: statusWords(rep.competency),
    daysSinceVisit: rep.coaching.daysSinceVisit ?? null,
    district: rep.districtName ?? "",
    finalRating: rep.appraisal.finalRating,
    lastVisit: rep.coaching.lastVisitDate ?? "",
    line: rep.lineName ?? "",
    manager: rep.managerName ?? "",
    name: rep.name,
    nextStep: rep.next ? `${repDevelopmentStepOwners[rep.next.owner]}: ${rep.next.label}` : "Nothing waiting",
    overdue: rep.coaching.overdue ? "Overdue" : "",
    rating: rep.appraisal.rating ? `${rep.appraisal.rating}${rep.appraisal.provisional ? " (provisional)" : ""}` : "",
    reports: rep.coaching.count,
  };
}

// ─── The list's order ─────────────────────────────────────────────────────────

/** The orders the list can be read in. "name" is the default and is never written in the address. */
export const repDevelopmentSorts = {
  name: "Name, A to Z",
  fewestReports: "Fewest coaching reports first",
  lowestAverage: "Lowest coaching average first",
  longestSinceVisit: "Longest since the last visit first",
} as const;
export type RepDevelopmentSort = keyof typeof repDevelopmentSorts;

export function parseRepDevelopmentSort(value: string | null | undefined): RepDevelopmentSort {
  return value && Object.hasOwn(repDevelopmentSorts, value) ? (value as RepDevelopmentSort) : "name";
}

type SortRow = { name: string; coaching: { count: number; average: number | null; lastVisitDate: string | null } };

/**
 * The list in the chosen order. A rep with nothing to compare (no report, no average, no visit) comes
 * FIRST in the three "needs attention" orders: he is the one the manager is looking for. Ties fall
 * back to the name, so the order never shuffles between two readings.
 */
export function sortRepDevelopmentRows<T extends SortRow>(rows: readonly T[], sort: RepDevelopmentSort): T[] {
  const byName = (left: T, right: T) => left.name.localeCompare(right.name);
  const sorted = [...rows];
  if (sort === "fewestReports") return sorted.sort((left, right) => left.coaching.count - right.coaching.count || byName(left, right));
  if (sort === "lowestAverage") {
    return sorted.sort(
      (left, right) => (left.coaching.average ?? -1) - (right.coaching.average ?? -1) || byName(left, right),
    );
  }
  if (sort === "longestSinceVisit") {
    return sorted.sort(
      (left, right) => (left.coaching.lastVisitDate ?? "").localeCompare(right.coaching.lastVisitDate ?? "") || byName(left, right),
    );
  }
  return sorted.sort(byName);
}

// ─── Addresses ────────────────────────────────────────────────────────────────

/**
 * An address with the tab and the year it carries; the first tab and the latest year are the bare
 * address. `report` names the coaching report to open ("new", "draft", "latest" or an id) and is
 * carried only onto the Field Coaching tab, the one form that has reports.
 */
export function repDevelopmentHref(baseHref: string, query: { tab?: string; year?: number; report?: string }): string {
  const params = new URLSearchParams();
  const onCoaching = !query.tab || query.tab === "coaching";
  if (!onCoaching && query.tab) params.set("tab", query.tab);
  if (query.year) params.set("year", String(query.year));
  if (query.report && onCoaching) params.set("report", query.report);
  const text = params.toString();
  return text ? `${baseHref}?${text}` : baseHref;
}

/** The reps before and after one in the list, for the record's Previous and Next. */
export function repDevelopmentNeighbours<T extends { hrId: string }>(
  reps: readonly T[],
  hrId: string,
): { previous: T | null; next: T | null; position: number | null } {
  const index = reps.findIndex((rep) => rep.hrId === hrId);
  if (index < 0) return { next: null, position: null, previous: null };
  return { next: reps[index + 1] ?? null, position: index + 1, previous: reps[index - 1] ?? null };
}
