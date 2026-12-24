/**
 * H3 HEXAGONS — the one door to `h3-js` (owner, 15 Dec 2026: "H3 hexagons", for Territory Management and the
 * Expense heatmap).
 *
 * Uber's H3 cuts the earth into equal hexagons at fixed resolutions; a point always falls in exactly one
 * cell of a resolution, so counting "how many in this hexagon" is a lookup, never a radius guess.
 *
 * 🔴 THE LIBRARY IS LOADED ONLY WHEN A HEXAGON IS ASKED FOR. `h3-js` is about 700 KB, so nothing imports it
 * statically: `loadH3Cells()` reaches it through a dynamic `import("h3-js")` the first time it is called. A
 * browser that never presses "Hexagons" never downloads it; the server loads it once per process.
 *
 * Every rule that decides WHAT a hexagon counts lives in a pure module beside its screen
 * (`src/lib/territory-management/hexagon-rules.ts`, `src/lib/outstation/expense-hexagons.ts`) and takes the
 * cell functions below as arguments, so those rules are tested without the library.
 */

type H3Module = typeof import("h3-js");

/** A closed ring of [lng, lat] pairs — the order GeoJSON and the map engine draw in. */
export type LngLatRing = Array<[number, number]>;

export type H3Cells = {
  /** The cell a point falls in, at this resolution. */
  cellOf(lat: number, lng: number, resolution: number): string;
  /** The cell's outline as a closed [lng, lat] ring. */
  boundaryOf(cell: string): LngLatRing;
  /** The cell's middle point, whatever its resolution. */
  centreOf(cell: string): { lat: number; lng: number };
  /** Every cell whose centre lies inside this [lng, lat] ring, at this resolution. */
  cellsInside(ring: LngLatRing, resolution: number): string[];
};

/** Rounded to about a metre: a cell's outline needs no more, and every extra digit is bytes on the wire. */
function roundDegrees(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}

export function h3CellsFrom(h3: Pick<H3Module, "cellToBoundary" | "cellToLatLng" | "latLngToCell" | "polygonToCells">): H3Cells {
  return {
    cellOf: (lat, lng, resolution) => h3.latLngToCell(lat, lng, resolution),
    boundaryOf: (cell) => h3.cellToBoundary(cell, true).map(([lng, lat]) => [roundDegrees(lng), roundDegrees(lat)] as [number, number]),
    centreOf: (cell) => {
      const [lat, lng] = h3.cellToLatLng(cell);
      return { lat, lng };
    },
    cellsInside: (ring, resolution) => {
      const closed = closeRing(ring);
      // Three corners and the closing point at least; a line or a single point has no inside.
      return closed.length >= 4 ? h3.polygonToCells([closed], resolution, true) : [];
    },
  };
}

/** The ring with its first point repeated at the end, the way GeoJSON closes a polygon. */
export function closeRing(ring: LngLatRing): LngLatRing {
  const out = ring.map(([lng, lat]) => [lng, lat] as [number, number]);
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) out.push([first[0], first[1]]);
  return out;
}

let cellsPromise: Promise<H3Cells> | null = null;

/** The cell functions, loading `h3-js` the first time they are asked for. A failed load is retried next time. */
export function loadH3Cells(): Promise<H3Cells> {
  cellsPromise ??= import("h3-js")
    .then((loaded) => {
      // A bundler may hand the functions over as named exports or under `default`; either is read.
      const withDefault = loaded as Partial<H3Module> & { default?: H3Module };
      const named = typeof withDefault.latLngToCell === "function" ? (withDefault as H3Module) : undefined;
      return h3CellsFrom(named ?? withDefault.default ?? (withDefault as H3Module));
    })
    .catch((error: unknown) => {
      cellsPromise = null;
      throw error;
    });
  return cellsPromise;
}
