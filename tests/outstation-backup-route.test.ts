import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { BACKUP_ROUTE_REASON_PREFIX, backupRouteReason } from "../src/lib/outstation/backup-route-reason.ts";
import {
  OPENROUTESERVICE_DIRECTIONS_URL,
  openRouteServiceDrive,
  readOpenRoadRoute,
} from "../src/lib/routing/openrouteservice.ts";

// The free backup road route for an outstation claim when Google Routes gives none (owner, 14 Dec 2026:
// "Free backup for Google"). Cairo → Tanta, the shape openrouteservice answers.
const CAIRO = { lat: 30.0444, lng: 31.2357 };
const TANTA = { lat: 30.7865, lng: 31.0004 };
const ANSWER = { routes: [{ geometry: "_p~iF~ps|U_ulLnnqC", summary: { distance: 93512.4, duration: 5420.1 } }] };

export async function runOutstationBackupRouteTests() {
  assert.deepEqual(readOpenRoadRoute(ANSWER), { distanceMeters: 93512.4, durationSeconds: 5420.1, polyline: "_p~iF~ps|U_ulLnnqC" });
  assert.equal(readOpenRoadRoute(null), null);
  assert.equal(readOpenRoadRoute({ routes: [] }), null, "no route is no distance, never zero");
  assert.equal(readOpenRoadRoute({ routes: [{ summary: { distance: 0 } }] }), null, "a zero-metre route is not a drive");
  assert.equal(readOpenRoadRoute({ error: { code: 2004, message: "Route length exceeds limit" } }), null);
  assert.deepEqual(readOpenRoadRoute({ routes: [{ summary: { distance: 1200 } }] }), { distanceMeters: 1200, durationSeconds: null, polyline: null });

  const realFetch = globalThis.fetch;
  const realKey = process.env.OPENROUTESERVICE_API_KEY;
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  let answer: () => Promise<Response> = async () => new Response(JSON.stringify(ANSWER), { status: 200 });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return answer();
  }) as typeof fetch;
  try {
    delete process.env.OPENROUTESERVICE_API_KEY;
    assert.equal(await openRouteServiceDrive(CAIRO, TANTA), null);
    assert.equal(calls.length, 0, "with no key nothing is called and nothing changes");

    process.env.OPENROUTESERVICE_API_KEY = "test-key";
    const route = await openRouteServiceDrive(CAIRO, TANTA);
    assert.equal(route?.distanceMeters, 93512.4);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, OPENROUTESERVICE_DIRECTIONS_URL);
    assert.match(calls[0].url, /^https:\/\/api\.heigit\.org\/openrouteservice\//, "the old api.openrouteservice.org host answers 410 since 24 Nov 2026");
    assert.equal(calls[0].init?.method, "POST");
    assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, "test-key");
    assert.deepEqual(JSON.parse(String(calls[0].init?.body)).coordinates, [[31.2357, 30.0444], [31.0004, 30.7865]], "longitude first, as GeoJSON orders it");

    assert.equal(await openRouteServiceDrive({ lat: 0, lng: 0 }, TANTA), null, "(0, 0) is a phone with no fix — never asked");
    assert.equal(await openRouteServiceDrive({ lat: Number.NaN, lng: 31 }, TANTA), null);
    assert.equal(calls.length, 1, "a bad point is refused before any call");

    answer = async () => new Response("quota", { status: 403 });
    assert.equal(await openRouteServiceDrive(CAIRO, TANTA), null, "the daily quota (403) leaves the claim as Google's failure left it");
    answer = async () => {
      throw new Error("network down");
    };
    assert.equal(await openRouteServiceDrive(CAIRO, TANTA), null, "the backup never throws");
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.OPENROUTESERVICE_API_KEY;
    else process.env.OPENROUTESERVICE_API_KEY = realKey;
  }

  const reason = backupRouteReason({ distanceKm: 93.51, minimumDistanceKm: 80 });
  assert.ok(reason.startsWith(BACKUP_ROUTE_REASON_PREFIX));
  assert.match(reason, /93\.5 km/, "the figure is in the reason");
  assert.match(reason, /minimum is 80 km/);
  assert.match(reason, /OpenStreetMap contributors/, "the licence asks for credit wherever the distance is shown");
  assert.match(reason, /HR checks the distance/, "the backup never decides the claim");
  assert.ok(!backupRouteReason({ distanceKm: 50, minimumDistanceKm: null }).includes("minimum"));

  // The capture path: the backup is asked only after Google and the stored route gave nothing, and
  // whatever its figure says the claim waits for a person — the classification above it never stands.
  const service = readFileSync("src/lib/outstation/service.ts", "utf8").replace(/\r\n/g, "\n");
  const cache = service.indexOf("const route = await getCachedRoute({");
  const backup = service.indexOf("const backup = await openRouteServiceDrive(");
  const classify = service.indexOf("const distanceEligibility = classifyOutstationExpenseEligibility({");
  const verdict = service.indexOf('if (backupDistanceKm != null) {\n    // A backup distance is evidence for a person, never a verdict');
  assert.ok(cache > 0 && backup > cache && classify > backup, "Google first, then the stored route, then the backup, then the minimum-distance rule");
  assert.ok(verdict > classify, "the backup's needs-review comes AFTER the classification, so a not-eligible verdict from it cannot stand");
  assert.match(service.slice(verdict, verdict + 400), /eligibilityStatus = "needs_review";/);
}
