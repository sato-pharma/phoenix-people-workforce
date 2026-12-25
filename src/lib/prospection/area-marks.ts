/**
 * Prospection — the mark of an area on the map (owner, 25 Dec 2026: "every rep his area have a mark on it in the map,
 * and the district manager the region"). Pure; only the server calls it.
 *
 * Phoenix holds no drawn border: a brick is one point. So the border is the line halfway between the area's bricks and
 * everybody else's, which is the same rule that decides whose place a pin is (`ownBrick`). Where nobody else is near,
 * it runs `EDGE_KM` past the last brick or pin, in one smooth line round those within `JOIN_KM` of each other, and it
 * never crosses the sea.
 */

import { SHARED_POINT_KM } from "@/lib/prospection/match";

export type MarkPoint = { lat: number; lon: number };
/** [longitude, latitude] pairs, closed: the outer border first, then any hole in it. */
export type AreaRing = Array<[number, number]>;
export type AreaPolygon = AreaRing[];

const EDGE_KM = 3;
/** Twice this is the widest gap the line closes over, so an area is one piece and not a string of circles. */
const JOIN_KM = 9;
/** Points standing this close are one, when only the outside of the area is asked about. */
const THIN_KM = 1.5;
/** Squares along the longer side of the grid the border is read on. */
const GRID = 110;
/** A piece smaller than this many squares of the grid is a speck, not a part of the area. */
const LEAST_SQUARES = 1;

const KM_PER_DEGREE = 111.32;

type Flat = { x: number; y: number };

function nearestKm(points: readonly Flat[], x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY;
  for (const point of points) {
    const dx = point.x - x;
    const dy = point.y - y;
    const square = dx * dx + dy * dy;
    if (square < best) best = square;
  }
  return Math.sqrt(best);
}

/** One point for every square of `THIN_KM` that holds any. */
function thinned(points: readonly Flat[]): Flat[] {
  return [...new Map(points.map((point) => [`${Math.floor(point.x / THIN_KM)},${Math.floor(point.y / THIN_KM)}`, point])).values()];
}

/** Points along the outside of all the circles of `JOIN_KM` round these, none of them inside another's. */
function outsideOfCircles(points: readonly Flat[]): Flat[] {
  const TURNS = 24;
  return points.flatMap((point) =>
    Array.from({ length: TURNS }, (_, at) => ({ x: point.x + JOIN_KM * Math.cos((2 * Math.PI * at) / TURNS), y: point.y + JOIN_KM * Math.sin((2 * Math.PI * at) / TURNS) })).filter(
      (edge) => nearestKm(points, edge.x, edge.y) > JOIN_KM - 0.001,
    ),
  );
}

/** Twice the ring's area, positive when it runs counter-clockwise. */
function turn(ring: readonly Flat[]): number {
  let sum = 0;
  for (let at = 0; at < ring.length - 1; at += 1) sum += ring[at].x * ring[at + 1].y - ring[at + 1].x * ring[at].y;
  return sum;
}

function holds(ring: readonly Flat[], point: Flat): boolean {
  let inside = false;
  for (let at = 0, last = ring.length - 1; at < ring.length; last = at, at += 1) {
    const a = ring[at];
    const b = ring[last];
    if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The lines where a grid of values crosses zero, as closed rings with the positive side on their left. */
function zeroRings(value: (column: number, row: number) => number, columns: number, rows: number): Flat[][] {
  /** Each crossed edge of the grid, once: its point, and the edge the border goes to next. */
  const points = new Map<string, Flat>();
  const next = new Map<string, string>();
  const across = (column: number, row: number): string => {
    const key = `a${column},${row}`;
    if (!points.has(key)) {
      const here = value(column, row);
      points.set(key, { x: column + here / (here - value(column + 1, row)), y: row });
    }
    return key;
  };
  const up = (column: number, row: number): string => {
    const key = `u${column},${row}`;
    if (!points.has(key)) {
      const here = value(column, row);
      points.set(key, { x: column, y: row + here / (here - value(column, row + 1)) });
    }
    return key;
  };
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const bottomLeft = value(column, row) > 0;
      const bottomRight = value(column + 1, row) > 0;
      const topRight = value(column + 1, row + 1) > 0;
      const topLeft = value(column, row + 1) > 0;
      const shape = (bottomLeft ? 1 : 0) + (bottomRight ? 2 : 0) + (topRight ? 4 : 0) + (topLeft ? 8 : 0);
      if (shape === 0 || shape === 15) continue;
      const bottom = () => across(column, row);
      const top = () => across(column, row + 1);
      const left = () => up(column, row);
      const right = () => up(column + 1, row);
      if (shape === 1) next.set(bottom(), left());
      else if (shape === 2) next.set(right(), bottom());
      else if (shape === 3) next.set(right(), left());
      else if (shape === 4) next.set(top(), right());
      else if (shape === 5) {
        next.set(bottom(), left());
        next.set(top(), right());
      } else if (shape === 6) next.set(top(), bottom());
      else if (shape === 7) next.set(top(), left());
      else if (shape === 8) next.set(left(), top());
      else if (shape === 9) next.set(bottom(), top());
      else if (shape === 10) {
        next.set(left(), top());
        next.set(right(), bottom());
      } else if (shape === 11) next.set(right(), top());
      else if (shape === 12) next.set(left(), right());
      else if (shape === 13) next.set(bottom(), right());
      else next.set(left(), bottom());
    }
  }
  const rings: Flat[][] = [];
  while (next.size > 0) {
    const [start] = next.keys();
    const ring: Flat[] = [];
    let at: string | undefined = start;
    while (at !== undefined) {
      ring.push(points.get(at) as Flat);
      const to: string | undefined = next.get(at);
      next.delete(at);
      at = to;
    }
    rings.push(ring);
  }
  return rings;
}

