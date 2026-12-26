/**
 * Server-only openrouteservice client — the free BACKUP road route for an outstation claim, used
 * only when Google Routes gives no distance (owner, 14 Dec 2026: "Free backup for Google").
 *
 * WHY A BACKUP AND NEVER A PRICE. Measured on 18 real car claims (14 Dec 2026), the OpenStreetMap
 * road distance ran a median 6.8% SHORTER than Google's and up to 24% shorter: Google's figure is
 * the fastest route, the open router takes its own. So a claim measured here is never priced or
 * refused on this figure alone — `outstation/service.ts` files it as needs review, with the figure
 * and where it came from written in its reason, and a person decides.
 *
 * Service: openrouteservice by HeiGIT, public API, free Standard plan — 2,000 directions a day and
 * 40 a minute, data © OpenStreetMap contributors (ODbL). The host moved to api.heigit.org; the old
 * api.openrouteservice.org answers 410 since 24 Nov 2026. With no OPENROUTESERVICE_API_KEY set,
 * nothing is called and nothing changes.
 */

const OPENROUTESERVICE_TIMEOUT_MS = 8_000;
export const OPENROUTESERVICE_DIRECTIONS_URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-car";
/** Credit the licence asks for, written wherever a distance from this service is shown. */
export const OPENROUTESERVICE_CREDIT = "openrouteservice, © OpenStreetMap contributors";

type LatLng = { lat: number; lng: number };

export type OpenRoadRoute = {
  distanceMeters: number;
  durationSeconds: number | null;
  /** Encoded polyline, precision 5 — the same encoding Google's routes are stored in. */
  polyline: string | null;
};

export function getOpenRouteServiceKey(): string {
  return (process.env.OPENROUTESERVICE_API_KEY ?? "").trim();
}

export function hasOpenRouteServiceKey(): boolean {
  return getOpenRouteServiceKey().length > 0;
}

function finitePoint(point: LatLng): boolean {
  return Number.isFinite(point.lat) && Number.isFinite(point.lng) && !(point.lat === 0 && point.lng === 0);
}

/** Read the route out of a directions answer; null for anything that is not one real driving route. */
export function readOpenRoadRoute(payload: unknown): OpenRoadRoute | null {
  if (!payload || typeof payload !== "object") return null;
  const routes = (payload as { routes?: unknown }).routes;
  if (!Array.isArray(routes) || routes.length === 0) return null;
  const route = routes[0] as { geometry?: unknown; summary?: { distance?: unknown; duration?: unknown } };
  const distance = Number(route.summary?.distance);
  if (!Number.isFinite(distance) || distance <= 0) return null;
  const duration = Number(route.summary?.duration);
  return {
    distanceMeters: distance,
    durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
    polyline: typeof route.geometry === "string" && route.geometry.length > 0 ? route.geometry : null,
  };
}

/**
 * The driving route between two points, or null — no key, a bad point, a refusal (the daily quota
 * answers 403), a timeout or no route. Never throws: it is only ever asked after Google failed, and
 * a second failure must leave the claim exactly as Google's failure left it.
 */
export async function openRouteServiceDrive(origin: LatLng, destination: LatLng): Promise<OpenRoadRoute | null> {
  return drive([origin, destination]);
}

/** The service's own ceiling on one route. */
export const OPENROUTESERVICE_MAX_POINTS = 50;
/** How far from a road a recorded point may be: a visit is saved inside a building, not on the street. */
const THROUGH_SNAP_METERS = 1_000;

/**
 * The driving route through several points IN THE ORDER GIVEN, or null exactly as above. Unlike the
 * backup route it is only ever drawn: no claim is priced, refused or reviewed on it.
 */
export async function openRouteServiceDriveThrough(points: ReadonlyArray<LatLng>): Promise<OpenRoadRoute | null> {
  if (points.length < 2 || points.length > OPENROUTESERVICE_MAX_POINTS) return null;
  return drive(points, points.map(() => THROUGH_SNAP_METERS));
}

async function drive(points: ReadonlyArray<LatLng>, radiuses?: number[]): Promise<OpenRoadRoute | null> {
  const key = getOpenRouteServiceKey();
  if (!key || !points.every(finitePoint)) return null;
  try {
    const response = await fetch(OPENROUTESERVICE_DIRECTIONS_URL, {
      body: JSON.stringify({
        coordinates: points.map((point) => [point.lng, point.lat]),
        instructions: false,
        ...(radiuses ? { radiuses } : {}),
      }),
      cache: "no-store",
      headers: {
        Accept: "application/json",
        Authorization: key,
        "Content-Type": "application/json",
      },
      method: "POST",
      signal: AbortSignal.timeout(OPENROUTESERVICE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return readOpenRoadRoute(await response.json());
  } catch {
    return null;
  }
}
