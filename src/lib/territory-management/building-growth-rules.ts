/**
 * Territory Management — which bricks gained the most buildings, year by year (owner, 24 Dec 2026: "which bricks
 * gained the most buildings each year from 2016 to 2023, to see where new clinics and pharmacies open"). Rules
 * only, no I/O: the reader is `building-growth.ts`, the table `geo_open_building_counts`.
 *
 * THE DATA. Google Open Buildings 2.5D Temporal (CC BY 4.0) counts the buildings a satellite sees on 30 June of
 * every year from 2016 to 2023. Nothing exists before or after, so a "year" here is the twelve months to 30 June.
 * It is a MARKET fact, like the population beside it: it never touches AM, PM or Pharmacies, and a new building
 * is not a new clinic — it is the place to go and look for one.
 *
 * 🔴 "NEW" IS COUNTED ON GROUND THAT WAS OPEN OR NEARLY OPEN IN 2016, NEVER ON GROUND ALREADY FULL. Measured on the
 * whole country, 24 Dec 2026: where a ten-hectare cell already held 200 buildings the yearly reading swings by up to
 * half a million buildings with the quality of the picture, both ways, and buries the growth. Ranked on every
 * building, the bricks that led the odd years trailed the even ones (rank correlation -0.25); on open ground (under
 * 20 buildings a cell) the same bricks lead both (+0.40), and they are the new cities. So a district already half
 * built in 2016 reads low, and the screen says so. Account: docs/open-building-counts.md.
 *
 * 🔴 A BRICK HAS A PIN, NOT AN OUTLINE. A building belongs to the NEAREST placed brick in force, asked of every
 * brick in Egypt and never only of the ones on screen (a neighbour left out would hand its buildings to them),
 * and only within `BUILDING_BRICK_REACH_KM`. Farther than that no brick is credited, and the biggest of those places
 * are listed by name of the brick nearest to them: over half of Egypt's new building stands there, the most of it
 * beside the New Administrative Capital, so a ranking of bricks alone would hide the first place to look.
 *
 * 🔴 A PLACE WHERE ONE YEAR BROUGHT HALF OF IT OR MORE IS NOT A TOWN. Solar parks and greenhouses are put up at once and
 * are read as buildings (Benban: 64% in one year); a town grows over all seven (none measured above about a third).
 * Such a place is left out of that list, and the screen says so.
 *
 * 🔴 A BRICK WITH NO USABLE PIN, OR WITH NO BUILDING COUNTED AROUND IT, IS NAMED, NEVER SHOWN AS ZERO. Google has no
 * picture of North Sinai, so Arish reads nothing at all; two city pins a few metres apart can leave one with nothing.
 */

import { runSteps } from "@/lib/platform/yield-to-event-loop";
import type { UnlocatedBrick } from "@/lib/territory-management/service";

/** Each year's picture is of 30 June. */
export const BUILDING_YEARS = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023] as const;

export const BUILDING_FIRST_YEAR = BUILDING_YEARS[0];
export const BUILDING_LAST_YEAR = BUILDING_YEARS[BUILDING_YEARS.length - 1];

/** Buildings on ground open or nearly open in 2016: one figure per year of `BUILDING_YEARS`, in that order. */
export type BuildingCounts = number[];

/** What stands somewhere: the open ground year by year, and every building there in the last year, on any ground. */
export type BuildingFigures = { counts: BuildingCounts; all: number };

/** A year of the seven that can gain on the one before it, or the whole stretch. */
export type GrowthPeriod = number | "all";

export const GROWTH_PERIODS: readonly GrowthPeriod[] = ["all", ...BUILDING_YEARS.slice(1)];

/** A building farther than this from every placed brick is nobody's. */
export const BUILDING_BRICK_REACH_KM = 10;

export const BUILDING_SOURCE =
  "Buildings from Google Open Buildings 2.5D Temporal (CC BY 4.0), counted from Copernicus Sentinel-2 satellite pictures.";

