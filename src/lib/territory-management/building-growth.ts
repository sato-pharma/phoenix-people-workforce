/**
 * Territory Management — the reader behind "New buildings by brick" (owner, 24 Dec 2026: "which bricks gained the
 * most buildings each year from 2016 to 2023, to see where new clinics and pharmacies open"). Rules:
 * `building-growth-rules.ts`.
 *
 * WHAT IT READS, AND WHY THAT WAY:
 *   - every counted cell of Egypt from `geo_open_building_counts`, in ONE call to
 *     `geo_open_building_counts_packed()`: the table holds far more rows than PostgREST hands over at a time, and
 *     every one is needed, because a building goes to its NEAREST brick and the leftovers are reported;
 *   - every brick in force through `loadBricksInForce`, so a pin is trusted exactly as the map trusts it. The
 *     sharing-out is worked out HERE and never stored by brick: a pin moved by hand or a brick moved to another
 *     area is right on the next read;
 *   - the areas of the chosen line this viewer may see through `loadTerritoryFilters`, the area picker's own list.
 *
 * The counts change only when a new release is loaded, so the worked-out figures are kept for half a day and
 * dropped the moment a pin or a brick changes. Only those figures are kept, never the cells.
 *
 * 🔴 IT NEVER THROWS TO THE SCREEN. A source that could not be read logs and answers `unavailable: true`.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { loadH3Cells } from "@/lib/maps/h3-cells";
import { logWarning } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  addBuildings,
  assignBuildingsToBricks,
  BUILDING_YEARS,
  type BuildingCell,
  type BuildingFigures,
  type BuildingGrowthView,
  emptyBuildingGrowthView,
  type GrowthPin,
  nearestPinFinder,
  noBuildings,
  placesWithoutBrick,
} from "@/lib/territory-management/building-growth-rules";
import { TERRITORY_HEX_RESOLUTION } from "@/lib/territory-management/hexagon-rules";
import { loadBricksInForce, loadTerritoryFilters, type PlacedBrick } from "@/lib/territory-management/service";

type SharedOut = {
  byBrick: Map<string, BuildingFigures>;
  beyondReach: BuildingFigures;
  egypt: BuildingFigures;
  /** The same buildings by the hexagon the map draws. */
  byHexagon: Map<string, BuildingFigures>;
  /** The brick nearest to each of those hexagons, within reach. */
  brickOfHexagon: Map<string, string>;
  places: ReturnType<typeof placesWithoutBrick<GrowthPin>>;
};

/** The patch of ground a place without a brick is gathered in: about 250 km², a city and its outskirts. */
const PLACE_RESOLUTION = 5;

/** "cell,n2016,…,n2023,all;cell,…" back into cells. A piece that misses a figure is a broken read, never a zero. */
export function parsePackedCounts(packed: string): Array<BuildingFigures & { cell: string }> {
  return packed.split(";").map((piece) => {
    const [cell, ...text] = piece.split(",");
    const figures = text.map((figure) => (figure === "" ? Number.NaN : Number(figure)));
    if (!cell || figures.length !== BUILDING_YEARS.length + 1 || figures.some((figure) => !Number.isFinite(figure))) {
      throw new Error("The building counts could not be read in full.");
    }
    return { cell, counts: figures.slice(0, -1), all: figures[figures.length - 1] };
  });
}

async function shareOut(pins: GrowthPin[]): Promise<SharedOut> {
  const [h3, { data, error }] = await Promise.all([loadH3Cells(), getSupabaseAdmin().rpc("geo_open_building_counts_packed")]);
  if (error) throw error;
  if (typeof data !== "string" || data.length === 0) throw new Error("The building counts are empty.");
  const byHexagon = new Map<string, BuildingFigures>();
  const cells: BuildingCell[] = parsePackedCounts(data).map(({ all, cell, counts }) => {
    const { lat, lng } = h3.centreOf(cell);
    const hexagon = h3.cellOf(lat, lng, TERRITORY_HEX_RESOLUTION);
    const sum = byHexagon.get(hexagon) ?? noBuildings();
    addBuildings(sum, { all, counts });
    byHexagon.set(hexagon, sum);
    return { all, counts, lat, lng };
  });
  const { beyond, beyondReach, byBrick, total } = assignBuildingsToBricks({ cells, pins });
  const places = placesWithoutBrick({ cells: beyond, groupOf: (lat, lng) => h3.cellOf(lat, lng, PLACE_RESOLUTION), pins });
  const nearestPin = nearestPinFinder(pins);
  const brickOfHexagon = new Map<string, string>();
  for (const hexagon of byHexagon.keys()) {
    const { lat, lng } = h3.centreOf(hexagon);
    const nearest = nearestPin(lat, lng);
    if (nearest) brickOfHexagon.set(hexagon, nearest.brickId);
  }
  return { beyondReach, brickOfHexagon, byBrick, byHexagon, egypt: total, places };
}

