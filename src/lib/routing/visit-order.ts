import { getOpenRouteServiceKey } from "@/lib/routing/openrouteservice";

/**
 * Server-only — the "Best order" suggestion: a day's stops put into the shortest drive by VROOM, through the
 * openrouteservice key the app already has (owner, 15 Dec 2026: "VROOM", then "Both plans" — the medical rep's own
 * day and the district manager's day).
 *
 * 🔴 A SUGGESTION, NEVER A CHECK. It runs only when someone presses the button, saves nothing, changes no record and
 *    reads nothing about where the person is: the route starts at the FIRST stop of the list in the order he already
 *    has, and is open at the end. No coordinate leaves the server — the caller hands back an ORDER of ids and two
 *    totals, never a point.
 * 🔴 ONE LIST AT A TIME. AM, PM and Pharmacies are three lists apart (the golden rule), so a caller orders each list
 *    on its own call and never mixes them.
 *
 * Service: openrouteservice by HeiGIT, the optimisation endpoint (VROOM) at `api.heigit.org/vroom/v0` — free
 * Standard plan, at most 50 jobs and 3 vehicles a request, about 500 optimisations a day, data © OpenStreetMap
 * contributors. So nothing ever runs it on its own: one press, one call per list.
 */

export const VROOM_OPTIMIZATION_URL = "https://api.heigit.org/vroom/v0";
/** The free plan's ceiling on jobs in one request. */
export const VISIT_ORDER_MAX_STOPS = 50;
const VROOM_TIMEOUT_MS = 8_000;

/** One stop to order: its id (a customer id or a plan key) and its saved point, when it has one. */
export type VisitOrderStop = { id: string; lat: number | null; lon: number | null };

/** A stop with a usable point — the only kind VROOM is ever sent. */
type PlacedStop = { id: string; lat: number; lon: number };

export type VroomRequest = {
  jobs: Array<{ id: number; location: [number, number] }>;
  vehicles: Array<{ id: number; profile: "driving-car"; start: [number, number] }>;
  options: { g: boolean };
};

/** What one list comes back as: ids only, and the two totals. */
export type VisitOrder = {
  /** The suggested order, the first stop first. */
  order: string[];
  /** Minutes of driving along `order`, rounded. */
  minutes: number;
  /** Kilometres along `order`, one decimal; null when the service gave no figure. */
  km: number | null;
  /**
   * Kept OUT of the suggestion, in the order they arrived: no saved point, past the 50 the free plan orders, or a
   * stop the service could not reach. Never dropped — the caller lists them after the suggestion.
   */
  unplaced: string[];
};

function placed(stop: VisitOrderStop): stop is PlacedStop {
  return (
    typeof stop.lat === "number" &&
    typeof stop.lon === "number" &&
    Number.isFinite(stop.lat) &&
    Number.isFinite(stop.lon) &&
    !(stop.lat === 0 && stop.lon === 0)
  );
}

/**
 * The VROOM request for these stops. `[lon, lat]` — VROOM's order, not ours. The stop named `startId` is the
 * vehicle's start (so it is fixed first) and every other stop is a job, its id its 1-based position in `stops`.
 * No `end`: the drive is open. At most `VISIT_ORDER_MAX_STOPS` jobs; the caller keeps the rest out.
 */
export function buildVroomRequest(stops: readonly PlacedStop[], startId: string): VroomRequest {
  const start = stops.find((stop) => stop.id === startId) ?? stops[0];
  const jobs: VroomRequest["jobs"] = [];
  stops.forEach((stop, index) => {
    if (stop === start || jobs.length >= VISIT_ORDER_MAX_STOPS) return;
    jobs.push({ id: index + 1, location: [stop.lon, stop.lat] });
  });
  return {
    jobs,
    options: { g: true },
    vehicles: [{ id: 1, profile: "driving-car", start: [start.lon, start.lat] }],
  };
}

export type VroomOrder = {
  /** The jobs' ids in the order the route takes them (the start is not a job, so it is not here). */
  order: string[];
  /** Jobs the route left out, in their original order. */
  unassigned: string[];
  minutes: number;
  km: number | null;
};