export type BuildingCell = BuildingFigures & { lat: number; lng: number };
export type GrowthPin = { brickId: string; lat: number; lng: number };

export type GrowthBrick = BuildingFigures & {
  brickId: string;
  brickName: string;
  areaCode: string;
  areaName: string;
  regionCode: string;
  regionName: string;
};

/** Why a brick is not ranked: its pin is no use, or no building was counted nearest to it. */
export type UnrankedReason = UnlocatedBrick["reason"] | "uncounted";

export type GrowthUnrankedBrick = Omit<GrowthBrick, keyof BuildingFigures> & { reason: UnrankedReason };

export type BuildingGrowthView = {
  /** The buildings or the bricks could not be read: the screen says so in words and ranks nothing. */
  unavailable: boolean;
  note: string | null;
  bricks: GrowthBrick[];
  /** Bricks of the line that cannot be measured: named with the reason, never ranked as zero. */
  unranked: GrowthUnrankedBrick[];
  /** Everything counted in Egypt. */
  egypt: BuildingFigures;
  /** Of that, what stands farther than the reach from every placed brick. */
  beyondReach: BuildingFigures;
  /** The biggest new building out there, biggest first. */
  places: PlaceWithoutBrick[];
};

/** New building with no brick within reach, told by the brick nearest to it. */
export type PlaceWithoutBrick = BuildingFigures & {
  /** The middle of the new building itself, not of the area it was counted in. */
  lat: number;
  lng: number;
  km: number;
  direction: string;
  nearestBrickId: string;
  nearestBrickName: string;
  areaCode: string;
  areaName: string;
  regionCode: string;
};

export function emptyBuildingGrowthView(unavailable: boolean, note: string | null): BuildingGrowthView {
  return { unavailable, note, bricks: [], unranked: [], egypt: noBuildings(), beyondReach: noBuildings(), places: [] };
}

export function noBuildings(): BuildingFigures {
  return { counts: BUILDING_YEARS.map(() => 0), all: 0 };
}

export function addBuildings(into: BuildingFigures, more: BuildingFigures): void {
  for (let year = 0; year < into.counts.length; year += 1) into.counts[year] += more.counts[year] ?? 0;
  into.all += more.all;
}

/** Buildings gained in a year (the twelve months to its 30 June), or over the whole stretch. Can be negative. */
export function buildingGain(counts: BuildingCounts, period: GrowthPeriod): number {
  if (period === "all") return counts[counts.length - 1] - counts[0];
  const at = (BUILDING_YEARS as readonly number[]).indexOf(period);
  return at > 0 ? counts[at] - counts[at - 1] : 0;
}

/** How much of what stands there today is new, as a whole percentage; null where nothing stands or nothing is new. */
export function newBuildingShare({ all, counts }: BuildingFigures): number | null {
  const gain = buildingGain(counts, "all");
  return all > 0 && gain > 0 ? Math.min(100, Math.round((gain / all) * 100)) : null;
}

const KM_PER_DEGREE = 111.195;
const BUCKET_DEGREES = 0.1;

/**
 * Answers the pin nearest to a point within reach, or null. Flat-earth distance around the point itself: over ten
 * kilometres it differs from the great circle by a few metres. The pins are laid in a tenth-of-a-degree grid first,
 * so a point is only measured against the pins that could reach it.
 */
