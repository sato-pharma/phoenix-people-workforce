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
};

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
  return { callsObserved: withHim.length > 0 ? Math.min(withHim.length, 60) : null, nextVisitDate, specialties };
}
