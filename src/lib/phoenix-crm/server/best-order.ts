import { forbiddenError } from "@/lib/http/api-errors";
import {
  orderManagerDay,
  orderRepDay,
  type ManagerBestOrder,
  type ManagerDayStopPoint,
  type RepBestOrder,
  type RepDayStopPoint,
} from "@/lib/phoenix-crm/best-order-rules";
import { fieldWeekStart } from "@/lib/phoenix-crm/calendar";
import { isUsableFix } from "@/lib/phoenix-crm/geo";
import { planCustomerKey } from "@/lib/phoenix-crm/manager-day-plan";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { chunk, dedupeIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { loadTerritoryCustomers } from "@/lib/phoenix-crm/server/list";
import { loadManagerCustomerPins } from "@/lib/phoenix-crm/server/manager-customers";
import type { ManagerDayGate } from "@/lib/phoenix-crm/server/manager-day-detail";
import { computeManagerReports } from "@/lib/phoenix-crm/server/manager-plan-report";
import { loadPeopleNames } from "@/lib/phoenix-crm/server/people";
import { loadPhoenixCrmToday } from "@/lib/phoenix-crm/server/today";
import { todayByBrick } from "@/lib/phoenix-crm/today-rules";
import { hasOpenRouteServiceKey, OPENROUTESERVICE_CREDIT } from "@/lib/routing/openrouteservice";
import { orderVisits } from "@/lib/routing/visit-order";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Phoenix CRM — the "Best order" button's server half (owner, 15 Dec 2026: "Both plans"). The rules are
 * `best-order-rules.ts`; the call is `src/lib/routing/visit-order.ts`.
 *
 * 🔴 THE POINTS ARE READ HERE AND NEVER LEAVE: each stop's saved place is read server-side, handed to VROOM, and only
 *    the ORDER of ids and the drive totals go back to the browser. Nothing is written — no row, no log of the press.
 * 🔴 Each caller arrives through the gate its own page uses (the route says which), so the button can never open a
 *    day its page would not.
 */

/** A stop's point, or nothing — the same usable-fix rule the Directions link uses. */
function pointOf(lat: unknown, lon: unknown): { lat: number | null; lon: number | null } {
  return isUsableFix(lat, lon) ? { lat: Number(lat), lon: Number(lon) } : { lat: null, lon: null };
}

/**
 * The rep's OWN day, list by list — the day his landing panel shows (`loadPhoenixCrmToday` on his own territory, in
 * the panel's brick order), each stop at the place its Directions link opens. Null with no key, or when the service
 * could not order a list.
 */
export async function loadRepBestOrder(viewer: PhoenixCrmViewer): Promise<RepBestOrder | null> {
  // His landing panel is his own territory only, and so is this.
  const [own] = viewer.ownTerritories;
  if (!own) throw forbiddenError("Only your own day can be put in order here.");
  if (!hasOpenRouteServiceKey()) return null;

  const view = await loadPhoenixCrmToday(viewer, { seatId: own.seatId, test: null });
  const stops = todayByBrick(view.stops).flatMap((group) => group.rows);
  if (stops.length === 0) return { credit: OPENROUTESERVICE_CREDIT, lists: [] };

  // The places of the stops still to visit — the first one, as today.ts takes it for the Directions link.
  const open = stops.filter((stop) => !stop.done).map((stop) => stop.customerId);
  // An empty list reads nothing (`loadTerritoryCustomers` answers it empty at once).
  const { placesByCustomer } = await loadTerritoryCustomers(view.territory.seatId, view.isTest, { onListOnly: true, customerIds: open });
  const points: RepDayStopPoint[] = stops.map((stop) => {
    const [place] = placesByCustomer.get(stop.customerId) ?? [];
    return { customerId: stop.customerId, done: stop.done, listType: stop.listType, ...pointOf(place?.lat, place?.lon) };
  });
  return orderRepDay(points, (list) => orderVisits(list), OPENROUTESERVICE_CREDIT);
}

/**
 * A manager's day, half by half — the planned customers of that day (the weekly report's own plan, as the page draws
 * it), each at its saved point: a rep's customer at his active place, the manager's own customer at its pin. The
 * caller has already passed the page's own gate (`openManagerDay`). Null with no key, or when a half could not be
 * ordered.
 */
export async function loadManagerBestOrder(viewer: PhoenixCrmViewer, day: ManagerDayGate): Promise<ManagerBestOrder | null> {
  if (!hasOpenRouteServiceKey()) return null;
  const { date, isTest, subject } = day;
  const names = await loadPeopleNames([subject.hrId, subject.aboveHrId]);
  const report = (await computeManagerReports(viewer, [subject.hrId], fieldWeekStart(date), isTest, names)).get(subject.hrId) ?? null;
  const halves = report?.days.find((entry) => entry.date === date)?.halves ?? [];

  const planned: Array<{ half: "AM" | "PM"; key: string }> = [];
  for (const half of halves) {
    for (const customer of half.customers) {
      if (customer.key) planned.push({ half: half.half, key: customer.key });
    }
  }
  if (planned.length === 0) return { credit: OPENROUTESERVICE_CREDIT, halves: [] };

  const customerIds = dedupeIds(planned.filter((row) => row.key.startsWith("c:")).map((row) => row.key.slice(2)));
  const ownIds = dedupeIds(planned.filter((row) => row.key.startsWith("m:")).map((row) => row.key.slice(2)));
  const points = new Map<string, { lat: number | null; lon: number | null }>();
  const supabase = getSupabaseAdmin();
  for (const part of chunk(customerIds, 100)) {
    const { data, error } = await supabase
      .from("phoenix_crm_places")
      .select("customer_id, lat, lon, captured_at")
      .in("customer_id", part)
      .eq("status", "active")
      .is("retired_at", null)
      .eq("is_test", isTest)
      .order("captured_at", { ascending: true });
    throwIfError(error);
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const key = planCustomerKey(row.customer_id, null);
      const point = pointOf(row.lat, row.lon);
      // The first usable place, as the rep's Directions link takes it.
      if (key && point.lat !== null && !points.has(key)) points.set(key, point);
    }
  }
  // His own customers through their module's own reader (manager-plan tables are read only inside it).
  for (const [id, pin] of await loadManagerCustomerPins(ownIds)) {
    const key = planCustomerKey(null, id);
    if (key) points.set(key, pointOf(pin.lat, pin.lon));
  }
  const stops: ManagerDayStopPoint[] = planned.map((row) => ({ ...row, ...(points.get(row.key) ?? { lat: null, lon: null }) }));
  return orderManagerDay(stops, (list) => orderVisits(list), OPENROUTESERVICE_CREDIT);
}
