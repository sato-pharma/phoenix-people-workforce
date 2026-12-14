import type { VisitOrder, VisitOrderStop } from "@/lib/routing/visit-order";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";

/**
 * Phoenix CRM — the "Best order" button, its pure half (owner, 15 Dec 2026: "VROOM", then "Both plans").
 *
 * A medical rep's own day and a district manager's day can each be shown in the shortest drive — a SUGGESTION he can
 * take or leave. 🔴 GOLDEN RULE #1: it is his own work, it is optional, it saves nothing, it changes no record, it
 * never asks the phone where he is, and the answer says only the suggested order and the drive time. It never compares
 * him with anything.
 *
 * 🔴 AM · PM · PHARMACIES ARE THREE LISTS APART: each list is ordered on its own and never mixed with another — an AM
 *    account is never put into the PM drive. A manager's AM half and PM half are likewise ordered apart.
 * 🔴 NO POINT LEAVES THE SERVER. The answers below carry ids (customer ids, or the manager plan's `c:` / `m:` keys)
 *    and two totals — never a coordinate. `tests/visit-order.test.ts` reads these types to hold that.
 *
 * Pure: no I/O. The server half is `server/best-order.ts`; the call itself is `src/lib/routing/visit-order.ts`.
 */

/** One list of the rep's day, in the suggested order. */
export type BestOrderList = {
  listType: PhoenixCrmListType;
  /** Customer ids, the first visit first. */
  order: string[];
  minutes: number;
  km: number | null;
  /** Not in the suggestion (no saved place yet, or not reachable on the map) — kept in his own order, after it. */
  unplaced: string[];
  /** Already visited today: left out of the suggestion, listed after it. */
  done: string[];
};

/** The rep's answer: one entry per list that has a stop, AM, then PM, then Pharmacies. */
export type RepBestOrder = { lists: BestOrderList[]; credit: string };

/** One half of the manager's day, in the suggested order. */
export type ManagerBestOrderHalf = {
  half: "AM" | "PM";
  /** The plan's customer keys (`c:<id>` / `m:<id>`), the first visit first. */
  order: string[];
  minutes: number;
  km: number | null;
  unplaced: string[];
};

export type ManagerBestOrder = { halves: ManagerBestOrderHalf[]; credit: string };

/** What the rep's route answers: his customer ids per list and the drive totals — never a point. Null: not worked out. */
export type RepBestOrderResponse = { bestOrder: RepBestOrder | null; success: true };

/** What the manager-day route answers: the plan's keys per half and the drive totals — never a point. */
export type ManagerBestOrderResponse = { bestOrder: ManagerBestOrder | null; success: true };

/** The note under the rep's suggestion. */
export const REP_BEST_ORDER_START_NOTE = "Starting from your first visit.";
/** The note under the manager's suggestion. */
export const MANAGER_BEST_ORDER_START_NOTE = "Starting from the first visit of the half.";

const LIST_ORDER: readonly PhoenixCrmListType[] = ["AM", "PM", "Pharmacy"];

/** A stop of the rep's day as the server reads it: its list, whether he has been, and its saved point. */
export type RepDayStopPoint = { customerId: string; listType: PhoenixCrmListType; done: boolean; lat: number | null; lon: number | null };

export type ListOrderer = (stops: readonly VisitOrderStop[]) => Promise<VisitOrder | null>;

/**
 * The rep's day, list by list. Stops arrive in the order his day shows them; each list keeps that order going in,
 * so its first stop is the start. Done stops never go in. Null when any list could not be ordered — the button says
 * so once, rather than show half a day.
 */
export async function orderRepDay(stops: readonly RepDayStopPoint[], orderList: ListOrderer, credit: string): Promise<RepBestOrder | null> {
  const lists: BestOrderList[] = [];
  for (const listType of LIST_ORDER) {
    const mine = stops.filter((stop) => stop.listType === listType);
    if (mine.length === 0) continue;
    const open = mine.filter((stop) => !stop.done).map((stop) => ({ id: stop.customerId, lat: stop.lat, lon: stop.lon }));
    const done = mine.filter((stop) => stop.done).map((stop) => stop.customerId);
    const ordered = open.length > 0 ? await orderList(open) : { km: null, minutes: 0, order: [], unplaced: [] };
    if (!ordered) return null;
    lists.push({ done, km: ordered.km, listType, minutes: ordered.minutes, order: ordered.order, unplaced: ordered.unplaced });
  }
  return { credit, lists };
}

/** A planned customer of the manager's day: its half, its plan key and its saved point. */
export type ManagerDayStopPoint = { half: "AM" | "PM"; key: string; lat: number | null; lon: number | null };

/** The manager's day, half by half — AM, then PM, each ordered apart. Null when either could not be ordered. */
export async function orderManagerDay(stops: readonly ManagerDayStopPoint[], orderList: ListOrderer, credit: string): Promise<ManagerBestOrder | null> {
  const halves: ManagerBestOrderHalf[] = [];
  for (const half of ["AM", "PM"] as const) {
    const seen = new Set<string>();
    const mine = stops.filter((stop) => stop.half === half && !seen.has(stop.key) && Boolean(seen.add(stop.key)));
    if (mine.length === 0) continue;
    const ordered = await orderList(mine.map((stop) => ({ id: stop.key, lat: stop.lat, lon: stop.lon })));
    if (!ordered) return null;
    halves.push({ half, km: ordered.km, minutes: ordered.minutes, order: ordered.order, unplaced: ordered.unplaced });
  }
  return { credit, halves };
}

/** "about 42 min of driving · 18.5 km" — his own drive, nothing else. */
export function driveLine(minutes: number, km: number | null): string {
  const time = minutes < 1 ? "under a minute of driving" : `about ${minutes} min of driving`;
  return km === null ? time : `${time} · ${km} km`;
}
