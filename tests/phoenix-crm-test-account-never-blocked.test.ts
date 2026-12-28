import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import { parsePlaceDraft, parseVisitDraft } from "../src/lib/phoenix-crm/entry-rules.ts";
import { parseSharedPlaceDraft } from "../src/lib/phoenix-crm/shared-place-rules.ts";
import {
  entryChecksWaived,
  TEST_ACCOUNT_STAND_IN_POINT,
  testAccountStandInPoint,
} from "../src/lib/phoenix-crm/test-persona-rules.ts";

/**
 * Phoenix CRM — a TEST account is never refused a visit or a validation (owner, 13 Dec 2026: "in test accounts
 * make in phx crm never block any validation or visit logs because of locations or any other thing make it
 * accept in any way it is a test account").
 *
 * Pinned in three layers, each of which goes wrong QUIETLY:
 *   (a) the waiver is a `TEST-` login and nothing else, so a real rep keeps every rule;
 *   (b) the three parsers refuse a rough reading by default and accept it only when the waiver is passed;
 *   (c) every server door that refuses — the visit save, the visit form's two marks, Validate, a second clinic,
 *       a building capture — asks the waiver before the refusal, and the visit form files a test visit with no
 *       reading instead of refusing it.
 */

const ROOT = new URL("../", import.meta.url);

function source(path: string): string {
  return stripComments(readFileSync(new URL(path, ROOT), "utf8")).replace(/\r\n/g, "\n");
}

/** The body of one exported or local function, from its signature to the next top-level `}`. */
function functionBody(code: string, signature: string): string {
  const start = code.indexOf(signature);
  assert.notEqual(start, -1, `${signature} is still in the file`);
  const end = code.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `${signature} closes`);
  return code.slice(start, end);
}

function visitBody(patch: Record<string, unknown>): Record<string, unknown> {
  return {
    customerId: "11111111-1111-4111-8111-111111111111",
    kind: "single",
    products: ["Satoprazole"],
    comment: "Discussed the new dose.",
    lat: 30.05,
    lon: 31.23,
    accuracyMeters: 12,
    deviceCapturedAt: "2026-12-13T09:00:00.000Z",
    ...patch,
  };
}

function placeBody(patch: Record<string, unknown>): Record<string, unknown> {
  return {
    photoPath: "test/seat/2026/12/place/11111111-1111-4111-8111-111111111111.jpg",
    lat: 30.05,
    lon: 31.23,
    accuracyMeters: 12,
    timings: [{ weekday: 6, start: "17:00", end: "21:00" }],
    ...patch,
  };
}

