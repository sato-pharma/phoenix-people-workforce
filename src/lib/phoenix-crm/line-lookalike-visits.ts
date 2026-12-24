/**
 * Phoenix CRM — the rep's own visits on a "Same customer, other line" card (owner, 2026-12-24: "Add the
 * visits"): how near the first row's own visits were to the place the other line validated, so the Super
 * Admin sees on the card what he used to ask for one pair at a time.
 *
 * 🔴 THE FIRST ROW'S OWN VISITS ONLY — the caller reads `phoenix_crm_visits` by that row's customer id. The
 * other line's visits would prove the other line's customer, never this one.
 * 🔴 WHOSE VISIT IT WAS IS SAID. A visit by a rep who does not hold the list now is never put under the name of
 * the one who does (2026-12-24: seven were confirmed on a reason that named the wrong rep's visits).
 * 🔴 IT INFORMS, IT DECIDES NOTHING — no pair is listed, ordered, graded or hidden by it.
 *
 * Pure and screen-free. Account: docs/phoenix-crm-line-lookalikes.md, "The rep's own visits".
 */

import { distanceMeters, formatDistance, isUsableFix, type GeoPoint } from "@/lib/phoenix-crm/geo";
import { onTwoDecimalGrid } from "@/lib/phoenix-crm/trusted-point-rules";
import { formatPhoenixLongDate } from "@/lib/i18n/format";

/** One visit to the first row's customer, as stored. */
export type LookalikeVisit = {
  /** `personKey` of who made it; null when the row names nobody. */
  personHrId: string | null;
  /** The visit's own day, YYYY-MM-DD. */
  visitDate: string;
  lat: number | null;
  lon: number | null;
  /** Copied from the old CRM (iReports360). */
  fromOldCrm: boolean;
};

/** One person's visits, in a sentence. */
export type LookalikeVisitNote = {
  /** `own`: a rep who holds the first row's list now (either of the two, on a shared seat). `other`: anybody
   *  else. `nobody`: a vacant list with no visit at all. */
  whose: "own" | "other" | "nobody";
  text: string;
};

/** Where a visit was, or null: no reading, outside Egypt, or an old-CRM point rounded to about 1 km. */
function pointOf(visit: LookalikeVisit): GeoPoint | null {
  if (visit.lat === null || visit.lon === null || !isUsableFix(visit.lat, visit.lon)) return null;
  if (visit.fromOldCrm && onTwoDecimalGrid(visit.lat, visit.lon)) return null;
  return { lat: visit.lat, lon: visit.lon };
}

function sentence(name: string, visits: ReadonlyArray<LookalikeVisit>, places: ReadonlyArray<GeoPoint>): string {
  const measured = visits
    .flatMap((visit) => {
      const point = pointOf(visit);
      return point && places.length > 0 ? [{ visit, metres: Math.min(...places.map((place) => distanceMeters(point, place))) }] : [];
    })
    // The nearest first; of two as near, the later.
    .sort((left, right) => left.metres - right.metres || right.visit.visitDate.localeCompare(left.visit.visitDate));
  const count = visits.length;
  if (measured.length === 0) return `${name}: ${count === 1 ? "1 visit" : `${count} visits`}, with no usable location.`;

  const nearest = measured[0];
  const day = `${formatPhoenixLongDate(nearest.visit.visitDate)}${nearest.visit.fromOldCrm ? " (old CRM)" : ""}`;
  const distance = formatDistance(nearest.metres);
  if (count === 1) return `${name}: 1 visit, on ${day}, ${distance} from the validated place.`;

  const unmeasured = count - measured.length;
  return [
    `${name}: ${count} visits. The closest, on ${day}, was ${distance} from the validated place`,
    measured.length > 1 ? `, the farthest ${formatDistance(measured[measured.length - 1].metres)}` : "",
    unmeasured > 0 ? `; ${unmeasured} with no usable location` : "",
    ".",
  ].join("");
}

/**
 * What the card says about visits: one note per person, the list's own rep first. A rep with none says so;
 * a vacant list with nobody's visits says that nobody has visited.
 */
export function lookalikeVisitNotes(input: {
  visits: ReadonlyArray<LookalikeVisit>;
  /** `personKey`s of everyone who holds the first row's territory now; empty when it is vacant. */
  holders: ReadonlyArray<string>;
  /** The validated places the pair would copy or join. */
  places: ReadonlyArray<GeoPoint>;
  nameOf: (hrId: string | null) => string;
}): LookalikeVisitNote[] {
  if (input.holders.length === 0 && input.visits.length === 0) return [{ whose: "nobody", text: "Nobody has visited this customer yet." }];
  const byPerson = new Map<string | null, LookalikeVisit[]>();
  for (const visit of input.visits) byPerson.set(visit.personHrId, [...(byPerson.get(visit.personHrId) ?? []), visit]);

  const own = input.holders.map((holder): LookalikeVisitNote => {
    const visits = byPerson.get(holder) ?? [];
    const name = input.nameOf(holder);
    return { whose: "own", text: visits.length > 0 ? sentence(name, visits, input.places) : `${name}: no visit yet.` };
  });
  const others = [...byPerson]
    .filter(([person]) => person === null || !input.holders.includes(person))
    .sort((left, right) => right[1].length - left[1].length)
    .map(([person, visits]): LookalikeVisitNote => ({ whose: "other", text: sentence(input.nameOf(person), visits, input.places) }));
  return [...own, ...others];
}
