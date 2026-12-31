/**
 * Prospection — which places of the open map become pins for one territory: those standing in its own area, less
 * what his line does not visit, and everybody on any of our reps' lists. Pure; only the server calls it.
 *
 * 🔴 LEAVING OUT ONE TOO MANY IS THE CHEAP MISTAKE. A prospect missing from the map costs a rep one idea; one of our own
 * customers offered as new is what the owner asked never to see ("I want the doctors not in our reps list").
 */

import { nameFinder, samePersonNameWord, withoutSpecialityWords } from "@/lib/phoenix-crm/signboard-name-spelling";
import { personNameWords } from "@/lib/phoenix-crm/signboard-rules";
import { normalizeSpeciality } from "@/lib/phoenix-crm/speciality-list";
import { runSteps } from "@/lib/platform/yield-to-event-loop";
import { placeWords } from "@/lib/prospection/open-places";
import { isUnproven, lineVisits, type Prospect, type ProspectRow } from "@/lib/prospection/rules";

type Point = { lat: number; lon: number };

export type ProspectBrick = Point & { areaCode: string | null; areaName: string | null; brickName: string | null };
/** The areas on the map: one rep's, or every area of a region. */
export type AreaCodes = ReadonlySet<string>;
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
export const SHARED_POINT_KM = 0.05;
/** His whole name this near is him, at this door or another of his. */
const SAME_PERSON_KM = 3;
/** Two of his names this near is him: the open map often drops the middle one. */
const SAME_DOOR_KM = 0.5;
/** The open map's hospital pins sit a median 46 m from ours, so this near is the same building whatever each calls it. */
const SAME_BUILDING_KM = 0.1;

const KM_PER_DEGREE = 111.32;

export function kmBetween(a: Point, b: Point): number {
  // Not Math.hypot, which is several times slower and is asked here a million times.
  const north = (b.lat - a.lat) * KM_PER_DEGREE;
  const east = (b.lon - a.lon) * KM_PER_DEGREE * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(north * north + east * east);
}

function isIn(brick: ProspectBrick, areas: AreaCodes): boolean {
  return brick.areaCode !== null && areas.has(brick.areaCode);
}

/** A brick is astray when this many bricks round it are all of other areas and its own area is this much farther off. */
const STRAY_NEIGHBOURS = 5;
const STRAY_TIMES_FARTHER = 3;

/**
 * The bricks whose pin can be trusted. 🔴 On 25 Dec 2026 seven of 698 stood in another town (الزهور of Nasr City in
 * downtown Cairo, كفر الشراقوة of Dakahlia 3 47 km from its area), and each one pulled another rep's doctors into its
 * own area. One is known by standing alone: it decides nothing here, for its own area or for anybody else's.
 */
export function withoutStrays<Brick extends ProspectBrick>(bricks: readonly Brick[]): Brick[] {
  return bricks.filter((brick) => {
    const nearest: number[] = [];
    let ownKm = Number.POSITIVE_INFINITY;
    for (const other of bricks) {
      if (other === brick) continue;
      const km = kmBetween(brick, other);
      if (other.areaCode === brick.areaCode) ownKm = Math.min(ownKm, km);
      if (nearest.length < STRAY_NEIGHBOURS || km < nearest[nearest.length - 1]) {
        nearest.push(km);
        nearest.sort((left, right) => left - right);
        nearest.length = Math.min(nearest.length, STRAY_NEIGHBOURS);
      }
    }
    return ownKm === Number.POSITIVE_INFINITY || nearest.length < STRAY_NEIGHBOURS || ownKm <= STRAY_TIMES_FARTHER * nearest[nearest.length - 1];
  });
}

/** The box to read: his bricks and the reach around them. Null when none of his bricks has a place on the map. */
export function areaBox(bricks: readonly ProspectBrick[], areas: AreaCodes): { east: number; north: number; south: number; west: number } | null {
  const own = bricks.filter((brick) => isIn(brick, areas));
  if (own.length === 0) return null;
  const lats = own.map((brick) => brick.lat);
  const lons = own.map((brick) => brick.lon);
  const lat = PROSPECT_REACH_KM / KM_PER_DEGREE;
  const lon = PROSPECT_REACH_KM / (KM_PER_DEGREE * Math.cos((Math.max(...lats) * Math.PI) / 180));
  return { east: Math.max(...lons) + lon, north: Math.max(...lats) + lat, south: Math.min(...lats) - lat, west: Math.min(...lons) - lon };
}

/** His brick for a point, or null when a brick of another area is nearer: every rep keeps his own area. */
export function ownBrick(point: Point, bricks: readonly ProspectBrick[], areas: AreaCodes): ProspectBrick | null {
  let own: ProspectBrick | null = null;
  let ownKm = Number.POSITIVE_INFINITY;
  let otherKm = Number.POSITIVE_INFINITY;
  for (const brick of bricks) {
    const km = kmBetween(point, brick);
    if (isIn(brick, areas)) {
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
  const same = (left: string, right: string) => left === right || samePersonNameWord(left, right);
  const byGivenName = Map.groupBy(people, (customer) => customer.names[0]);
  const findGiven = nameFinder(byGivenName.keys());
  /** Our people whose given name this word is, in either script: worked out once a word. */
  const calledThis = new Map<string, typeof people>();
  const called = (word: string) => {
    const known = calledThis.get(word);
    if (known) return known;
    const found = findGiven(word).flatMap((name) => byGivenName.get(name) ?? []);
    calledThis.set(word, found);
    return found;
  };
  const nearest = (place: Point, points: readonly Point[]) => (points.length === 0 ? null : Math.min(...points.map((point) => kmBetween(place, point))));

  const isOurBuilding = (place: Point & { kind: ProspectRow["kind"] }, words: readonly string[]) =>
    buildings.some((building) => {
      // Most of them stand streets away: the latitude alone says so.
      if (building.points.length > 0 && building.points.every((point) => Math.abs(point.lat - place.lat) * KM_PER_DEGREE > SAME_DOOR_KM)) return false;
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

type ProspectsInput = {
  areas: AreaCodes;
  bricks: readonly ProspectBrick[];
  customers: readonly ListedCustomer[];
  lineCode: string | null;
  places: readonly ProspectRow[];
};

export function buildProspects(input: ProspectsInput): { onOurLists: number; places: Prospect[] } {
  return runSteps(buildProspectsSteps(input));
}

/** The same, with a place to pause before each place of the map. */
export function* buildProspectsSteps(input: ProspectsInput): Generator<void, { onOurLists: number; places: Prospect[] }> {
  const isListed = ourListsMatcher(input.customers);
  // A brick a reach beyond the farthest place can be nobody's nearest.
  const box = areaBox(input.bricks, input.areas);
  if (!box) return { onOurLists: 0, places: [] };
  const [south, north, west, east] = [2 * box.south - box.north, 2 * box.north - box.south, 2 * box.west - box.east, 2 * box.east - box.west];
  const bricks = input.bricks.filter((brick) => brick.lat > south && brick.lat < north && brick.lon > west && brick.lon < east);
  const places: Prospect[] = [];
  let onOurLists = 0;
  for (const { release: _release, ...place } of input.places) {
    yield;
    if (isUnproven(place) || !lineVisits(input.lineCode, place.speciality)) continue;
    const brick = ownBrick(place, bricks, input.areas);
    if (!brick) continue;
    if (isListed(place)) {
      onOurLists += 1;
      continue;
    }
    places.push({ ...place, area: input.areas.size > 1 ? brick.areaName : null, brick: brick.brickName });
  }
  return { onOurLists, places };
}
