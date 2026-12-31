/**
 * Territory Management — which bricks could change area so that each area holds a fair share of one customer list
 * (25 Dec 2026, item 221 of the free integrations: the "regionalisation" method of the open-source spopt library,
 * worked out here because the server has no Python).
 *
 * IT STARTS FROM TODAY'S AREAS AND MOVES AS LITTLE AS IT CAN. Drawing a country from nothing gives fair numbers and
 * a map nobody knows. Here one brick at a time crosses to an area beside it, always the one that brings the shares
 * closest together, and it stops when no single crossing helps enough.
 *
 * 🔴 AN AREA NEVER BREAKS APART. Two bricks are neighbours when no third one stands between them (the Gabriel
 * graph) and they are within `NEIGHBOUR_KM`. A crossing that would leave either area in more pieces is refused.
 *
 * AND IT STAYS A MAP A REP CAN DRIVE. An area never gives away its main brick, the one with most of the chosen list
 * (without this, Fayoum lost the city of Fayoum); a brick never crosses to an area whose middle is far from it
 * beside its own; and a crossing carries enough customers to be worth a rep's change.
 *
 * 🔴 A VACANT AREA IS NOT IN IT AT ALL — the golden rule of `.claude/rules/phoenix-crm-reference-list.md`: a vacant
 * area's list is never suggested for other reps. Its bricks neither leave nor arrive, and the answer names it.
 *
 * 🔴 AM · PM · PHARMACIES ARE NEVER ONE SUM. The shares are levelled on ONE list, chosen by the reader; the other two
 * travel with their brick and are shown apart.
 *
 * IT DECIDES NOTHING AND WRITES NOTHING. PURE: no database, no clock.
 */

import type { MyMapLayer } from "@/lib/phoenix-crm/my-map-rules";

export type FairShareCounts = Record<MyMapLayer, number>;

export type FairShareBrick = { areaCode: string; brickId: string; brickName: string; counts: FairShareCounts; lat: number; lng: number };

export type FairShareArea = { areaCode: string; areaName: string; vacant: boolean };

export type FairShareAreaRow = {
  after: FairShareCounts;
  areaCode: string;
  areaName: string;
  before: FairShareCounts;
  /** The farthest two bricks of the area stand apart, before and after, in km. */
  widestAfterKm: number;
  widestBeforeKm: number;
};

export type FairShareMove = { brickId: string; brickName: string; counts: FairShareCounts; fromArea: string; toArea: string };

export type FairShareAnswer = {
  areas: FairShareAreaRow[];
  /** The even share of the chosen list, in customers. */
  evenShare: number;
  leftOut: string[];
  list: MyMapLayer;
  moves: FairShareMove[];
};

const NEIGHBOUR_KM = 40;
/** Past this many crossings a reader is being handed a new map, not a suggestion. */
export const MOST_CROSSINGS = 40;
/** A crossing has to take at least this share off what is left of the unevenness, or it is not worth a rep's change. */
const LEAST_GAIN = 0.01;

/** … and carry at least this part of an even share. */
const LEAST_CARRIED = 0.05;
/** A brick this near the middle of the taking area may always cross; farther, it is held against its own middle. */
const NEAR_KM = 15;
const FARTHER_AT_MOST = 1.5;

const LAYERS: readonly MyMapLayer[] = ["AM", "PM", "Pharmacy"];