export function nearestPinFinder<P extends GrowthPin>(pins: Iterable<P>, reachKm = BUILDING_BRICK_REACH_KM): (lat: number, lng: number) => P | null {
  const buckets = new Map<string, P[]>();
  for (const pin of pins) {
    const key = `${Math.floor(pin.lat / BUCKET_DEGREES)}:${Math.floor(pin.lng / BUCKET_DEGREES)}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(pin);
    else buckets.set(key, [pin]);
  }
  const latSteps = Math.ceil(reachKm / (KM_PER_DEGREE * BUCKET_DEGREES));
  return (lat, lng) => {
    const eastKm = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
    const lngSteps = Math.ceil(reachKm / (eastKm * BUCKET_DEGREES));
    const row = Math.floor(lat / BUCKET_DEGREES);
    const column = Math.floor(lng / BUCKET_DEGREES);
    let nearest: P | null = null;
    let best = reachKm * reachKm;
    for (let up = -latSteps; up <= latSteps; up += 1) {
      for (let across = -lngSteps; across <= lngSteps; across += 1) {
        for (const pin of buckets.get(`${row + up}:${column + across}`) ?? []) {
          const north = (pin.lat - lat) * KM_PER_DEGREE;
          const east = (pin.lng - lng) * eastKm;
          const squared = north * north + east * east;
          if (squared <= best) {
            best = squared;
            nearest = pin;
          }
        }
      }
    }
    return nearest;
  };
}

/** Cells worked out between two places where the page server may answer somebody else: a few milliseconds of them. */
export const CELLS_PER_STEP = 500;

type AssignInput = { cells: Iterable<BuildingCell>; pins: readonly GrowthPin[]; reachKm?: number };
type Assigned = { byBrick: Map<string, BuildingFigures>; beyond: BuildingCell[]; beyondReach: BuildingFigures; total: BuildingFigures };

/** Every cell's buildings to its nearest pin within reach, and what is left over. */
export function assignBuildingsToBricks(input: AssignInput): Assigned {
  return runSteps(assignBuildingsSteps(input));
}

/** The same, a few cells at a time: Egypt is over a hundred thousand of them. */
export function* assignBuildingsSteps(input: AssignInput): Generator<void, Assigned> {
  const nearestPin = nearestPinFinder(input.pins, input.reachKm);
  // A placed brick with nothing built near it is a true zero, so it is there from the start.
  const byBrick = new Map(input.pins.map((pin) => [pin.brickId, noBuildings()]));
  const total = noBuildings();
  const beyondReach = noBuildings();
  const beyond: BuildingCell[] = [];
  let done = 0;
  for (const cell of input.cells) {
    if ((done += 1) % CELLS_PER_STEP === 0) yield;
    addBuildings(total, cell);
    const nearest = nearestPin(cell.lat, cell.lng);
    const holder = nearest ? byBrick.get(nearest.brickId) : undefined;
    addBuildings(holder ?? beyondReach, cell);
    if (!holder) beyond.push(cell);
  }
  return { beyond, beyondReach, byBrick, total };
}

/** Fewer new buildings than this is a hamlet, not a place to send anyone. */
export const PLACE_MIN_GAIN = 500;
/** One year that brought this share of a place's new building or more: panels or greenhouses, not a town. */
export const PLACE_ONE_YEAR_SHARE = 0.5;

const DIRECTIONS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;

/** Did most of it arrive in a single year? */
export function builtInOneYear(counts: BuildingCounts): boolean {
  const total = buildingGain(counts, "all");
  return total > 0 && BUILDING_YEARS.slice(1).some((year) => buildingGain(counts, year) >= total * PLACE_ONE_YEAR_SHARE);
}

/**
 * The new building no brick is near, gathered into places (`groupOf` names the patch of ground a point falls in),
 * each told by its distance and direction from the nearest pin. Biggest first; hamlets and one-year jumps left out.
 */
export function placesWithoutBrick<P extends GrowthPin>(input: PlacesInput<P>): Array<Place<P>> {
  return runSteps(placesWithoutBrickSteps(input));
}

type PlacesInput<P> = { cells: Iterable<BuildingCell>; pins: readonly P[]; groupOf: (lat: number, lng: number) => string };
type Place<P> = BuildingFigures & { lat: number; lng: number; km: number; direction: string; nearest: P };

/** The same, a few cells at a time. */
export function* placesWithoutBrickSteps<P extends GrowthPin>(input: PlacesInput<P>): Generator<void, Array<Place<P>>> {
  const groups = new Map<string, { figures: BuildingFigures; weight: number; north: number; east: number }>();
  let done = 0;
  for (const cell of input.cells) {
    if ((done += 1) % CELLS_PER_STEP === 0) yield;
    const key = input.groupOf(cell.lat, cell.lng);
    const group = groups.get(key) ?? { east: 0, figures: noBuildings(), north: 0, weight: 0 };
    addBuildings(group.figures, cell);
    const weight = Math.max(0, buildingGain(cell.counts, "all"));
    group.weight += weight;
    group.north += weight * cell.lat;
    group.east += weight * cell.lng;
    groups.set(key, group);
  }

  const places: Array<Place<P>> = [];
  for (const { east, figures, north, weight } of groups.values()) {
    if ((done += 1) % CELLS_PER_STEP === 0) yield;
    if (buildingGain(figures.counts, "all") < PLACE_MIN_GAIN || builtInOneYear(figures.counts)) continue;
    const lat = north / weight;
    const lng = east / weight;
    const eastKm = KM_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
    let nearest: { pin: P; up: number; across: number; km: number } | null = null;
    for (const pin of input.pins) {
      const up = (lat - pin.lat) * KM_PER_DEGREE;
      const across = (lng - pin.lng) * eastKm;
      const km = Math.hypot(up, across);
      if (!nearest || km < nearest.km) nearest = { across, km, pin, up };
    }
    if (!nearest) continue;
    const turn = Math.round((Math.atan2(nearest.across, nearest.up) / (Math.PI / 4) + 8) % 8) % 8;
    places.push({ ...figures, direction: DIRECTIONS[turn], km: Math.round(nearest.km), lat, lng, nearest: nearest.pin });
  }
  return places.sort((left, right) => buildingGain(right.counts, "all") - buildingGain(left.counts, "all"));
}

/** The bricks, the one that gained most in the chosen period first; equal gains by name, so the order never shuffles. */
export function rankBricksByGain<T extends Pick<GrowthBrick, "brickId" | "brickName" | "counts">>(bricks: readonly T[], period: GrowthPeriod): T[] {
  return [...bricks].sort(
    (left, right) =>
      buildingGain(right.counts, period) - buildingGain(left.counts, period) ||
      left.brickName.localeCompare(right.brickName, "ar") ||
      left.brickId.localeCompare(right.brickId),
  );
}

/** For each period, the brick that gained most in it; null when no brick gained anything. */
export function periodLeaders<T extends Pick<GrowthBrick, "brickId" | "brickName" | "counts">>(bricks: readonly T[]): Array<{ period: GrowthPeriod; brick: T | null; gain: number }> {
  return GROWTH_PERIODS.map((period) => {
    const [first] = rankBricksByGain(bricks, period);
    const gain = first ? buildingGain(first.counts, period) : 0;
    return gain > 0 ? { period, brick: first, gain } : { period, brick: null, gain: 0 };
  });
}

// ── Words ────────────────────────────────────────────────────────────────────────────────────────────

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function buildingCountText(value: number): string {
  return COUNT.format(value);
}

/** "+1,234", "0" or "−56": a loss is written as one, never hidden. */
export function buildingGainText(gain: number): string {
  if (gain === 0) return "0";
  return `${gain > 0 ? "+" : "−"}${COUNT.format(Math.abs(gain))}`;
}

export function growthPeriodLabel(period: GrowthPeriod): string {
  return period === "all" ? `${BUILDING_FIRST_YEAR} to ${BUILDING_LAST_YEAR}` : String(period);
}

/** The place seen from above on Google Maps: free, no key, and the quickest way to tell a town from a greenhouse. */
export function satelliteHref({ lat, lng }: { lat: number; lng: number }): string {
  return `https://www.google.com/maps/@?api=1&map_action=map&center=${lat.toFixed(5)},${lng.toFixed(5)}&zoom=13&basemap=satellite`;
}

export const UNRANKED_REASON_TEXT: Record<UnrankedReason, string> = {
  missing: "never placed on the map",
  "shared-fallback": "its pin is a shared city-centre point",
  "wrong-region": "its pin is in the wrong governorate",
  uncounted: "no building was counted nearest to its pin",
};