const FIGURES_TTL_MS = 12 * 60 * 60_000;
let kept: { at: number; key: string; load: Promise<SharedOut> } | null = null;

/** The figures for these pins, worked out once and kept until a pin changes. A failed read is not kept. */
function figuresFor(bricks: PlacedBrick[]): Promise<SharedOut> {
  const pins = bricks.flatMap(({ brickId, place }) => ("reason" in place ? [] : [{ brickId, lat: place.lat, lng: place.lng }]));
  // The brick reader answers "no pin" quietly when the pins could not be read. No pin at all is that failure.
  if (pins.length === 0) return Promise.reject(new Error("The bricks' places could not be read."));
  const key = pins.map((pin) => `${pin.brickId}@${pin.lat},${pin.lng}`).join("|");
  if (kept && kept.key === key && Date.now() - kept.at < FIGURES_TTL_MS) return kept.load;
  const entry = { at: Date.now(), key, load: shareOut(pins) };
  kept = entry;
  entry.load.catch(() => {
    if (kept === entry) kept = null;
  });
  return entry.load;
}

/** Buildings per map hexagon, and the brick nearest to each; null when they could not be read, so the screen says so and never draws a zero. */
export async function loadBuildingsByHexagon(): Promise<Pick<SharedOut, "brickOfHexagon" | "byHexagon"> | null> {
  try {
    return await figuresFor(await loadBricksInForce());
  } catch (error) {
    logWarning("Territory Management hexagons: the building counts could not be read", { error, labels: { event: "territory_hexagons_buildings_unreadable" } });
    return null;
  }
}

export async function loadBuildingGrowth(params: { access: AccessContext; lineCode: string }): Promise<BuildingGrowthView> {
  try {
    const [filters, inForce] = await Promise.all([loadTerritoryFilters(params.lineCode, params.access), loadBricksInForce()]);
    const areas = new Map(filters.areas.map((area) => [area.areaCode.trim().toUpperCase(), area]));
    if (areas.size === 0) return emptyBuildingGrowthView(false, "No area of this line is in your scope.");

    const figures = await figuresFor(inForce);
    const view: BuildingGrowthView = { ...emptyBuildingGrowthView(false, null), beyondReach: figures.beyondReach, egypt: figures.egypt };
    for (const { areaCode, brickId, brickName, place } of inForce) {
      const area = areas.get(areaCode);
      if (!area) continue;
      const base = { areaCode: area.areaCode, areaName: area.areaName, brickId, brickName, regionCode: area.regionCode, regionName: area.regionName };
      const counted = figures.byBrick.get(brickId);
      if ("reason" in place) view.unranked.push({ ...base, reason: place.reason });
      else if (!counted || counted.all === 0) view.unranked.push({ ...base, reason: "uncounted" });
      else view.bricks.push({ ...base, ...counted });
    }
    // A place belongs to the area of the brick nearest to it, so the viewer meets only the ones beside his own areas.
    const brickOf = new Map(inForce.map((brick) => [brick.brickId, brick]));
    for (const { nearest, ...place } of figures.places) {
      const brick = brickOf.get(nearest.brickId);
      const area = brick && areas.get(brick.areaCode);
      if (!brick || !area) continue;
      view.places.push({ ...place, areaCode: area.areaCode, areaName: area.areaName, nearestBrickId: brick.brickId, nearestBrickName: brick.brickName, regionCode: area.regionCode });
    }
    return view;
  } catch (error) {
    logWarning("Territory Management: the buildings by brick could not be read", { error, labels: { event: "territory_building_growth_unreadable" } });
    return emptyBuildingGrowthView(true, "The buildings or the bricks could not be read just now, so nothing is ranked. Try again in a minute.");
  }
}
