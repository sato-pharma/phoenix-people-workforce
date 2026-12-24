/**
 * Territory Management — the hexagon view's reader (owner, 15 Dec 2026: "Egypt cut into equal hexagons, each
 * showing its AM, PM and pharmacy customers as three separate counts … Admin only."). Rules: `hexagon-rules.ts`.
 *
 * WHAT IT READS, AND WHY THAT WAY:
 *   - the line's selected areas, their outlines and their bricks through `loadTerritoryMap` — the same
 *     scoped read the map draws, so a forged area code or a region outside the viewer's own is refused here
 *     exactly as it is there;
 *   - the Phoenix CRM territories of those areas from the organogram: a territory (REP) seat carries its own
 *     `line_code` and `area_code`, and on 15 Dec 2026 every one of the 111 REP seats outside "Others" did, each
 *     area in the line's own area map (38 Anti Infective, 35 CNS, 38 Pedia). So a seat is in when its line is
 *     the chosen line and its area one of the chosen areas — no point-in-polygon guess;
 *   - those territories' active places of active customers in the REAL world (`is_test = false`) through My
 *     map's own reader and rules (`readWorldFacts`, `buildMyMapPins`), so a pin's list is decided by
 *     `mapLayerOf` exactly as My map draws it.
 *
 *   - the open-data facts of every cell it draws (population from Kontur, pharmacies on the Overture open
 *     map) from `geo_open_hexagon_facts`, in ONE call to `geo_open_hexagon_facts_for` — a PostgREST .in()
 *     over 20,000 cells would pass the header limit. If that read fails the customers still draw, the open
 *     data reads `openData: false` and the screen says so;
 *   - the buildings gained from 2016 to 2023 per hexagon through `loadBuildingsByHexagon`, the same counts the
 *     brick ranking shares out, with the hexagons past the outlines where a chosen brick grew. A failed read says `buildings: false`, and the rest still draws.
 *
 * 🔴 IT NEVER THROWS. A source that could not be read logs and answers `unavailable: true` with a sentence; the
 * screen prints it and draws no hexagon, never an empty map as if nobody were there.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { todayInCairo } from "@/lib/date-only";
import { loadH3Cells } from "@/lib/maps/h3-cells";
import { logWarning } from "@/lib/observability/log";
import { buildMyMapPins } from "@/lib/phoenix-crm/my-map-rules";
import { readWorldFacts } from "@/lib/phoenix-crm/server/my-map";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { PHOENIX_CRM_DEFAULT_SETTINGS } from "@/lib/phoenix-crm/types";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { loadBuildingsByHexagon } from "@/lib/territory-management/building-growth";
import {
  countTerritoryHexagons,
  emptyTerritoryHexagonView,
  growthCellsAround,
  type OpenHexagonFacts,
  TERRITORY_HEX_RESOLUTION,
  territorySeatsOfAreas,
  type TerritoryHexagonView,
  withNewBuildings,
  withOpenHexagonFacts,
} from "@/lib/territory-management/hexagon-rules";
import { loadTerritoryMap } from "@/lib/territory-management/service";

/** The population and open-map pharmacies of these cells; null when they could not be read. */
async function readOpenHexagonFacts(cells: string[]): Promise<Map<string, OpenHexagonFacts> | null> {
  const facts = new Map<string, OpenHexagonFacts>();
  if (cells.length === 0) return facts;
  try {
    const { data, error } = await getSupabaseAdmin().rpc("geo_open_hexagon_facts_for", { cells });
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ cell: string; population: number | null; pharmacies: number | null }>) {
      facts.set(row.cell, { population: Number(row.population ?? 0), pharmacies: Number(row.pharmacies ?? 0) });
    }
    return facts;
  } catch (error) {
    logWarning("Territory Management hexagons: the open-data facts could not be read", { error, labels: { event: "territory_hexagons_open_data_unreadable" } });
    return null;
  }
}

