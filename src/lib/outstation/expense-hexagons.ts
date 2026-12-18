/**
 * The Expense heatmap's hexagons, with no I/O (owner, 15 Dec 2026: "spend as hexagons instead of dots, so
 * dense cities stop hiding their totals under overlapping pins").
 *
 * Every spend dot the heatmap receives is put in the H3 cell it falls in and the cell's figures are SUMMED:
 * spend, trips, and — kept apart, never folded into each other — the approved and the pending halves. The cell
 * function comes in as an argument (`src/lib/maps/h3-cells.ts` in the browser), so this is tested without H3.
 *
 * A dot that carries no approval split leaves the cell's approved/pending figures alone; `hasSplit` says
 * whether any dot in it carried one, so the popup never prints "Approved EGP 0 · Pending EGP 0" for a cell
 * whose split was simply never sent.
 */

/** About 250 km² a hexagon — one city, or a district of Cairo. */
export const EXPENSE_HEX_RESOLUTION = 5;

export type ExpenseHexInput = {
  lat: number;
  lng: number;
  weight: number;
  region?: string | null;
  count?: number;
  approvedWeight?: number;
  pendingWeight?: number;
  approvedCount?: number;
  pendingCount?: number;
};

export type ExpenseHexBin = {
  cell: string;
  /** The middle of the destinations that fell in it — where a lone hexagon is centred. */
  lat: number;
  lng: number;
  /** How many of the heatmap's own destinations fell in this hexagon. */
  destinations: number;
  /** Their places, by name, each once, in the order they were met. */
  regions: string[];
  weight: number;
  count: number;
  approvedWeight: number;
  pendingWeight: number;
  approvedCount: number;
  pendingCount: number;
  hasSplit: boolean;
};

function amount(value: number | undefined | null): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function binExpensePoints(points: ReadonlyArray<ExpenseHexInput>, cellOf: (lat: number, lng: number) => string): ExpenseHexBin[] {
  const bins = new Map<string, ExpenseHexBin>();
  const sums = new Map<string, { lat: number; lng: number }>();
  for (const point of points) {
    if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) continue;
    const cell = cellOf(point.lat, point.lng);
    let bin = bins.get(cell);
    if (!bin) {
      bin = {
        cell,
        lat: 0,
        lng: 0,
        destinations: 0,
        regions: [],
        weight: 0,
        count: 0,
        approvedWeight: 0,
        pendingWeight: 0,
        approvedCount: 0,
        pendingCount: 0,
        hasSplit: false,
      };
      bins.set(cell, bin);
    }
    bin.destinations += 1;
    const sum = sums.get(cell) ?? { lat: 0, lng: 0 };
    sum.lat += point.lat;
    sum.lng += point.lng;
    sums.set(cell, sum);
    bin.lat = sum.lat / bin.destinations;
    bin.lng = sum.lng / bin.destinations;
    const region = typeof point.region === "string" ? point.region.trim() : "";
    if (region && !bin.regions.includes(region)) bin.regions.push(region);
    bin.weight += amount(point.weight);
    bin.count += amount(point.count);
    if (point.approvedWeight !== undefined || point.pendingWeight !== undefined) bin.hasSplit = true;
    bin.approvedWeight += amount(point.approvedWeight);
    bin.pendingWeight += amount(point.pendingWeight);
    bin.approvedCount += amount(point.approvedCount);
    bin.pendingCount += amount(point.pendingCount);
  }
  return [...bins.values()].sort((left, right) => right.weight - left.weight || (left.cell < right.cell ? -1 : 1));
}

/** "Cairo · Giza", or "Cairo · Giza · Qalyubia and 2 more" — every name spelled out, never cut with an ellipsis. */
export function expenseHexRegionLabel(regions: ReadonlyArray<string>, shown = 3): string {
  if (regions.length === 0) return "Unassigned";
  if (regions.length <= shown) return regions.join(" · ");
  return `${regions.slice(0, shown).join(" · ")} and ${regions.length - shown} more`;
}

/** The bin as one of the heatmap's own points, so the hexagon's popup is the dot's popup, figure for figure. */
export function expenseHexAsPoint(bin: ExpenseHexBin): {
  id: string;
  lat: number;
  lng: number;
  region: string;
  weight: number;
  count: number;
  approvedWeight?: number;
  pendingWeight?: number;
  approvedCount?: number;
  pendingCount?: number;
} {
  return {
    id: bin.cell,
    lat: bin.lat,
    lng: bin.lng,
    region: expenseHexRegionLabel(bin.regions),
    weight: bin.weight,
    count: bin.count,
    ...(bin.hasSplit
      ? { approvedWeight: bin.approvedWeight, pendingWeight: bin.pendingWeight, approvedCount: bin.approvedCount, pendingCount: bin.pendingCount }
      : {}),
  };
}
