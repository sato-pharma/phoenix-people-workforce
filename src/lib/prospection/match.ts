/**
 * Prospection — which places of the open map become pins for one territory: those standing in its own area, less
 * everybody on any of our reps' lists. Pure; only the server calls it.
 *
 * 🔴 LEAVING OUT ONE TOO MANY IS THE CHEAP MISTAKE. A prospect missing from the map costs a rep one idea; one of our own
 * customers offered as new is what the owner asked never to see ("I want the doctors not in our reps list").
 */

import { samePersonNameWord, withoutSpecialityWords } from "@/lib/phoenix-crm/signboard-name-spelling";
import { personNameWords } from "@/lib/phoenix-crm/signboard-rules";
import { normalizeSpeciality } from "@/lib/phoenix-crm/speciality-list";
import { placeWords } from "@/lib/prospection/open-places";
import { LINE_SPECIALITIES, type Prospect, type ProspectRow } from "@/lib/prospection/rules";

type Point = { lat: number; lon: number };

export type ProspectBrick = Point & { areaCode: string | null; brickName: string | null };
export type ListedCustomer = {
  /** On an AM list: a hospital or another account, so a building and not a person. */
  building: boolean;
  name: string;
  points: readonly Point[];
  speciality: string | null;
};

/** Farther than this from his nearest brick is nobody's visit, even with no other brick nearer. */
export const PROSPECT_REACH_KM = 20;
/** A few dozen bricks share a town's own point; one of his among them counts as his. */
const SHARED_POINT_KM = 0.05;
/** His whole name this near is him, at this door or another of his. */
const SAME_PERSON_KM = 3;
/** Two of his names this near is him: the open map often drops the middle one. */
const SAME_DOOR_KM = 0.5;
/** The open map's hospital pins sit a median 46 m from ours, so this near is the same building whatever each calls it. */
const SAME_BUILDING_KM = 0.1;

export function kmBetween(a: Point, b: Point): number {
  return Math.hypot((b.lat - a.lat) * 111.32, (b.lon - a.lon) * 111.32 * Math.cos((a.lat * Math.PI) / 180));
}

/** The box to read: his bricks and the reach around them. Null when none of his bricks has a place on the map. */
export function areaBox(bricks: readonly ProspectBrick[], areaCode: string): { east: number; north: number; south: number; west: number } | null {
  const own = bricks.filter((brick) => brick.areaCode === areaCode);
  if (own.length === 0) return null;
  const lats = own.map((brick) => brick.lat);
  const lons = own.map((brick) => brick.lon);
  const lat = PROSPECT_REACH_KM / 111.32;
  const lon = PROSPECT_REACH_KM / (111.32 * Math.cos((Math.max(...lats) * Math.PI) / 180));
  return { east: Math.max(...lons) + lon, north: Math.max(...lats) + lat, south: Math.min(...lats) - lat, west: Math.min(...lons) - lon };
}

/** His brick for a point, or null when a brick of another area is nearer: every rep keeps his own area. */
export function ownBrick(point: Point, bricks: readonly ProspectBrick[], areaCode: string): ProspectBrick | null {
  let own: ProspectBrick | null = null;
  let ownKm = Number.POSITIVE_INFINITY;
  let otherKm = Number.POSITIVE_INFINITY;
  for (const brick of bricks) {
    const km = kmBetween(point, brick);
    if (brick.areaCode === areaCode) {
      if (km < ownKm) {
        ownKm = km;
        own = brick;
      }
    } else if (km < otherKm) otherKm = km;
  }
  return own && ownKm <= PROSPECT_REACH_KM && ownKm <= otherKm + SHARED_POINT_KM ? own : null;
}

function personWords(name: string): string[] {
  return withoutSpecialityWords(personNameWords(name).map((entry) => entry.word), (word) => word).filter((word) => word.length > 1);
}

