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
import {
  countTerritoryHexagons,
  emptyTerritoryHexagonView,
  TERRITORY_HEX_RESOLUTION,
  territorySeatsOfAreas,
  type TerritoryHexagonView,
} from "@/lib/territory-management/hexagon-rules";
import { loadTerritoryMap } from "@/lib/territory-management/service";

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

    const { hexagons, coverDropped } = countTerritoryHexagons({
      cover,
      pins: built.pins,
      bricks: map.bricks,
      cellOf: (lat, lng) => h3.cellOf(lat, lng, TERRITORY_HEX_RESOLUTION),
      boundaryOf: h3.boundaryOf,
    });

    const notes = [
      seats.length === 0 ? "No Phoenix CRM territory sits in the chosen areas yet, so every hexagon reads 0 customers." : null,
      coverDropped ? "The chosen areas are too wide to draw every empty hexagon, so only hexagons with a customer or a brick are drawn." : null,
    ].filter((note): note is string => note !== null);

    return {
      unavailable: false,
      note: notes.length > 0 ? notes.join(" ") : null,
      resolution: TERRITORY_HEX_RESOLUTION,
      hexagons,
      territories: seats.length,
      withoutPin: built.withoutPin,
    };
  } catch (error) {
    logWarning("Territory Management hexagons could not be read", { error, labels: { event: "territory_hexagons_unreadable" } });
    return emptyTerritoryHexagonView(true, "The customers or the bricks of these areas could not be read just now, so no hexagon is drawn. Try again in a minute.");
  }
}