/**
 * Read a VROOM answer back into ids. `ids[i]` is the id of job `i + 1` (`buildVroomRequest`'s numbering). Null for
 * anything that is not one finished solution: a non-zero `code`, no summary, a job id it was never sent. A job the
 * answer neither routes nor lists as unassigned is kept as unassigned — never lost.
 */
export function readVroomOrder(payload: unknown, ids: readonly string[]): VroomOrder | null {
  if (!payload || typeof payload !== "object") return null;
  const answer = payload as { code?: unknown; summary?: { duration?: unknown; distance?: unknown }; routes?: unknown; unassigned?: unknown };
  if (answer.code !== 0) return null;
  const duration = Number(answer.summary?.duration);
  if (!Number.isFinite(duration) || duration < 0) return null;
  const idOf = (value: unknown): string | null => {
    const index = Number(value);
    return Number.isInteger(index) && index >= 1 && index <= ids.length ? ids[index - 1] : null;
  };

  const order: string[] = [];
  const seen = new Set<string>();
  const routes = Array.isArray(answer.routes) ? answer.routes : [];
  for (const route of routes.slice(0, 1)) {
    const steps = (route as { steps?: unknown }).steps;
    if (!Array.isArray(steps)) return null;
    for (const step of steps as Array<{ type?: unknown; id?: unknown }>) {
      if (step.type !== "job") continue;
      const id = idOf(step.id);
      if (id === null) return null;
      if (seen.has(id)) continue;
      seen.add(id);
      order.push(id);
    }
  }
  // Every id not on the route is kept, in the order it was sent — whether the answer lists it as unassigned or
  // forgot it altogether. (The start is never a job, so a caller that numbered it drops it from here.)
  const unassigned = ids.filter((id) => !seen.has(id));
  const distance = Number(answer.summary?.distance);
  return {
    km: Number.isFinite(distance) && distance >= 0 ? Math.round(distance / 100) / 10 : null,
    minutes: Math.round(duration / 60),
    order,
    unassigned,
  };
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * One list's suggested order, or null — no key, a refusal (the daily quota answers 403), an HTTP error, a non-zero
 * `code`, a timeout or an answer it cannot read. Never throws: the button says it could not work it out, and the
 * plan is exactly as it was.
 *
 * The first stop WITH a point is the start; stops with no point, and any past the free plan's 50, are `unplaced`.
 * One placed stop or none needs no call.
 */
export async function orderVisits(
  stops: readonly VisitOrderStop[],
  options: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<VisitOrder | null> {
  const key = getOpenRouteServiceKey();
  if (!key) return null;
  const withPoint = stops.filter(placed);
  // The start plus the 50 jobs the free plan takes; the rest are kept after the suggestion, in their order.
  const sent = withPoint.slice(0, VISIT_ORDER_MAX_STOPS + 1);
  const sentIds = new Set(sent.map((stop) => stop.id));
  const unplaced = stops.filter((stop) => !sentIds.has(stop.id)).map((stop) => stop.id);
  if (sent.length <= 1) return { km: sent.length === 0 ? null : 0, minutes: 0, order: sent.map((stop) => stop.id), unplaced };

  const [start] = sent;
  const call = options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  try {
    const response = await call(VROOM_OPTIMIZATION_URL, {
      body: JSON.stringify(buildVroomRequest(sent, start.id)),
      cache: "no-store",
      headers: { Accept: "application/json", Authorization: key, "Content-Type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(options.timeoutMs ?? VROOM_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    // Job ids are positions in `sent`; the start is position 1 and never a job, so its slot stays unused.
    const read = readVroomOrder(await response.json(), sent.map((stop) => stop.id));
    if (!read) return null;
    const jobsLeft = read.unassigned.filter((id) => id !== start.id);
    return {
      km: read.km,
      minutes: read.minutes,
      order: [start.id, ...read.order.filter((id) => id !== start.id)],
      unplaced: [...jobsLeft, ...unplaced].sort((left, right) => indexIn(stops, left) - indexIn(stops, right)),
    };
  } catch {
    return null;
  }
}

function indexIn(stops: readonly VisitOrderStop[], id: string): number {
  return stops.findIndex((stop) => stop.id === id);
}