/** How many of his names the place carries, each once and in his own order, from his given name on. */
function namesInOrder(ours: readonly string[], theirs: readonly string[], same: (left: string, right: string) => boolean): { inARow: boolean; shared: number } {
  let best = { inARow: false, shared: 0 };
  for (let start = 0; start < theirs.length; start += 1) {
    if (!same(ours[0], theirs[start])) continue;
    let shared = 1;
    let at = start;
    let inARow = true;
    for (const name of ours.slice(1)) {
      const next = theirs.findIndex((word, index) => index > at && same(name, word));
      if (next < 0) continue;
      if (next !== at + 1) inARow = false;
      at = next;
      shared += 1;
    }
    if (shared > best.shared) best = { inARow, shared };
  }
  return best;
}

/** A matcher over our lists, prepared once: the same few hundred names are asked about every place of an area. */
export function ourListsMatcher(customers: readonly ListedCustomer[]): (place: Pick<ProspectRow, "kind" | "lat" | "lon" | "name" | "speciality">) => boolean {
  const buildings = customers.filter((customer) => customer.building).map((customer) => ({ points: customer.points, words: placeWords(customer.name) }));
  const people = customers
    .filter((customer) => !customer.building)
    .map((customer) => ({ names: personWords(customer.name), points: customer.points, speciality: normalizeSpeciality(customer.speciality) }))
    .filter((customer) => customer.names.length >= 2);
  const byGivenName = Map.groupBy(people, (customer) => customer.names[0]);
  /** Our people whose given name this word is, in either script: worked out once a word, for it is the slow question. */
  const calledThis = new Map<string, typeof people>();
  const called = (word: string) => {
    const known = calledThis.get(word);
    if (known) return known;
    const found = [...byGivenName].filter(([given]) => given === word || samePersonNameWord(given, word)).flatMap(([, group]) => group);
    calledThis.set(word, found);
    return found;
  };
  const same = (left: string, right: string) => left === right || samePersonNameWord(left, right);
  const nearest = (place: Point, points: readonly Point[]) => (points.length === 0 ? null : Math.min(...points.map((point) => kmBetween(place, point))));

  const isOurBuilding = (place: Point & { kind: ProspectRow["kind"] }, words: readonly string[]) =>
    buildings.some((building) => {
      const km = nearest(place, building.points);
      if (km !== null && km > SAME_DOOR_KM) return false;
      if (place.kind === "hospital" && km !== null && km <= SAME_BUILDING_KM) return true;
      // Known by the words that say which one: all of one name inside the other, and the very same words when ours has no place.
      const shared = building.words.filter((word) => words.includes(word)).length;
      if (shared === 0) return false;
      return km === null ? shared === building.words.length && shared === words.length : shared === building.words.length || shared === words.length;
    });

  return (place) => {
    if (place.kind !== "doctor" && isOurBuilding(place, placeWords(place.name))) return true;
    if (place.kind === "hospital") return false;
    const theirs = personWords(place.name);
    return new Set(theirs.flatMap(called)).values().some((customer) => {
      const km = nearest(place, customer.points);
      if (km !== null && km > SAME_PERSON_KM) return false;
      const { inARow, shared } = namesInOrder(customer.names, theirs, same);
      if (shared < 2) return false;
      if (shared === customer.names.length && (km !== null || shared >= 3)) return true;
      // Two names alone are many men, so what he treats must not say otherwise.
      if (customer.speciality && place.speciality && customer.speciality !== place.speciality) return false;
      return km === null ? shared === customer.names.length && inARow : km <= SAME_DOOR_KM;
    });
  };
}

export function buildProspects(input: {
  areaCode: string;
  bricks: readonly ProspectBrick[];
  customers: readonly ListedCustomer[];
  lineCode: string | null;
  places: readonly ProspectRow[];
}): { onOurLists: number; places: Prospect[] } {
  const isListed = ourListsMatcher(input.customers);
  const line = LINE_SPECIALITIES[input.lineCode ?? ""];
  const places: Prospect[] = [];
  let onOurLists = 0;
  for (const { release: _release, ...place } of input.places) {
    const brick = ownBrick(place, input.bricks, input.areaCode);
    if (!brick) continue;
    if (isListed(place)) {
      onOurLists += 1;
      continue;
    }
    places.push({ ...place, brick: brick.brickName, fits: place.speciality === null || !line || line.includes(place.speciality) });
  }
  return { onOurLists, places };
}