export function runPhoenixCrmTestAccountNeverBlockedTests(): void {
  // ── (a) The waiver is a TEST- login, and only that ──────────────────────────────────────────────
  assert.equal(entryChecksWaived({ isTestPersona: true }), true, "a TEST- login is never refused");
  assert.equal(entryChecksWaived({ isTestPersona: false }), false, "🔴 a real login keeps every rule");

  // The stand-in a test visit with no reading is filed at: the customer's own place, else central Cairo.
  assert.deepEqual(testAccountStandInPoint([{ lat: 31.2, lon: 29.9 }]), { lat: 31.2, lon: 29.9, accuracyMeters: null });
  assert.deepEqual(
    testAccountStandInPoint([{ lat: undefined, lon: undefined }, { lat: 0, lon: 0 }]),
    { ...TEST_ACCOUNT_STAND_IN_POINT, accuracyMeters: null },
    "a place with no usable coordinates is skipped, and (0, 0) is never a place",
  );
  assert.deepEqual(testAccountStandInPoint(null), { ...TEST_ACCOUNT_STAND_IN_POINT, accuracyMeters: null });

  // ── (b) A rough reading: refused for a real rep, saved for a test account ─────────────────────
  {
    const rough = visitBody({ accuracyMeters: 4_000 });
    assert.equal(parseVisitDraft(rough).ok, false, "🔴 a real rep's rough visit reading is still refused");
    const waived = parseVisitDraft(rough, { anyAccuracy: true });
    assert.equal(waived.ok, true, "a test account's rough visit reading is saved");
    if (waived.ok) assert.equal(waived.value.accuracyMeters, 4_000, "as measured — never rewritten");

    const roughPlace = placeBody({ accuracyMeters: 3_000 });
    assert.equal(parsePlaceDraft(roughPlace).ok, false, "🔴 a real rep's rough place reading is still refused");
    assert.equal(parsePlaceDraft(roughPlace, { anyAccuracy: true }).ok, true, "a test account's rough place reading is saved");

    const roughBuilding = placeBody({ accuracyMeters: 3_000, name: "Polyclinic Nasr City", kind: "polyclinic" });
    assert.equal(parseSharedPlaceDraft(roughBuilding).ok, false, "🔴 a real rep's rough building reading is still refused");
    assert.equal(parseSharedPlaceDraft(roughBuilding, { anyAccuracy: true }).ok, true, "a test account's rough building reading is saved");
  }

  // ── (c) Every door asks the waiver before its refusal ──────────────────────────────────────────
  {
    const visits = source("src/lib/phoenix-crm/server/visits.ts");
    const save = functionBody(visits, "export async function saveVisit(");
    assert.ok(save.includes("const checksWaived = entryChecksWaived(viewer);"), "the visit save asks the waiver");
    assert.ok(save.includes("parseVisitDraft(body, { anyAccuracy: checksWaived })"), "a test visit's rough reading is not refused");
    assert.ok(
      save.includes('if (enteredAs === "rep" && !checksWaived && unvalidatedCustomer && earlierVisits) {'),
      "the second-visit and full-name refusals are not asked of a test account",
    );
    assert.ok(
      save.includes('if (enteredAs === "rep" && !checksWaived && farVisitRefusalApplies(captureDay)) {'),
      "the far-from-the-validated-place refusal is not asked of a test account",
    );

    const form = functionBody(visits, "export async function loadVisitForm(");
    assert.ok(form.includes("const checksWaived = entryChecksWaived(viewer);"), "the visit form asks the waiver");
    assert.match(form, /validateFirst:\s*enteredAs === "rep" &&\s*!checksWaived &&/, "a test account's picker never marks a customer validate-first");
    assert.match(form, /needsFullName:\s*enteredAs === "rep" &&\s*!checksWaived &&/, "nor full-name-needed");

    const list = source("src/lib/phoenix-crm/server/list.ts");
    const validate = functionBody(list, "export async function validateCustomer(");
    assert.ok(validate.includes("const checksWaived = entryChecksWaived(viewer);"), "Validate asks the waiver");
    assert.ok(validate.includes("fullNameAtValidation(onListSubject, body, checksWaived)"), "the three names are not demanded");
    assert.ok(validate.includes('validatedAs === "rep" && !checksWaived) {\n    await refuseSeatingAwayFromBuilding('), "nor the seating distance");
    assert.ok(validate.includes("parsePlaceDraft(body.place, { anyAccuracy: checksWaived })"), "nor a precise reading");
    assert.ok(validate.includes("if (checksWaived) place = parsed.value;"), "nor the impossible-travel and readings-apart checks");
    assert.ok(validate.includes("isTest, checksWaived });"), "nor the timetable scanner");
    assert.ok(validate.includes("checksWaived ? null : await googleCheckForSave("), "nor the Google listing");
    assert.match(validate, /signboard = checksWaived\s*\?\s*null\s*:\s*await signboardCheckForSave\(/, "nor the signboard");

    const scanner = functionBody(list, "async function scanSeatedTimetable(");
    assert.match(scanner, /if \(input\.checksWaived\) \{[\s\S]*?return \{ check: null, hold: null, heldBecause: null,/, "a waived seating is saved unread, never held");

    const fullName = functionBody(list, "function fullNameAtValidation(");
    assert.ok(fullName.includes("if (checksWaived) return null;"), "a test account's missing names are never refused");
    assert.ok(fullName.includes("if (!full.ok && checksWaived) return null;"), "nor its unusable ones");

    const addPlace = functionBody(list, "export async function addPlace(");
    assert.ok(addPlace.includes("const checksWaived = entryChecksWaived(viewer);"), "a second clinic asks the waiver");
    assert.ok(addPlace.includes("if (seated && venue && !checksWaived) await refuseSeatingAwayFromBuilding("), "seating distance waived");
    assert.ok(addPlace.includes("parsePlaceDraft(body.place, { anyAccuracy: checksWaived })"), "precision waived");
    assert.ok(addPlace.includes("place = checksWaived ? parsed.value : await guardPlaceReadings("), "readings checks waived");
    assert.ok(addPlace.includes("checksWaived ? null : await googleCheckForSave("), "Google waived");
    assert.ok(addPlace.includes("signboard = checksWaived ? null : await signboardCheckForSave("), "signboard waived");

    const shared = functionBody(source("src/lib/phoenix-crm/server/shared-places.ts"), "export async function createSharedPlace(");
    assert.ok(shared.includes("parseSharedPlaceDraft(body.sharedPlace, { anyAccuracy: checksWaived })"), "a building's precision waived");
    assert.ok(shared.includes("if (!checksWaived) await refuseReadingsApart("), "a building's readings-apart waived");

    // The phone: a test visit with no reading is filed at the stand-in; a real rep's is still refused.
    const visitForm = source("src/components/phoenix-crm/visit-log-form.tsx");
    assert.ok(
      visitForm.includes("const fix = (await readFix()) ?? (test ? { ...testAccountStandInPoint(customer.places), at: savedAt } : null);"),
      "a test account's Log visit with no reading saves at the stand-in",
    );
    assert.ok(visitForm.includes("setProblem(NO_FIX_FOR_A_VISIT);"), "🔴 a real rep with no reading still meets the refusal");

    const validateScreen = source("src/components/phoenix-crm/list-screens.tsx");
    assert.ok(
      validateScreen.includes('const needsFullName = !test && subject.mode !== "new" && validationNeedsFullName('),
      "the Validate screen never asks a test account for the three names",
    );

    // Capture location (owner's screenshot, 13 Dec 2026): a test account's button never says "the location did not come".
    const capture = source("src/components/phoenix-crm/capture-location.tsx");
    const captureFn = functionBody(capture, "function capture() {");
    assert.match(captureFn, /!navigator\.geolocation\) \{\s*if \(standInPin\(\)\) return;/, "no geolocation: a test account gets the stand-in pin");
    assert.match(captureFn, /\(positionError\) => \{\s*if \(standInPin\(\)\) return;/, "no reading or blocked: a test account gets the stand-in pin");
    assert.ok(capture.includes("if (!testStandIn) return false;"), "🔴 a real rep (no stand-in) keeps every message");
    for (const file of ["src/components/phoenix-crm/place-editor.tsx", "src/components/phoenix-crm/shared-place-screens.tsx"]) {
      assert.match(source(file), /testStandIn=\{test \? testAccountStandInPoint\(/, `${file}: the stand-in is offered to test accounts only`);
    }

    // The live camera: a test account is never refused a photo for want of a location.
    const camera = source("src/components/phoenix-crm/live-photo-capture.tsx");
    const start = functionBody(camera, "function startLocation(): boolean {");
    assert.match(start, /!navigator\.geolocation\) \{\s*if \(test\) \{\s*setFix\(testStandInFix\(\)\);[\s\S]*?return true;/, "no geolocation: the camera still opens");
    assert.match(start, /\(positionError\) => \{\s*if \(test\) \{[\s\S]*?setFix\(\(current\) => current \?\? testStandInFix\(\)\);[\s\S]*?return;/, "blocked or no reading: no message, no closed camera");
    assert.ok(camera.includes("const usedFix = fix ?? (test ? testStandInFix() : null);"), "the shutter never waits for a test account's location");
    assert.ok(camera.includes('setError("Wait until your location is found, then take the photo.");'), "🔴 a real rep still waits");
  }
}
