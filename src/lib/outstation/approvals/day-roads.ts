/**
 * The road through a trip day's own points, for the approver's day map.
 *
 * The map joined a day's visits, photos and stops with straight lines, which cut across fields and
 * the Nile. This turns the same points, in the same order (day-route-line.ts), into the list a road
 * service is asked for, and says what comes back. Pure: no React, no fetch, no clock.
 *
 * 🔴 It is a drawing. The figure is the road through the points Phoenix holds, never the road the
 *    employee is proven to have driven, so nothing is priced, refused, flagged or reviewed on it.
 */

import type { DayRoutePoint } from "@/lib/outstation/day-route-line";
import { dayRouteLine } from "@/lib/outstation/day-route-line";

import type { DeskDayMap } from "./day-map";

export type TripDayRoad = { date: string; distanceKm: number; encodedPolyline: string };
export type TripDayRoads = { credit: string; days: TripDayRoad[] };

/** Two saves this close are one place: a second visit in the same building, or GPS drift at a desk. */
export const SAME_PLACE_METERS = 40;

function metersBetween(a: DayRoutePoint, b: DayRoutePoint): number {
  const toRadians = Math.PI / 180;
  const half =
    Math.sin(((b.lat - a.lat) * toRadians) / 2) ** 2 +
    Math.cos(a.lat * toRadians) * Math.cos(b.lat * toRadians) * Math.sin(((b.lng - a.lng) * toRadians) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(half));
}

/** The day's points in the order they happened, with stays in one place kept once. */
export function dayRoadPoints(map: Pick<DeskDayMap, "checkins" | "markers">): DayRoutePoint[] {
  const kept: DayRoutePoint[] = [];
  for (const point of dayRouteLine(map.checkins, map.markers)) {
    const last = kept[kept.length - 1];
    if (!last || metersBetween(last, point) > SAME_PLACE_METERS) kept.push(point);
  }
  return kept;
}