export async function loadTerritoryHexagons(params: { access: AccessContext; areaCodes: string[]; lineCode: string }): Promise<TerritoryHexagonView> {
  try {
    const map = await loadTerritoryMap(params);
    if (map.areas.length === 0) return emptyTerritoryHexagonView(false, "None of the chosen areas is on this line in your scope.");

    const areaCodes = new Set(map.areas.map((area) => area.areaCode));
    const org = await loadPhoenixCrmOrg();
    const seats = territorySeatsOfAreas(org.seats.values(), params.lineCode, areaCodes, (seatId) => org.seats.get(seatId)?.isOtherPseudoDm === true);

    const [h3, facts] = await Promise.all([
      loadH3Cells(),
      seats.length > 0
        ? readWorldFacts(
            seats.map((seat) => seat.seatId),
            false,
            todayInCairo(),
          )
        : Promise.resolve({ places: [], customers: [], visits: [] }),
    ]);

    const built = buildMyMapPins({
      seats: seats.map((seat) => ({ seatId: seat.seatId, name: "", people: "", line: seat.lineName })),
      places: facts.places,
      customers: facts.customers,
      visits: [],
      planned: null,
      newSince: "9999-12-31",
      gradeTargets: PHOENIX_CRM_DEFAULT_SETTINGS.gradeTargets,
    });

    const cover: string[] = [];
    for (const area of map.areas) {
      if (area.hull.length < 3) continue;
      cover.push(...h3.cellsInside(area.hull.map((point) => [point.lng, point.lat] as [number, number]), TERRITORY_HEX_RESOLUTION));
    }

    const { hexagons: counted, coverDropped } = countTerritoryHexagons({
      cover,
      pins: built.pins,
      bricks: map.bricks,
      cellOf: (lat, lng) => h3.cellOf(lat, lng, TERRITORY_HEX_RESOLUTION),
      boundaryOf: h3.boundaryOf,
    });

    const buildings = await loadBuildingsByHexagon();
    const drawn = new Set(counted.map((hexagon) => hexagon.cell));
    const around = buildings ? growthCellsAround({ ...buildings, brickIds: new Set(map.bricks.map((brick) => brick.brickId)), drawn }) : [];
    const openFacts = await readOpenHexagonFacts([...drawn, ...around]);
    // A hexagon out there holds no customer and no brick of these areas: with one it would be among `counted`.
    const empty = countTerritoryHexagons({ bricks: [], boundaryOf: h3.boundaryOf, cellOf: () => "", cover: around, pins: [] }).hexagons;
    const [hexagons, growthAround] = [counted, empty].map((cells) =>
      withNewBuildings(withOpenHexagonFacts(cells, openFacts ?? new Map()), buildings?.byHexagon ?? new Map()),
    );

    const notes = [
      seats.length === 0 ? "No Phoenix CRM territory sits in the chosen areas yet, so every hexagon reads 0 customers." : null,
      openFacts === null ? "The population and open-map pharmacy figures could not be read just now; the customers are drawn." : null,
      buildings === null ? "The new-building figures could not be read just now; everything else is drawn." : null,
      coverDropped ? "The chosen areas are too wide to draw every empty hexagon, so only hexagons with a customer or a brick are drawn." : null,
    ].filter((note): note is string => note !== null);

    return {
      unavailable: false,
      note: notes.length > 0 ? notes.join(" ") : null,
      resolution: TERRITORY_HEX_RESOLUTION,
      growthAround,
      hexagons,
      territories: seats.length,
      withoutPin: built.withoutPin,
      openData: openFacts !== null,
      buildings: buildings !== null,
    };
  } catch (error) {
    logWarning("Territory Management hexagons could not be read", { error, labels: { event: "territory_hexagons_unreadable" } });
    return emptyTerritoryHexagonView(true, "The customers or the bricks of these areas could not be read just now, so no hexagon is drawn. Try again in a minute.");
  }
}
