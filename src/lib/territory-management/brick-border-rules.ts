/**
 * WHERE ONE BRICK ENDS AND THE NEXT BEGINS — worked out from the pharmacies Phoenix already knows.
 *
 * A brick has one map point and no border, so a position took the brick whose point was nearest. Measured on
 * production on 26 Dec 2026, on 407 pharmacies a person stood at and whose distributor code already names the
 * brick: the nearest point is the right brick 55.3% of the time and the right area 91.6%. Asking the nine
 * nearest KNOWN pharmacies instead, with the tested pharmacy's own records taken out, is right 79.1% and 97.3%
 * (`scripts/brick-borders-build.ts` measures it again on every run).
 *
 * So a border here is not drawn by anybody first: Egypt is cut into small equal hexagons, each hexagon near
 * enough to known pharmacies takes the brick most of them are in, and the hexagons of one brick are its border.
 * A place too far from any known pharmacy is in no border and keeps the nearest-point rule.
 *
 * Pure: no database and no map library. `h3-js` is handed in (src/lib/maps/h3-cells.ts is its one door).
 */

/** A pharmacy whose brick is known. `stood`: a person stood there; otherwise the point is its address, geocoded. */
export type KnownPharmacy = { brickId: string; lat: number; lng: number; stood: boolean };

export type BrickPoint = { lat: number; lng: number };

/** A [lng, lat] ring, and a border as GeoJSON writes it: polygons, each an outer ring then its holes. */
export type BorderRing = Array<[number, number]>;
export type BrickBorder = BorderRing[][];

/** How many of the nearest known pharmacies are asked. Five, nine and fifteen were tried; past nine nothing moved. */
export const NEIGHBOURS_ASKED = 9;
/** A pharmacy further than this says nothing about a place. */
export const NEIGHBOUR_REACH_KM = 3;
/**
 * A border reaches this far past the nearest known pharmacy and no further. Up to one kilometre the rule was right 75 to
 * 82% of the time on 382 tested pharmacies, and 95% of the live places are that near; past it there were five to test
 * and nothing was proven, so the nearest-point rule keeps that ground.
 */
export const BORDER_REACH_KM = 1;
/** Fewer than this many within reach is no evidence, and the place is left in no border. */
export const NEIGHBOURS_NEEDED = 3;
/** A geocoded address further than this from its own brick's point is a wrong town, not a wide brick. */
export const ADDRESS_TRUST_KM = 8;
/** A point somebody stood on counts as this much nearer than a geocoded address. */
const STOOD_NEARER = 0.7;
/** Keeps one pharmacy a few metres away from outvoting everybody else. */
const VOTE_SOFTENING_KM = 0.15;
/** H3 resolution 9: a hexagon 200 m on a side, the size measured to lose nothing against asking point by point. */
export const BORDER_RESOLUTION = 9;
/** Hexagons of one brick standing alone in fewer than this many are noise and join what surrounds them. */
export const SMALLEST_PIECE_CELLS = 5;

const KM_PER_DEGREE = 111.2;
const BUCKET_KM = 1;

