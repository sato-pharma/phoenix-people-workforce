/**
 * Prospection — the page's reader (rules: `match.ts`, `scopes.ts`, `area-marks.ts`). One choice at a time: a rep's own territory, or
 * the region a manager holds, or one of the territories in it. Who opens it is `canReadProspection` (`audience.ts`),
 * asked by the page.
 *
 * It writes nothing, and it never throws: a source that could not be read is said in words, never drawn as an empty area.
 */

import { unstable_cache } from "next/cache";

import { loadBrickCentroids } from "@/lib/crm/brick-geo";
import { districtAt } from "@/lib/geo/egypt-districts";
import { logWarning } from "@/lib/observability/log";
import { seatOccupants, territoryName, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { canReadMyMap, readWorldFor, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { boardSeats } from "@/lib/phoenix-crm/server/customer-potential-board";
import { selectByIds } from "@/lib/phoenix-crm/server/db";
import { mapSeats } from "@/lib/phoenix-crm/server/my-map";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { runStepsPaced } from "@/lib/platform/yield-to-event-loop";
import { marketerReach } from "@/lib/prospection/audience";
import { areaBox, buildProspectsSteps, withoutStrays, type ListedCustomer } from "@/lib/prospection/match";
import type { ProspectChoice, ProspectionView, ProspectRow } from "@/lib/prospection/rules";
import { areasOf, marksOfSteps, pickScope, prospectScopes, seatsCovering, type LineArea } from "@/lib/prospection/scopes";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type CustomerRow = { id: string; list_type: string | null; name: string | null; speciality: string | null };
type PlaceRow = { customer_id: string; id: string; lat: number | null; lon: number | null };

/**
 * Who covers what, from the organogram's own map. 🔴 The lines do not divide the country alike: CNS has one rep for both
 * halves of Qena, so a seat's own `areaCode` is only the first of its areas.
 */
const loadLineAreas = unstable_cache(
  async (): Promise<LineArea[]> => {
    const { data, error } = await getSupabaseAdmin().from("au_v_line_area_map").select("line_code, area_code, rep_seat_id, dm_seat_id").is("effective_to", null);
    if (error) throw error;
    return (data ?? []) as LineArea[];
  },
  ["prospection-line-areas-v1"],
  { revalidate: 300, tags: ["sos-reference"] },
);

/** Everybody on our reps' lists in these territories, validated or waiting, with the points of those who have one. */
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

/** Egypt's own ground, from the official districts: a mark never crosses the sea. */
const onLand = (point: { lat: number; lon: number }) => districtAt(point.lat, point.lon) !== null;

async function readPlacesWithin(box: NonNullable<ReturnType<typeof areaBox>>): Promise<ProspectRow[]> {
  const { data, error } = await getSupabaseAdmin().rpc("prospect_places_within", { p_east: box.east, p_north: box.north, p_south: box.south, p_west: box.west });
  if (error) throw error;
  return (data ?? []) as ProspectRow[];
}

/**
 * The territories this reader may put on the map: My map's own, or a marketer's lines, bounded by the Customer potential
 * board's own reader so the two can never give a product manager different lines. The "Others" seat is no area.
 */
async function prospectionSeats(viewer: PhoenixCrmViewer): Promise<OrgSeat[]> {
  if (canReadMyMap(viewer)) return mapSeats(viewer);
  const reach = marketerReach(viewer);
  if (!reach) return [];
  const seats = await boardSeats(viewer, reach);
  return mapSeats({ ...viewer, ownTerritories: [], scopeTerritories: seats });
}

/** `borders: false` for a caller that draws no map: working the borders out is most of the time this takes. */
export async function loadProspection(viewer: PhoenixCrmViewer, requestedId: string | null, { borders = true }: { borders?: boolean } = {}): Promise<ProspectionView> {
  const own = new Set(viewer.ownTerritories.map((seat) => seat.seatId));
  const seats = await prospectionSeats(viewer).catch((error: unknown) => {
    logWarning("Prospection's territories could not be read", { error, labels: { event: "prospection_unreadable" } });
    return null;
  });
  if (!seats) return { choices: [], lineName: null, marks: [], onOurLists: 0, places: [], release: null, scope: "manager", shownId: null, unavailable: "map" };
  const scopes = prospectScopes(viewer, seats);
  const scope = pickScope(viewer, scopes, requestedId);
  const view: ProspectionView = {
    choices: [],
    lineName: scope?.seat.lineName ?? null,
    marks: [],
    onOurLists: 0,
    places: [],
    release: null,
    scope: marketerReach(viewer) === null && seats.every((entry) => own.has(entry.seatId)) ? "rep" : "manager",
    shownId: scope?.seat.seatId ?? null,
    unavailable: null,
  };
  if (!scope) return { ...view, unavailable: "no_territory" };
  try {
    const [allBricks, names, lineAreas] = await Promise.all([loadBrickCentroids(), scopes.length > 1 ? loadPeopleNames(scopes.flatMap((entry) => seatOccupants(entry.seat))) : null, loadLineAreas()]);
    const choices = scopes.map(
      (entry): ProspectChoice => ({
        group: entry.region ? territoryName(entry.region) : "Other territories",
        id: entry.seat.seatId,
        kind: entry.kind,
        name: territoryName(entry.seat),
        people: names ? seatOccupants(entry.seat).map((hrId) => nameOf(names, hrId, "Unnamed")).join(" + ") || "Vacant" : "",
      }),
    );
    // The centroid reader answers an empty list when it fails: no bricks at all is a failed read, never an empty area.
    if (allBricks.length === 0) return { ...view, choices, unavailable: "map" };
    const bricks = withoutStrays(allBricks);
    const areas = areasOf(scope, lineAreas);
    const box = areaBox(bricks, areas);
    if (!box) return { ...view, choices, unavailable: "no_area" };
    const [customers, places] = await Promise.all([readOurLists(seatsCovering(viewer.org, areas, lineAreas), readWorldFor(viewer, null)), readPlacesWithin(box)]);
    const built = await runStepsPaced(buildProspectsSteps({ areas, bricks, customers, lineCode: scope.seat.lineCode, places }));
    const marks = borders ? await runStepsPaced(marksOfSteps({ areas, bricks, lineAreas, onLand, places: built.places, scope })) : [];
    return { ...view, ...built, choices, marks, release: places[0]?.release ?? null };
  } catch (error) {
    logWarning("Prospection could not be read", { error, labels: { event: "prospection_unreadable" } });
    return { ...view, unavailable: "map" };
  }
}
