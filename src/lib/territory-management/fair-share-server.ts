/**
 * Territory Management — the fair-share suggestion's reader (rule: `fair-share.ts`).
 *
 * The areas and their bricks come through `loadTerritoryMap`, the same scoped read the map draws, and the customers
 * through My map's own reader and rules, so a doctor sits on the list the rest of Phoenix puts him on. A customer is
 * counted in the brick his place is filed under, once per brick.
 *
 * 🔴 IT NEVER THROWS for a source that could not be read: it says so and suggests nothing, never a suggestion worked
 * out from half the customers.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { todayInCairo } from "@/lib/date-only";
import { logWarning } from "@/lib/observability/log";
import { buildMyMapPins, type MyMapLayer } from "@/lib/phoenix-crm/my-map-rules";
import { seatOccupants } from "@/lib/phoenix-crm/scope";
import { selectByIds } from "@/lib/phoenix-crm/server/db";
import { readWorldFacts } from "@/lib/phoenix-crm/server/my-map";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { PHOENIX_CRM_DEFAULT_SETTINGS } from "@/lib/phoenix-crm/types";
import { suggestFairShare, type FairShareAnswer, type FairShareCounts } from "@/lib/territory-management/fair-share";
import { territorySeatsOfAreas } from "@/lib/territory-management/hexagon-rules";
import { loadTerritoryMap } from "@/lib/territory-management/service";

export type FairShareView = FairShareAnswer & {
  note: string | null;
  unavailable: boolean;
  /** Customers of these areas whose place is on no brick of the map, so they are in no share. */
  withoutBrick: number;
};

function emptyView(list: MyMapLayer, unavailable: boolean, note: string): FairShareView {
  return { areas: [], evenShare: 0, leftOut: [], list, moves: [], note, unavailable, withoutBrick: 0 };
}

export async function loadFairShare(params: { access: AccessContext; areaCodes: string[]; lineCode: string; list: MyMapLayer }): Promise<FairShareView> {
  const { list } = params;
  try {
    const map = await loadTerritoryMap(params);
    if (map.areas.length < 2) return emptyView(list, false, "Choose at least two areas of the line: a share can only be levelled between areas.");
    const org = await loadPhoenixCrmOrg();
    const seats = territorySeatsOfAreas(
      org.seats.values(),
      params.lineCode,
      new Set(map.areas.map((area) => area.areaCode)),
      (seatId) => org.seats.get(seatId)?.isOtherPseudoDm === true,
    );
    // An area counts as worked while any of its territories has someone on it.
    const worked = new Set(seats.filter((seat) => seatOccupants(seat).length > 0).map((seat) => seat.areaCode));
    const seatIds = seats.filter((seat) => worked.has(seat.areaCode)).map((seat) => seat.seatId);
    const [facts, filed] = await Promise.all([
      readWorldFacts(seatIds, false, todayInCairo()),
      selectByIds<{ brick_id: string | null; id: string }>("phoenix_crm_places", "id, brick_id", "seat_id", seatIds, (query) => query.eq("status", "active").eq("is_test", false)),
    ]);
    const brickOf = new Map(filed.map((place) => [String(place.id), place.brick_id]));
    const { customers, pins } = buildMyMapPins({
      customers: facts.customers,
      gradeTargets: PHOENIX_CRM_DEFAULT_SETTINGS.gradeTargets,
      newSince: "9999-12-31",
      places: facts.places,
      planned: null,
      seats: seats.map((seat) => ({ line: seat.lineName, name: "", people: "", seatId: seat.seatId })),
      visits: [],
    });
    const onMap = new Set(map.bricks.map((brick) => brick.brickId));
    const counts = new Map<string, FairShareCounts>();
    const counted = new Set<string>();
    const lost = new Set<number>();
    for (const pin of pins) {
      const brickId = brickOf.get(pin.id);
      if (!brickId || !onMap.has(brickId)) {
        lost.add(pin.customer);
        continue;
      }
      const once = `${brickId}|${pin.customer}|${pin.layer}`;
      if (counted.has(once)) continue;
      counted.add(once);
      const entry = counts.get(brickId) ?? { AM: 0, PM: 0, Pharmacy: 0 };
      entry[pin.layer] += 1;
      counts.set(brickId, entry);
    }
    const answer = suggestFairShare({
      areas: map.areas.map((area) => ({ areaCode: area.areaCode, areaName: area.areaName, vacant: !worked.has(area.areaCode) })),
      bricks: map.bricks.map((brick) => ({
        areaCode: brick.areaCode,
        brickId: brick.brickId,
        brickName: brick.brickName,
        counts: counts.get(brick.brickId) ?? { AM: 0, PM: 0, Pharmacy: 0 },
        lat: brick.lat,
        lng: brick.lng,
      })),
      list,
    });
    const note = customers.length === 0 ? "None of the chosen areas has a customer with a place on the map yet." : null;
    return { ...answer, note, unavailable: false, withoutBrick: lost.size };
  } catch (error) {
    logWarning("Territory Management: the fair-share suggestion could not be read", { error, labels: { event: "territory_fair_share_unreadable" } });
    return emptyView(list, true, "The customers could not be read just now, so nothing is suggested. Try again.");
  }
}