/** Kilometres on a flat sheet: over three kilometres in Egypt it is within a few metres of the round earth. */
export function flatKm(a: BrickPoint, b: BrickPoint): number {
  const east = (a.lng - b.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return KM_PER_DEGREE * Math.hypot(a.lat - b.lat, east);
}

/** The known pharmacies worth asking: a brick in force, and an address that is not in another town. */
export function usablePharmacies(pharmacies: readonly KnownPharmacy[], brickPoints: ReadonlyMap<string, BrickPoint>): KnownPharmacy[] {
  return pharmacies.filter((pharmacy) => {
    const point = brickPoints.get(pharmacy.brickId);
    if (!point || !Number.isFinite(pharmacy.lat) || !Number.isFinite(pharmacy.lng)) return false;
    return pharmacy.stood || flatKm(pharmacy, point) <= ADDRESS_TRUST_KM;
  });
}

export type PharmacyIndex = { buckets: ReadonlyMap<string, readonly KnownPharmacy[]> };

const bucketOf = (value: number) => Math.floor((value * KM_PER_DEGREE) / BUCKET_KM);

/** Known pharmacies by the kilometre square they stand in, so a place asks its own corner of Egypt only. */
export function indexPharmacies(pharmacies: readonly KnownPharmacy[]): PharmacyIndex {
  const buckets = new Map<string, KnownPharmacy[]>();
  for (const pharmacy of pharmacies) {
    const key = `${bucketOf(pharmacy.lat)}:${bucketOf(pharmacy.lng)}`;
    const list = buckets.get(key);
    if (list) list.push(pharmacy);
    else buckets.set(key, [pharmacy]);
  }
  return { buckets };
}

/**
 * The brick most of the nearest known pharmacies are in, the nearer ones counting for more, or null where there
 * is not enough to go by. `skip` leaves pharmacies out, which is how the rule is tested on a pharmacy it knows.
 */
export function brickByNeighbours(index: PharmacyIndex, at: BrickPoint, skip?: (pharmacy: KnownPharmacy) => boolean): string | null {
  const reachRows = Math.ceil(NEIGHBOUR_REACH_KM / BUCKET_KM);
  // A degree of longitude is shorter than one of latitude, so the reach covers more buckets sideways.
  const reachColumns = Math.ceil(reachRows / Math.max(0.2, Math.cos((at.lat * Math.PI) / 180)));
  const row = bucketOf(at.lat);
  const column = bucketOf(at.lng);
  const near: Array<{ brickId: string; km: number }> = [];
  let nearest = Number.POSITIVE_INFINITY;
  for (let r = row - reachRows; r <= row + reachRows; r += 1) {
    for (let c = column - reachColumns; c <= column + reachColumns; c += 1) {
      for (const pharmacy of index.buckets.get(`${r}:${c}`) ?? []) {
        const km = flatKm(at, pharmacy);
        if (km > NEIGHBOUR_REACH_KM || skip?.(pharmacy)) continue;
        nearest = Math.min(nearest, km);
        near.push({ brickId: pharmacy.brickId, km: pharmacy.stood ? km * STOOD_NEARER : km });
      }
    }
  }
  if (near.length < NEIGHBOURS_NEEDED || nearest > BORDER_REACH_KM) return null;
  near.sort((a, b) => a.km - b.km || a.brickId.localeCompare(b.brickId));
  const votes = new Map<string, number>();
  for (const { brickId, km } of near.slice(0, NEIGHBOURS_ASKED)) votes.set(brickId, (votes.get(brickId) ?? 0) + 1 / (km + VOTE_SOFTENING_KM));
  let winner: string | null = null;
  let most = 0;
  for (const [brickId, vote] of votes) {
    if (vote > most) {
      winner = brickId;
      most = vote;
    }
  }
  return winner;
}

/** The parts of `h3-js` the borders need. */
export type BorderCells = {
  cellOf(lat: number, lng: number): string;
  centreOf(cell: string): BrickPoint;
  /** The cell and every cell up to `steps` away. */
  around(cell: string, steps: number): string[];
  /** The outline of a set of cells, [lng, lat], outer ring first then holes. */
  outlineOf(cells: string[]): BrickBorder;
};

/** Every hexagon near a known pharmacy with the brick it falls in, small islands folded into their surroundings. */
export function labelCells(index: PharmacyIndex, cells: BorderCells): Map<string, string> {
  const wanted = new Set<string>();
  // A hexagon's centre-to-centre step at this resolution is about 0.35 km; one more covers a pharmacy at a cell's edge.
  const steps = Math.ceil(BORDER_REACH_KM / 0.35) + 1;
  const seeds = new Set<string>();
  for (const list of index.buckets.values()) for (const pharmacy of list) seeds.add(cells.cellOf(pharmacy.lat, pharmacy.lng));
  for (const seed of seeds) for (const cell of cells.around(seed, steps)) wanted.add(cell);
  const label = new Map<string, string>();
  for (const cell of wanted) {
    const brickId = brickByNeighbours(index, cells.centreOf(cell));
    if (brickId) label.set(cell, brickId);
  }
  foldSmallPieces(label, cells);
  return label;
}

/** A handful of hexagons of one brick alone inside another is one odd address, not a border: it joins its neighbours. */
function foldSmallPieces(label: Map<string, string>, cells: BorderCells): void {
  const seen = new Set<string>();
  for (const start of [...label.keys()].sort()) {
    if (seen.has(start)) continue;
    const brickId = label.get(start) as string;
    const piece = [start];
    const touching = new Map<string, number>();
    seen.add(start);
    for (let at = 0; at < piece.length; at += 1) {
      for (const next of cells.around(piece[at], 1)) {
        const other = label.get(next);
        if (other === undefined || next === piece[at]) continue;
        if (other !== brickId) touching.set(other, (touching.get(other) ?? 0) + 1);
        else if (!seen.has(next)) {
          seen.add(next);
          piece.push(next);
        }
      }
    }
    if (piece.length >= SMALLEST_PIECE_CELLS || touching.size === 0) continue;
    const [into] = [...touching].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    for (const cell of piece) label.set(cell, into);
  }
}

/** One border per brick, from its hexagons. */
export function bordersFromCells(label: ReadonlyMap<string, string>, cells: BorderCells): Map<string, BrickBorder> {
  const byBrick = new Map<string, string[]>();
  for (const [cell, brickId] of label) {
    const list = byBrick.get(brickId);
    if (list) list.push(cell);
    else byBrick.set(brickId, [cell]);
  }
  const borders = new Map<string, BrickBorder>();
  for (const brickId of [...byBrick.keys()].sort()) borders.set(brickId, cells.outlineOf(byBrick.get(brickId) as string[]));
  return borders;
}

function insideRing(lng: number, lat: number, ring: BorderRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

type Box = { east: number; north: number; south: number; west: number };

/** Each border's own box, worked out once. A border is read and never changed in place: an edit makes a new one. */
const boxes = new WeakMap<BrickBorder, Box>();

function boxOf(border: BrickBorder): Box {
  const known = boxes.get(border);
  if (known) return known;
  const box: Box = { east: -Infinity, north: -Infinity, south: Infinity, west: Infinity };
  for (const [outer] of border) {
    for (const [lng, lat] of outer ?? []) {
      box.east = Math.max(box.east, lng);
      box.north = Math.max(box.north, lat);
      box.south = Math.min(box.south, lat);
      box.west = Math.min(box.west, lng);
    }
  }
  boxes.set(border, box);
  return box;
}

/** A hair more than a rounding: a position on the very edge is still asked of the border itself. */
const EDGE = 1e-9;

/** Whether a position is inside a border: in an outer ring and in none of its holes. */
export function insideBorder(lat: number, lng: number, border: BrickBorder): boolean {
  // A position is asked of every border in Egypt, and all but one or two are far away.
  const box = boxOf(border);
  if (lat < box.south - EDGE || lat > box.north + EDGE || lng < box.west - EDGE || lng > box.east + EDGE) return false;
  return border.some(([outer, ...holes]) => Boolean(outer) && insideRing(lng, lat, outer) && !holes.some((hole) => insideRing(lng, lat, hole)));
}

/** Which brick's border holds a position. A border a person drew speaks before one worked out by Phoenix. */
export function brickWhoseBorderHolds<Brick extends { border?: BrickBorder | null; borderDrawn?: boolean }>(
  lat: number,
  lng: number,
  bricks: readonly Brick[],
): Brick | null {
  let workedOut: Brick | null = null;
  for (const brick of bricks) {
    if (!brick.border || (workedOut && !brick.borderDrawn) || !insideBorder(lat, lng, brick.border)) continue;
    if (brick.borderDrawn) return brick;
    workedOut = brick;
  }
  return workedOut;
}

const isPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]);

