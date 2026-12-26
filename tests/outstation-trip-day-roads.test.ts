import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { deskDayMaps } from "../src/lib/outstation/approvals/day-map.ts";
import { dayRoadPoints, SAME_PLACE_METERS } from "../src/lib/outstation/approvals/day-roads.ts";
import { openRouteServiceDriveThrough, OPENROUTESERVICE_MAX_POINTS } from "../src/lib/routing/openrouteservice.ts";
import { stripComments } from "./support/comment-strip.ts";

// Expense Approvals: each trip day's map draws the ROAD through the day's points, where it used to
// join them with straight lines (26 Dec 2026). It is a drawing for the approver's eye: these tests
// hold the order, the one service it asks, and that no money code can reach it.

const code = (path: string) => stripComments(readFileSync(path, "utf8"));

export async function runOutstationTripDayRoadsTests() {
  const [day] = deskDayMaps({
    dayKeys: ["2026-12-20"],
    days: [{
      date: "2026-12-20",
      visits: [
        { customer: "Second", place: null, point: { lat: 30.79, lon: 31.0 }, savedAt: "2026-12-20T09:00:00.000Z" },
        { customer: "First", place: null, point: { lat: 30.5, lon: 31.1 }, savedAt: "2026-12-20T07:00:00.000Z" },
        { customer: "Same building", place: null, point: { lat: 30.7901, lon: 31.0001 }, savedAt: "2026-12-20T09:20:00.000Z" },
        { customer: "No position", place: null, point: null, savedAt: "2026-12-20T09:30:00.000Z" },
      ],
    }],
    hasTripRoute: false,
    photos: [{ capturedAt: "2026-12-20T10:00:00.000Z", kind: "arrival", label: "Arrival photo", latitude: 30.8, longitude: 30.99 }],
    stops: [],
  });
  assert.deepEqual(
    dayRoadPoints(day),
    [{ lat: 30.5, lng: 31.1 }, { lat: 30.79, lng: 31.0 }, { lat: 30.8, lng: 30.99 }],
    "HEADLINE: the road runs through the points in the order they happened, one building once",
  );
  assert.ok(SAME_PLACE_METERS <= 100, "two clinics on one street are still two places");

  // -- the free service, asked once for the whole day --------------------------------------------
  const realFetch = globalThis.fetch;
  const realKey = process.env.OPENROUTESERVICE_API_KEY;
  const bodies: Array<{ coordinates: number[][]; radiuses?: number[] }> = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify({ routes: [{ geometry: "abc", summary: { distance: 41_300, duration: 2_400 } }] }), { status: 200 });
  }) as typeof fetch;
  try {
    process.env.OPENROUTESERVICE_API_KEY = "test-key";
    const road = await openRouteServiceDriveThrough(dayRoadPoints(day));
    assert.equal(road?.distanceMeters, 41_300);
    assert.equal(bodies.length, 1, "one call for the day, never one a leg");
    assert.deepEqual(bodies[0].coordinates, [[31.1, 30.5], [31.0, 30.79], [30.99, 30.8]], "in order, longitude first");
    assert.equal(bodies[0].radiuses?.length, 3, "a point inside a building is allowed its distance from the road");
    assert.equal(await openRouteServiceDriveThrough([{ lat: 30, lng: 31 }]), null, "one point is no road");
    assert.equal(await openRouteServiceDriveThrough(Array.from({ length: OPENROUTESERVICE_MAX_POINTS + 1 }, (_, i) => ({ lat: 30 + i / 100, lng: 31 }))), null);
    assert.equal(bodies.length, 1, "and neither is asked");
    delete process.env.OPENROUTESERVICE_API_KEY;
    assert.equal(await openRouteServiceDriveThrough(dayRoadPoints(day)), null, "no key, no road, and the map keeps its straight line");
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.OPENROUTESERVICE_API_KEY;
    else process.env.OPENROUTESERVICE_API_KEY = realKey;
  }

  // -- who may read it, and what may never ----------------------------------------------------------
  const route = code("app/api/admin/outstation/approvals/[requestId]/roads/route.ts");
  assert.ok(route.indexOf('assertOutstationAdminAccess(access, "approve")') > 0, "the visits' positions are the approver's evidence");
  assert.ok(route.indexOf('assertOutstationAdminAccess(access, "approve")') < route.indexOf("loadTripDayRoads(requestId)"), "asked before anything is read");
  for (const path of ["src/lib/outstation/service.ts", "src/lib/outstation/approvals/checks.ts", "src/lib/outstation/approvals/decide.ts", "src/lib/outstation/approvals/queue.ts", "src/lib/outstation/approvals/amounts.ts"]) {
    assert.doesNotMatch(code(path), /day-roads|openRouteServiceDriveThrough/, `${path}: no amount, check or decision reads the drawn road`);
  }
  const box = code("src/components/outstation/approvals-desk/desk-day-map.tsx");
  assert.match(box, /dayRoad=\{road\?\.encodedPolyline \?\? null\}/, "the day's road reaches its map");
  assert.match(box, /no amount uses it/, "and the page says what the figure is not");
  assert.match(box, /Roads: \$\{credit\}/, "with the credit the licence asks for");
  assert.match(code("src/components/outstation/approvals-desk/desk-days.tsx"), /readingRoads \? \(\s*<span aria-busy="true"/, "the PDF of the page waits for the roads, so it prints the same map");
  const map = code("src/components/field-workforce-compliance/field-workforce-route-map.tsx");
  assert.match(map, /drawn\.dayLine\?\.setMap\?\.\(null\);/, "the road takes the straight line's place, never both");
}
