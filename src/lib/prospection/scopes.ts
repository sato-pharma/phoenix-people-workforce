/**
 * Prospection — who may put what on the map, and how it is marked (owner, 25 Dec 2026: "every rep his area have a mark
 * on it in the map, and the district manager the region"). Pure: the reader in `server.ts` hands it what it read.
 */

import { isManagerTier, personKey, seatOccupants, territoryName, TERRITORY_TIER, type OrgIndex, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { runSteps } from "@/lib/platform/yield-to-event-loop";
import { areaMark, type MarkPoint } from "@/lib/prospection/area-marks";
import type { ProspectBrick } from "@/lib/prospection/match";
import type { Prospect, ProspectMark } from "@/lib/prospection/rules";

/** The two things about a reader that decide what he is offered. */
type Reader = { hrId: string; org: OrgIndex; ownTerritories: readonly OrgSeat[] };

/** One line's area today: the rep's seat that covers it, or only the manager's when no rep does. */
export type LineArea = { area_code: string; dm_seat_id: string | null; line_code: string; rep_seat_id: string | null };

/** A choice before its names are read: the seat it is asked for by, and the territories on it. */
export type ProspectScope = { kind: "region" | "territory"; seat: OrgSeat; seats: OrgSeat[]; region: OrgSeat | null };

/** The district a territory belongs to: the nearest manager's seat above it, filled or vacant. */
function regionOf(org: OrgIndex, seat: OrgSeat): OrgSeat | null {
  for (const seatId of [...seat.path].reverse()) {
    const above = seatId === seat.seatId ? undefined : org.seats.get(seatId);
    if (above && isManagerTier(above.tier) && !above.isOtherPseudoDm) return above;
  }
  return null;
}

/** What this reader can put on the map: each region he manages followed by its territories, or a rep's own alone. */
export function prospectScopes(viewer: Pick<Reader, "org" | "ownTerritories">, seats: readonly OrgSeat[]): ProspectScope[] {
  const own = new Set(viewer.ownTerritories.map((seat) => seat.seatId));
  const alone = seats.every((seat) => own.has(seat.seatId));
  const groups = new Map<string, { region: OrgSeat | null; seats: OrgSeat[] }>();
  for (const seat of seats) {
    const region = regionOf(viewer.org, seat);
    const key = region?.seatId ?? "";
    groups.set(key, { region, seats: [...(groups.get(key)?.seats ?? []), seat] });
  }
  return [...groups.values()]
    .sort((left, right) => (left.region ? territoryName(left.region) : "~").localeCompare(right.region ? territoryName(right.region) : "~"))
    .flatMap(({ region, seats: team }) => [
      ...(region && !alone ? [{ kind: "region" as const, region, seat: region, seats: team }] : []),
      ...team.map((seat) => ({ kind: "territory" as const, region, seat, seats: [seat] })),
    ]);
}

/** The one asked for when it is his to read; else the region he holds, his own territory, or the first. */
export function pickScope(viewer: Pick<Reader, "hrId" | "ownTerritories">, scopes: readonly ProspectScope[], requestedId: string | null): ProspectScope | null {
  const me = personKey(viewer.hrId);
  const own = new Set(viewer.ownTerritories.map((seat) => seat.seatId));
  return (
    scopes.find((scope) => scope.seat.seatId === requestedId) ??
    scopes.find((scope) => scope.kind === "region" && me !== null && seatOccupants(scope.seat).includes(me)) ??
    scopes.find((scope) => scope.kind === "territory" && own.has(scope.seat.seatId)) ??
    scopes[0] ??
    null
  );
}

/** The areas of one choice: every area its reps cover, and in a region also those only the manager holds. */
export function areasOf(scope: ProspectScope, lineAreas: readonly LineArea[]): Set<string> {
  const seatIds = new Set(scope.seats.map((seat) => seat.seatId));
  const areas = new Set(scope.seats.flatMap((seat) => (seat.areaCode ? [seat.areaCode] : [])));
  for (const row of lineAreas) {
    const reps = row.rep_seat_id !== null && seatIds.has(row.rep_seat_id);
    const managers = scope.kind === "region" && row.rep_seat_id === null && row.dm_seat_id === scope.seat.seatId;
    if (reps || managers) areas.add(row.area_code);
  }
  return areas;
}

/** Every line's territories covering these areas, a vacant one included: whoever is on any of our lists is no prospect. */
export function seatsCovering(org: OrgIndex, areas: ReadonlySet<string>, lineAreas: readonly LineArea[]): string[] {
  const bySeat = [...org.seats.values()].filter((seat) => seat.tier === TERRITORY_TIER && seat.areaCode && areas.has(seat.areaCode)).map((seat) => seat.seatId);
  const byMap = lineAreas.flatMap((row) => (row.rep_seat_id && areas.has(row.area_code) ? [row.rep_seat_id] : []));
  return [...new Set([...bySeat, ...byMap])];
}

/** The marks of one choice: its own border, and inside a region the border and name of each rep's area. */
export function marksOf(input: MarksInput): ProspectMark[] {
  return runSteps(marksOfSteps(input));
}

type MarksInput = {
  areas: ReadonlySet<string>;
  bricks: readonly ProspectBrick[];
  lineAreas: readonly LineArea[];
  onLand: (point: MarkPoint) => boolean;
  places: readonly Pick<Prospect, "area" | "lat" | "lon">[];
  scope: ProspectScope;
};

/** The same, with a place to pause before each border: one takes tens of milliseconds, and a region has one a rep. */
export function* marksOfSteps(input: MarksInput): Generator<void, ProspectMark[]> {
  const { areas, bricks, lineAreas, onLand, places, scope } = input;
  const mark = (codes: ReadonlySet<string>) => {
    const own = bricks.filter((brick) => brick.areaCode !== null && codes.has(brick.areaCode));
    const others = bricks.filter((brick) => brick.areaCode === null || !codes.has(brick.areaCode));
    const names = new Set(own.map((brick) => brick.areaName));
    return areaMark({ onLand, others, own, pins: scope.kind === "region" && codes.size < areas.size ? places.filter((place) => names.has(place.area)) : places });
  };
  const outer: ProspectMark = { edge: "outer", name: null, polygons: mark(areas) };
  if (scope.kind === "territory" || areas.size < 2) return [outer];
  // One mark a rep: two areas that one rep covers are one piece of work.
  const perRep = scope.seats.map((seat) => ({ codes: areasOf({ ...scope, kind: "territory", seat, seats: [seat] }, lineAreas), name: seat.areaName }));
  const covered = new Set(perRep.flatMap((entry) => [...entry.codes]));
  const onlyTheManagers = [...areas].filter((code) => !covered.has(code)).map((code) => ({ codes: new Set([code]), name: bricks.find((brick) => brick.areaCode === code)?.areaName ?? null }));
  const inner: ProspectMark[] = [];
  for (const entry of [...perRep, ...onlyTheManagers]) {
    yield;
    inner.push({ edge: "inner", name: entry.name, polygons: mark(entry.codes) });
  }
  return [...inner, outer];
}