/** The list the shares are levelled on; the doctors' own list when none is named. */
export function fairShareList(value: string | null): MyMapLayer {
  return LAYERS.find((layer) => layer === value) ?? "PM";
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Flat kilometres about the middle of the bricks: near enough over a few hundred km to say who stands between whom. */
function flat(bricks: readonly FairShareBrick[]): Array<{ x: number; y: number }> {
  const middle = bricks.reduce((sum, brick) => sum + brick.lat, 0) / Math.max(1, bricks.length);
  const across = 111.32 * Math.cos((middle * Math.PI) / 180);
  return bricks.map((brick) => ({ x: brick.lng * across, y: brick.lat * 110.57 }));
}

/** Who stands beside whom: no third brick inside the circle that has the two at its ends. */
export function brickNeighbours(bricks: readonly FairShareBrick[]): number[][] {
  const at = flat(bricks);
  const beside: number[][] = bricks.map(() => []);
  for (let one = 0; one < at.length; one += 1) {
    for (let two = one + 1; two < at.length; two += 1) {
      const span = (at[one].x - at[two].x) ** 2 + (at[one].y - at[two].y) ** 2;
      if (span > NEIGHBOUR_KM ** 2) continue;
      const mid = { x: (at[one].x + at[two].x) / 2, y: (at[one].y + at[two].y) / 2 };
      const between = at.some((spot, index) => index !== one && index !== two && (spot.x - mid.x) ** 2 + (spot.y - mid.y) ** 2 < span / 4 - 1e-9);
      if (between) continue;
      beside[one].push(two);
      beside[two].push(one);
    }
  }
  return beside;
}

/** How many separate pieces these bricks make. */
function pieces(members: ReadonlySet<number>, beside: readonly number[][]): number {
  const seen = new Set<number>();
  let count = 0;
  for (const start of members) {
    if (seen.has(start)) continue;
    count += 1;
    const queue = [start];
    seen.add(start);
    while (queue.length > 0) {
      for (const next of beside[queue.pop() as number]) {
        if (!members.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return count;
}

function widest(bricks: readonly FairShareBrick[]): number {
  let most = 0;
  for (let one = 0; one < bricks.length; one += 1) for (let two = one + 1; two < bricks.length; two += 1) most = Math.max(most, km(bricks[one], bricks[two]));
  return Math.round(most);
}

function totals(bricks: readonly FairShareBrick[]): FairShareCounts {
  const sum: FairShareCounts = { AM: 0, PM: 0, Pharmacy: 0 };
  for (const brick of bricks) for (const layer of LAYERS) sum[layer] += brick.counts[layer];
  return sum;
}

export function suggestFairShare(input: { areas: readonly FairShareArea[]; bricks: readonly FairShareBrick[]; list: MyMapLayer }): FairShareAnswer {
  const { list } = input;
  const inIt = input.areas.filter((area) => !area.vacant && input.bricks.some((brick) => brick.areaCode === area.areaCode));
  const codes = new Set(inIt.map((area) => area.areaCode));
  const leftOut = input.areas.filter((area) => !codes.has(area.areaCode)).map((area) => area.areaName);
  // One order whatever order the rows came in, so the same areas always get the same answer.
  const bricks = input.bricks.filter((brick) => codes.has(brick.areaCode)).sort((a, b) => a.brickId.localeCompare(b.brickId));

  const beside = brickNeighbours(bricks);
  const areaOf = bricks.map((brick) => brick.areaCode);
  const members = new Map(inIt.map((area) => [area.areaCode, new Set<number>()]));
  bricks.forEach((brick, index) => members.get(brick.areaCode)?.add(index));
  const share = new Map(inIt.map((area) => [area.areaCode, 0]));
  bricks.forEach((brick) => share.set(brick.areaCode, (share.get(brick.areaCode) ?? 0) + brick.counts[list]));
  const evenShare = inIt.length > 0 ? [...share.values()].reduce((sum, value) => sum + value, 0) / inIt.length : 0;

  // Middles and main bricks are today's, and stay so: a rule that moved with each crossing would let an area drift.
  const middles = new Map(
    inIt.map((area) => {
      const own = bricks.filter((brick) => brick.areaCode === area.areaCode);
      return [area.areaCode, { lat: own.reduce((sum, brick) => sum + brick.lat, 0) / own.length, lng: own.reduce((sum, brick) => sum + brick.lng, 0) / own.length }];
    }),
  );
  const mainBricks = new Set(
    inIt.map((area) => bricks.filter((brick) => brick.areaCode === area.areaCode).reduce((most, brick) => (brick.counts[list] > most.counts[list] ? brick : most)).brickId),
  );
  const isNear = (brick: FairShareBrick, to: string) => {
    const there = km(brick, middles.get(to) as { lat: number; lng: number });
    return there <= NEAR_KM || there <= FARTHER_AT_MOST * km(brick, middles.get(brick.areaCode) as { lat: number; lng: number });
  };

  for (let crossing = 0; crossing < MOST_CROSSINGS; crossing += 1) {
    const uneven = [...share.values()].reduce((sum, value) => sum + (value - evenShare) ** 2, 0);
    if (uneven === 0) break;
    const options: Array<{ gain: number; index: number; to: string }> = [];
    bricks.forEach((brick, index) => {
      const weight = brick.counts[list];
      const from = areaOf[index];
      if (weight < evenShare * LEAST_CARRIED || mainBricks.has(brick.brickId)) return;
      for (const to of new Set(beside[index].map((other) => areaOf[other]))) {
        if (to === from || !isNear(brick, to)) continue;
        // What the sum of squares loses when `weight` customers cross.
        const gain = 2 * weight * ((share.get(from) as number) - (share.get(to) as number) - weight);
        if (gain > uneven * LEAST_GAIN) options.push({ gain, index, to });
      }
    });
    options.sort((a, b) => b.gain - a.gain || bricks[a.index].brickId.localeCompare(bricks[b.index].brickId) || a.to.localeCompare(b.to));
    const chosen = options.find(({ index, to }) => {
      const giving = members.get(areaOf[index]) as Set<number>;
      const taking = members.get(to) as Set<number>;
      const less = new Set(giving);
      less.delete(index);
      return pieces(less, beside) <= pieces(giving, beside) && pieces(new Set([...taking, index]), beside) <= pieces(taking, beside);
    });
    if (!chosen) break;
    const from = areaOf[chosen.index];
    const weight = bricks[chosen.index].counts[list];
    members.get(from)?.delete(chosen.index);
    members.get(chosen.to)?.add(chosen.index);
    share.set(from, (share.get(from) as number) - weight);
    share.set(chosen.to, (share.get(chosen.to) as number) + weight);
    areaOf[chosen.index] = chosen.to;
  }

  const names = new Map(input.areas.map((area) => [area.areaCode, area.areaName]));
  const moves = bricks
    .flatMap((brick, index): FairShareMove[] =>
      areaOf[index] === brick.areaCode
        ? []
        : [{ brickId: brick.brickId, brickName: brick.brickName, counts: brick.counts, fromArea: names.get(brick.areaCode) ?? "", toArea: names.get(areaOf[index]) ?? "" }],
    )
    .sort((a, b) => a.fromArea.localeCompare(b.fromArea) || b.counts[list] - a.counts[list]);
  const areas = inIt.map((area): FairShareAreaRow => {
    const before = bricks.filter((brick) => brick.areaCode === area.areaCode);
    const after = bricks.filter((_, index) => areaOf[index] === area.areaCode);
    return { after: totals(after), areaCode: area.areaCode, areaName: area.areaName, before: totals(before), widestAfterKm: widest(after), widestBeforeKm: widest(before) };
  });
  return { areas, evenShare: Math.round(evenShare), leftOut, list, moves };
}

/** The smallest and largest share of a list, the two figures that say how even it is. */
export function shareRange(areas: readonly FairShareAreaRow[], when: "after" | "before", list: MyMapLayer): { largest: number; smallest: number } {
  const values = areas.map((area) => area[when][list]);
  return { largest: Math.max(0, ...values), smallest: values.length > 0 ? Math.min(...values) : 0 };
}
