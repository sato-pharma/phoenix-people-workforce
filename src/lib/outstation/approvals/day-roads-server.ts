/**
 * Reads a trip's day points and asks the free road service for the road through each day.
 *
 * openrouteservice (HeiGIT, OpenStreetMap roads) with the key Phoenix already holds: 2,000 routes a
 * day and 40 a minute, free. The points are read here, from the same readers as the trip page, so
 * the browser can never have an arbitrary route worked out on our key. A day the service cannot
 * answer is left out, and its map keeps the straight line. Nothing is written.
 */

import { cairoDateOnly } from "@/lib/outstation/departure-evidence";
import { loadCrmTripEvidence } from "@/lib/outstation/crm-trip-evidence-reader";
import { getOutstationRequestById } from "@/lib/outstation/service";
import { approverTripPhotos } from "@/lib/outstation/trip-evidence-photos";
import { tripSpan } from "@/lib/outstation/trip-span";
import {
  hasOpenRouteServiceKey,
  OPENROUTESERVICE_CREDIT,
  openRouteServiceDriveThrough,
  type OpenRoadRoute,
} from "@/lib/routing/openrouteservice";

import { deskDayMaps } from "./day-map";
import { dayRoadPoints, type TripDayRoads } from "./day-roads";

/** One trip never takes more than a quarter of the service's 40 routes a minute. */
const MAX_DAYS = 10;
/** The road through fixed points does not change while the page is being read, so it is asked once. */
const REMEMBERED_ROADS = 300;
const remembered = new Map<string, OpenRoadRoute>();

export async function loadTripDayRoads(requestId: number): Promise<TripDayRoads | null> {
  const request = await getOutstationRequestById(requestId);
  if (!request) return null;
  const empty: TripDayRoads = { credit: OPENROUTESERVICE_CREDIT, days: [] };
  const start = cairoDateOnly(request.tripStartDate);
  if (!hasOpenRouteServiceKey() || !start) return empty;

  const crm = await loadCrmTripEvidence(requestId);
  const maps = deskDayMaps({
    dayKeys: tripSpan(start, cairoDateOnly(request.tripEndDate) ?? start).dayKeys,
    days: crm.reading?.days ?? [],
    hasTripRoute: false,
    photos: approverTripPhotos(request),
    stops: request.journeyStops ?? [],
  });

  const roads = await Promise.all(
    maps
      .map((map) => ({ date: map.date, points: dayRoadPoints(map) }))
      .filter((day) => day.points.length > 1)
      .slice(0, MAX_DAYS)
      .map(async ({ date, points }) => {
        const key = points.map((point) => `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`).join("|");
        const road = remembered.get(key) ?? (await openRouteServiceDriveThrough(points));
        if (!road?.polyline) return null;
        if (!remembered.has(key)) {
          remembered.set(key, road);
          if (remembered.size > REMEMBERED_ROADS) remembered.delete(remembered.keys().next().value!);
        }
        return { date, distanceKm: Math.round(road.distanceMeters / 100) / 10, encodedPolyline: road.polyline };
      }),
  );
  return { ...empty, days: roads.filter((road): road is NonNullable<typeof road> => road !== null) };
}
