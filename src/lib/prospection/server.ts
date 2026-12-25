/**
 * Prospection — the page's reader (rules: `match.ts`). One territory at a time: the rep's own, or the one a manager picks
 * from those he reads. Who opens it is My map's gate, `canReadMyMap`, asked by the page.
 *
 * It writes nothing, and it never throws: a source that could not be read is said in words, never drawn as an empty area.
 */

import { loadBrickCentroids } from "@/lib/crm/brick-geo";
import { logWarning } from "@/lib/observability/log";
import { seatOccupants, territoryName, TERRITORY_TIER, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { canReadMyMap, readWorldFor, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { selectByIds } from "@/lib/phoenix-crm/server/db";
import { mapSeats } from "@/lib/phoenix-crm/server/my-map";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { areaBox, buildProspects, type ListedCustomer } from "@/lib/prospection/match";
import type { ProspectionView, ProspectRow } from "@/lib/prospection/rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type CustomerRow = { id: string; list_type: string | null; name: string | null; speciality: string | null };
type PlaceRow = { customer_id: string; id: string; lat: number | null; lon: number | null };

/** Everybody on our reps' lists in one area, validated or waiting, with the points of those who have one. */
async function readOurLists(seatIds: readonly string[], isTest: boolean): Promise<ListedCustomer[]> {
  const [customers, places] = await Promise.all([
    selectByIds<CustomerRow>("phoenix_crm_customers", "id, name, list_type, speciality", "seat_id", seatIds, (query) => query.in("status", ["active", "pending"]).neq("list_type", "Pharmacy").eq("is_test", isTest)),
    selectByIds<PlaceRow>("phoenix_crm_places", "id, customer_id, lat, lon", "seat_id", seatIds, (query) => query.eq("status", "active").eq("is_test", isTest)),
  ]);
  const points = new Map<string, Array<{ lat: number; lon: number }>>();
  for (const place of places) {
    if (typeof place.lat !== "number" || typeof place.lon !== "number") continue;
    points.set(place.customer_id, [...(points.get(place.customer_id) ?? []), { lat: place.lat, lon: place.lon }]);
  }
  return customers.map((customer) => ({ building: customer.list_type === "AM", name: customer.name ?? "", points: points.get(customer.id) ?? [], speciality: customer.speciality }));
}

/** Every line's territories in this area, a vacant one included: whoever is on any of our lists is not a prospect. */
function seatsOfArea(viewer: PhoenixCrmViewer, seat: OrgSeat): string[] {
  const same = [...viewer.org.seats.values()].filter((entry) => entry.tier === TERRITORY_TIER && seat.areaCode && entry.areaCode === seat.areaCode).map((entry) => entry.seatId);
  return [...new Set([seat.seatId, ...same])];
}

async function readPlacesWithin(box: NonNullable<ReturnType<typeof areaBox>>): Promise<ProspectRow[]> {
  const { data, error } = await getSupabaseAdmin().rpc("prospect_places_within", { p_east: box.east, p_north: box.north, p_south: box.south, p_west: box.west });
  if (error) throw error;
  return (data ?? []) as ProspectRow[];
}

export async function loadProspection(viewer: PhoenixCrmViewer, requestedSeatId: string | null): Promise<ProspectionView> {
  const own = new Set(viewer.ownTerritories.map((seat) => seat.seatId));
  const seats = canReadMyMap(viewer) ? mapSeats(viewer) : [];
  // The one asked for when it is his to read, else his own, else the first.
  const seat = seats.find((entry) => entry.seatId === requestedSeatId) ?? seats.find((entry) => own.has(entry.seatId)) ?? seats[0] ?? null;
  const view: ProspectionView = {
    lineName: seat?.lineName ?? null,
    onOurLists: 0,
    places: [],
    release: null,
    scope: seats.every((entry) => own.has(entry.seatId)) ? "rep" : "manager",
    seatId: seat?.seatId ?? null,
    territories: [],
    unavailable: null,
  };
  if (!seat) return { ...view, unavailable: "no_territory" };
  try {
    const [bricks, names, customers] = await Promise.all([
      loadBrickCentroids(),
      seats.length > 1 ? loadPeopleNames(seats.flatMap(seatOccupants)) : null,
      readOurLists(seatsOfArea(viewer, seat), readWorldFor(viewer, null)),
    ]);
    const territories = seats.map((entry) => ({
      line: entry.lineName,
      name: territoryName(entry),
      people: names ? seatOccupants(entry).map((hrId) => nameOf(names, hrId, "Unnamed rep")).join(" + ") || "Vacant" : "",
      seatId: entry.seatId,
    }));
    // The centroid reader answers an empty list when it fails: no bricks at all is a failed read, never an empty area.
    if (bricks.length === 0) return { ...view, territories, unavailable: "map" };
    const box = seat.areaCode ? areaBox(bricks, seat.areaCode) : null;
    if (!seat.areaCode || !box) return { ...view, territories, unavailable: "no_area" };
    const places = await readPlacesWithin(box);
    return { ...view, ...buildProspects({ areaCode: seat.areaCode, bricks, customers, lineCode: seat.lineCode, places }), release: places[0]?.release ?? null, territories };
  } catch (error) {
    logWarning("Prospection could not be read", { error, labels: { event: "prospection_unreadable" } });
    return { ...view, unavailable: "map" };
  }
}
