// THE FIELD COACHING REPORT FILLS ITSELF FROM PHOENIX CRM WHERE IT CAN (owner, 13 Dec 2026, part B:
// "fast to fill in on a phone"). Three of the paper's boxes are facts the system already holds:
//
//   No. of calls observed   the rep's visits logged that day with this District Manager on them —
//                           beside him (manager / senior / product manager) or ticked as a companion
//   Specialties visited     those visits' customers' specialties, most visited first; a pharmacy
//                           counts as "Pharmacy"
//   Next coaching visit     his next planned day with this rep in his weekly plan, after this visit
//
// Every one is a SUGGESTION: the screen puts it only into an empty box, says where it came from, and he
// may change it. A day with no such visit suggests nothing rather than a zero.
//
// PURE: no database. The reads are ./prefill-reader.ts. Pinned by tests/rep-development-coaching-polish.test.ts.

import { hrIdsMatch } from "@/lib/hr-id";
import { normalizeSpeciality, PHARMACY_SPECIALITY } from "@/lib/phoenix-crm/speciality-list";

export type FieldCoachingPrefill = {
  /** Null when no visit that day had him on it. */
  callsObserved: number | null;
  /** "Pediatrics, Pharmacy" — empty when there is nothing to suggest. */
  specialties: string;
  /** His next planned day with the rep after this visit, or null. */
  nextVisitDate: string | null;
  /**
   * THE DAYS HE WAS ON THE REP'S VISITS (owner, 20 Dec 2026: "the number of visits of the day of the double
   * visit she went with him"). The last DOUBLE_VISIT_DAYS_BACK days, newest first, each with how many of the
   * rep's visits had the coach on them and whether he already holds a report for it. A new report opens on the
   * newest one not reported, and a day with no double visit offers them.
   */
  doubleVisitDays: DoubleVisitDay[];
};

export type DoubleVisitDay = { date: string; visits: number; reported: boolean };

/** How far back the double-visit days are read: about a month of field work. */
export const DOUBLE_VISIT_DAYS_BACK = 31;

/** One of the rep's visits in the window, with its day. */
export type DatedPrefillVisit = { date: string; partnerHrIds: ReadonlyArray<string | null> };

/** The days the coach was on the rep's visits, newest first; a day counts only the visits with him. */
export function buildDoubleVisitDays(input: {
  coachHrId: string;
  visits: readonly DatedPrefillVisit[];
  /** The days he already holds a report for this rep on (a "not held" report excluded). */
  reportedDates: readonly string[];
}): DoubleVisitDay[] {
  const counts = new Map<string, number>();
  for (const visit of input.visits) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(visit.date)) continue;
    if (!visit.partnerHrIds.some((hrId) => hrIdsMatch(hrId, input.coachHrId))) continue;
    counts.set(visit.date, (counts.get(visit.date) ?? 0) + 1);
  }
  const reported = new Set(input.reportedDates);
  return [...counts.entries()]
    .sort((left, right) => right[0].localeCompare(left[0]))
    .map(([date, visits]) => ({ date, reported: reported.has(date), visits }));
}

/** "Sun 14 Dec · 6 visits", built from the date's own digits (no clock, no time zone). */
export function doubleVisitDayLabel(day: Pick<DoubleVisitDay, "date" | "visits">): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.date);
  if (!match) return "";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const weekday = weekdays[new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))).getUTCDay()];
  return `${weekday} ${Number(match[3])} ${months[Number(match[2]) - 1]} · ${day.visits} ${day.visits === 1 ? "visit" : "visits"}`;
}

/**
 * The day a NEW report opens on: the newest double visit he has not reported, or null to keep the day it
 * opened on. Only for a report not yet saved, not opened from an owed day, whose date he has not touched.
 */
export function suggestedVisitDate(days: readonly DoubleVisitDay[], openedOn: string): string | null {
  const day = days.find((entry) => !entry.reported && entry.date <= openedOn);
  return day && day.date !== openedOn ? day.date : null;
}

/** One of the rep's visits that day, as the reader hands it over. */
export type PrefillVisit = {
  listType: string | null;
  speciality: string | null;
  /** Everyone on the visit beside the rep: manager, senior, product manager and every companion. */
  partnerHrIds: ReadonlyArray<string | null>;
};

/** One half-day of the District Manager's weekly plans. */
export type PrefillPlanHalf = { date: string; kind: string; repHrId: string | null };

function specialityOf(visit: PrefillVisit): string | null {
  if ((visit.listType ?? "").toLowerCase().startsWith("pharm")) return PHARMACY_SPECIALITY;
  return normalizeSpeciality(visit.speciality);
}

export function buildFieldCoachingPrefill(input: {
  coachHrId: string;
  repHrId: string;
  visitDate: string;
  visits: readonly PrefillVisit[];
  planHalves: readonly PrefillPlanHalf[];
  doubleVisitDays?: DoubleVisitDay[];
}): FieldCoachingPrefill {
  const withHim = input.visits.filter((visit) => visit.partnerHrIds.some((hrId) => hrIdsMatch(hrId, input.coachHrId)));
  const counts = new Map<string, number>();
  for (const visit of withHim) {
    const speciality = specialityOf(visit);
    if (speciality) counts.set(speciality, (counts.get(speciality) ?? 0) + 1);
  }
  const specialties = [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([name]) => name)
    .join(", ")
    .slice(0, 300);
  const nextVisitDate =
    input.planHalves
      .filter((half) => half.kind === "with_rep" && half.date > input.visitDate && hrIdsMatch(half.repHrId, input.repHrId))
      .map((half) => half.date)
      .sort()[0] ?? null;
  return {
    callsObserved: withHim.length > 0 ? Math.min(withHim.length, 60) : null,
    doubleVisitDays: input.doubleVisitDays ?? [],
    nextVisitDate,
    specialties,
  };
}
