import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { careKindFrom, nearestCare, NEARBY_CARE_MOST_KM } from "@/lib/medical-insurance/nearest-care";
import { OPEN_HOSPITALS, type OpenHospitalRow } from "@/lib/medical-insurance/open-hospitals-generated";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Item 226 of the free integrations (25 Dec 2026): the hospitals and clinics of the open map nearest to a covered
 * employee's home. 🔴 The home never leaves the server, and the screen says the list is not the insurer's network.
 */
export function runNearestCareTests() {
  const home = { lat: 30, lng: 31 };
  const places: OpenHospitalRow[] = [
    ["Far", "h", 30.3, 31, 0],
    ["Near", "h", 30.01, 31, 1],
    ["Clinic", "c", 30.001, 31, 0],
    ["Too far", "h", 30.5, 31, 0],
  ];
  const near = nearestCare(home, "hospital", 10, places);
  assert.deepEqual(near.map((place) => place.name), ["Near", "Far"], "nearest first, clinics apart, nothing past the limit");
  assert.deepEqual([near[0].distanceKm, near[0].emergency], [1.1, true]);
  assert.ok(near.every((place) => place.distanceKm <= NEARBY_CARE_MOST_KM));
  assert.equal(nearestCare(home, "hospital", 1, places).length, 1);
  assert.deepEqual(nearestCare(home, "clinic", 10, places).map((place) => place.name), ["Clinic"]);
  assert.deepEqual(nearestCare({ lat: 24.5, lng: 27 }, "hospital"), [], "the empty desert has nothing near, and says so");
  assert.equal(careKindFrom("anything"), "hospital");

  // 🔴 The link and the answer carry the hospital's place and never the home's.
  for (const place of near) {
    assert.ok(!place.mapUrl.includes(`${home.lat},${home.lng}`));
    assert.deepEqual(Object.keys(place).sort(), ["distanceKm", "emergency", "kind", "mapUrl", "name"]);
  }
  const server = stripComments(readFileSync("src/lib/medical-insurance/nearest-care-server.ts", "utf8"));
  const answer = server.slice(server.lastIndexOf("return {"));
  assert.ok(answer.includes("confirmed:") && !/(?:lat|lng|latitude|longitude)\s*:\s*row[^}]*status/.test(answer.replace(/nearestCare\([^)]*\)/, "")), "the answer holds no coordinate");
  const route = stripComments(readFileSync("app/api/medical-insurance/nearest-care/route.ts", "utf8"));
  for (const permission of ['"medical_insurance", "read"', '"employees", "read"']) assert.ok(route.includes(permission), `the route asks ${permission}`);
  assert.ok(route.indexOf('"employees", "read"') < route.indexOf("loadNearestCare("), "both are asked before anything is read");
  const screen = readFileSync("src/components/medical-insurance/medical-insurance-nearest-care.tsx", "utf8");
  assert.match(screen, /OpenStreetMap/, "the map's credit is on the screen: its licence asks for it");
  assert.match(screen, /Libano-Suisse/, "the screen says whose network this is not");

  // The list itself: inside Egypt, and big enough to be the list.
  assert.ok(OPEN_HOSPITALS.length > 800);
  for (const [name, , lat, lng] of OPEN_HOSPITALS) assert.ok(name.trim() && lat > 21 && lat < 32.5 && lng > 24 && lng < 37.5, `${name} is a named place in Egypt`);
}