/** A stored border, or null when what is stored is not one: a bad row leaves its brick on the nearest-point rule. */
export function readBorder(value: unknown): BrickBorder | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const good = value.every((polygon) => Array.isArray(polygon) && polygon.length > 0 && polygon.every((ring) => Array.isArray(ring) && ring.length >= 4 && ring.every(isPair)));
  return good ? (value as BrickBorder) : null;
}

/** The most corners one hand-drawn piece may have, and the most pieces one brick may be in. */
export const MOST_CORNERS = 400;
export const MOST_PIECES = 20;
const EGYPT = { east: 37, north: 32, south: 21.5, west: 24.5 };

function crossesItself(ring: BorderRing): boolean {
  const side = (a: [number, number], b: [number, number], c: [number, number]) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const last = ring.length - 1;
  for (let i = 0; i < last; i += 1) {
    for (let j = i + 2; j < last; j += 1) {
      if (i === 0 && j === last - 1) continue; // The first and the last side meet at the first corner.
      const [a, b, c, d] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b)) return true;
    }
  }
  return false;
}

/**
 * The border a person drew, checked and closed, ready to store. A hole the old border had (a brick standing inside
 * another) is kept where the new line still surrounds it: the drawing tool moves outer lines only, and dropping the
 * hole would hand the brick inside it to the one around it.
 */
export function drawnBorder(pieces: unknown, previous: BrickBorder | null): BrickBorder {
  if (!Array.isArray(pieces) || pieces.length === 0) throw new Error("Invalid border: draw at least one piece.");
  if (pieces.length > MOST_PIECES) throw new Error(`Invalid border: a brick can be in ${MOST_PIECES} pieces at most.`);
  const holes = (previous ?? []).flatMap(([, ...inside]) => inside);
  return pieces.map((piece) => {
    if (!Array.isArray(piece) || !piece.every(isPair)) throw new Error("Invalid border: a corner is not a place on the map.");
    const ring: BorderRing = piece.map(([lng, lat]) => [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5]);
    const [first, last] = [ring[0], ring[ring.length - 1]];
    if (first && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
    if (ring.length < 4) throw new Error("Invalid border: a piece needs three corners or more.");
    if (ring.length - 1 > MOST_CORNERS) throw new Error(`Invalid border: a piece can have ${MOST_CORNERS} corners at most.`);
    if (ring.some(([lng, lat]) => lat < EGYPT.south || lat > EGYPT.north || lng < EGYPT.west || lng > EGYPT.east)) throw new Error("Invalid border: part of it is outside Egypt.");
    if (crossesItself(ring)) throw new Error("Invalid border: the line crosses itself. Move the corner that crosses, then save.");
    return [ring, ...holes.filter((hole) => hole.every(([lng, lat]) => insideRing(lng, lat, ring)))];
  });
}