/** Drops the points of a straight run: the border keeps its corners and loses nothing the eye can see. */
function withoutStraightRuns(ring: readonly Flat[]): Flat[] {
  const kept: Flat[] = [ring[0]];
  for (let at = 1; at < ring.length - 1; at += 1) {
    const a = kept[kept.length - 1];
    const b = ring[at];
    const c = ring[at + 1];
    const length = Math.hypot(c.x - a.x, c.y - a.y);
    const off = length === 0 ? Math.hypot(b.x - a.x, b.y - a.y) : Math.abs((c.x - a.x) * (b.y - a.y) - (b.x - a.x) * (c.y - a.y)) / length;
    if (off > 0.06) kept.push(b);
  }
  kept.push(ring[ring.length - 1]);
  return kept;
}

/**
 * The border of one area, or of several drawn as one: the ground nearer to `own` than to `others`.
 * `onLand` says whether a point is Egypt's ground; `pins` are the area's own places, so none falls outside its mark.
 */
export function areaMark(input: {
  onLand: (point: MarkPoint) => boolean;
  others: readonly MarkPoint[];
  own: readonly MarkPoint[];
  pins: readonly MarkPoint[];
}): AreaPolygon[] {
  if (input.own.length === 0) return [];
  const all = [...input.own, ...input.pins];
  const south = Math.min(...all.map((point) => point.lat));
  const north = Math.max(...all.map((point) => point.lat));
  const west = Math.min(...all.map((point) => point.lon));
  const east = Math.max(...all.map((point) => point.lon));
  const kmPerLon = KM_PER_DEGREE * Math.cos((((south + north) / 2) * Math.PI) / 180);
  const flat = (point: MarkPoint): Flat => ({ x: (point.lon - west) * kmPerLon, y: (point.lat - south) * KM_PER_DEGREE });
  const margin = EDGE_KM + 1;
  const width = (east - west) * kmPerLon + 2 * margin;
  const height = (north - south) * KM_PER_DEGREE + 2 * margin;
  const step = Math.max(width, height) / GRID;
  const columns = Math.ceil(width / step) + 1;
  const rows = Math.ceil(height / step) + 1;
  const kmX = (column: number) => column * step - margin;
  const kmY = (row: number) => row * step - margin;

  const own = input.own.map(flat);
  const pins = input.pins.map(flat);
  const held = thinned([...own, ...pins]);
  const outside = outsideOfCircles(held);
  const near = JOIN_KM + margin;
  // A town's own point can carry bricks of two areas: the town is then in both, as it is when a place is given (`ownBrick`).
  const others = input.others.map(flat).filter((point) => point.x > -near && point.y > -near && point.x < width + near && point.y < height + near && nearestKm(own, point.x, point.y) > SHARED_POINT_KM);
  const values = new Float64Array(columns * rows);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const x = kmX(column);
      const y = kmY(row);
      let inside = nearestKm(others, x, y) - nearestKm(own, x, y);
      if (inside > 0) {
        const heldKm = nearestKm(held, x, y);
        inside = Math.min(inside, heldKm < JOIN_KM ? nearestKm(outside, x, y) - (JOIN_KM - EDGE_KM) : -heldKm);
      }
      // Asked last and only of ground that is his, for it is the slow question. A clinic on the seafront is on land, however
      // roughly the coast is known.
      if (inside > 0 && !input.onLand({ lat: south + y / KM_PER_DEGREE, lon: west + x / kmPerLon }) && nearestKm(pins, x, y) > 1.5 * step) inside = -step / 2;
      // A value of exactly nothing would put a corner on a corner; the outermost line is always outside.
      const edge = row === 0 || column === 0 || row === rows - 1 || column === columns - 1;
      values[row * columns + column] = edge ? Math.min(inside, -step / 2) : inside === 0 ? -1e-6 : inside;
    }
  }

  const rings = zeroRings((column, row) => values[row * columns + column], columns, rows).filter((ring) => ring.length > 3 && Math.abs(turn(ring)) / 2 >= LEAST_SQUARES);
  const outers = rings.filter((ring) => turn(ring) > 0);
  const holes = rings.filter((ring) => turn(ring) < 0);
  const toMap = (ring: readonly Flat[]): AreaRing => {
    const drawn = withoutStraightRuns(ring).map(({ x, y }): [number, number] => [Number((west + kmX(x) / kmPerLon).toFixed(4)), Number((south + kmY(y) / KM_PER_DEGREE).toFixed(4))]);
    const [first] = drawn;
    const last = drawn[drawn.length - 1];
    return first[0] === last[0] && first[1] === last[1] ? drawn : [...drawn, first];
  };
  return outers.map((outer) => [toMap(outer), ...holes.filter((hole) => holds(outer, hole[0])).map(toMap)]);
}
