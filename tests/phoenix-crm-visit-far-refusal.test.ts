import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  FAR_VISIT_REFUSAL_FROM_DAY,
  farVisitRefusalApplies,
  PLACE_MAX_ACCURACY_METERS,
  VISIT_AWAY_FROM_PLACE,
  VISIT_FAR_FROM_PLACE_DEFAULT_METERS,
  validatedPlaceAnchor,
  validatedPlaceReadings,
  visitAwayFromValidatedPlace,
  type ValidatedPlaceReading,
} from "../src/lib/phoenix-crm/entry-rules.ts";
import { distanceMeters } from "../src/lib/phoenix-crm/geo.ts";
import { parseRefusedReason, refusalSentence } from "../src/lib/phoenix-crm/refused-readings-rules.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A medical rep's visit logged more than 300 m from the customer's validated photograph is REFUSED
// (owner, 2026-10-20: "MAKE THE SYSTEM NOT ACCEPT MEDICAL REPS VISITS LOGGED AWAYS FROM THE VALIDATED
// PICTURE OF THE CUSTOMER WITH MAXIMUM 300 M APPART").
//
// Until that day the same 300 m line (`visit_far_meters`) only flagged a visit silently for the
// managers. Measured on production for 6-19 October 2026: 97 of 2,558 measurable rep visits (3.8%)
// sat past it, 38 more than a kilometre out, and not one of them was within its own reading's radius.
//
// What this pins:
//   · the rule — the nearest validated place decides, the photograph is the anchor when its reading is
//     sharp, the place's own point when it is not, and no place means nothing to be away from;
//   · 🔴 and within a place the NEARER of its two readings — the photograph's anchor and the validated pin
//     — decides (owner, 2026-10-21), because a ±200 m photograph 327 m from the pin refused a rep 7-91 m
//     from the pin 26 times in one afternoon;
//   · the door — only the REP's own save is asked, and it is asked before the recording is claimed and
//     before anything is written, with the refused attempt kept for the SFE's board;
//   · the words — the rep reads about his own work, never the line, his metres or a check.
// ─────────────────────────────────────────────────────────────────────────────

/** A clinic door in Benha, and points due north of it at known distances. */
const DOOR = { lat: 30.4657861755584, lon: 31.1863753029889 };
/** One degree of latitude is ~111,195 m on the haversine sphere this module uses. */
function north(metres: number): { lat: number; lon: number } {
  return { lat: DOOR.lat + metres / 111_195, lon: DOOR.lon };
}

/**
 * A place whose point settled on its PIN (`pointSource: "pin"`), so `lat`/`lon` ARE the pin — the shape
 * every case below was written for. The pin fields stay null here so `lat`/`lon` keep standing in for it;
 * section 1b builds the other shape, a point that settled on the photograph.
 */
function place(overrides: Partial<ValidatedPlaceReading> = {}): ValidatedPlaceReading {
  return {
    id: "p1",
    lat: DOOR.lat,
    lon: DOOR.lon,
    photoLat: DOOR.lat,
    photoLon: DOOR.lon,
    photoAccuracyMeters: 12,
    pinLat: null,
    pinLon: null,
    pinAccuracyMeters: null,
    pointSource: "pin",
    ...overrides,
  };
}

function read(file: string): string {
  // CRLF on this laptop, LF on the runner: normalise so a line-based read means the same on both.
  return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
}

/** The body of one exported function, from its signature to the closing brace at column zero. */
function functionBody(source: string, signature: RegExp): string {
  const start = source.search(signature);
  assert.ok(start >= 0, `the function ${signature} is still in the file`);
  const end = source.indexOf("\n}\n", start);
  assert.ok(end > start, `the function ${signature} still closes at column zero`);
  return source.slice(start, end);
}

export function runPhoenixCrmVisitFarRefusalTests() {
  // ── 1 · The rule ──────────────────────────────────────────────────────────────────────────────
  const verdict = (at: { lat: number; lon: number }, places: ValidatedPlaceReading[], farMeters = 300) =>
    visitAwayFromValidatedPlace({ fix: at, places, farMeters });

  // The geometry the rest of this file leans on, measured rather than assumed.
  assert.ok(Math.abs(distanceMeters(DOOR, north(290)) - 290) <= 1, "north(290) is 290 m from the door");
  assert.ok(Math.abs(distanceMeters(DOOR, north(310)) - 310) <= 1, "north(310) is 310 m from the door");

  assert.equal(verdict(DOOR, [place()]).refused, false, "a visit at the door is accepted");
  assert.equal(verdict(north(290), [place()]).refused, false, "290 m from the validated photo is inside the line");
  assert.equal(verdict(north(310), [place()]).refused, true, "🔴 310 m from the validated photo is refused — the owner's 300 m maximum");
  assert.equal(verdict(north(5_000), [place()]).refused, true, "and so is a visit across town");
  assert.equal(verdict(north(300), [place()]).refused, false, "exactly on the line is still inside it: the maximum is 300 m, not under 300 m");

  const far = verdict(north(1_200), [place()]);
  assert.ok(far.metres !== null && Math.abs(far.metres - 1_200) <= 2, `the verdict carries the metres for the SFE (${far.metres})`);
  assert.equal(far.placeId, "p1", "and the place they were measured to");
  assert.equal(far.farMeters, 300, "and the line it was refused against");

  // No validated place — a pharmacy, or a customer still waiting for one — has nothing to be away from.
  const none = verdict(north(5_000), []);
  assert.deepEqual([none.refused, none.metres, none.placeId], [false, null, null], "a customer with no validated place is never refused");

  // The NEAREST place decides: a customer with two clinics is at whichever door the rep stood at.
  const twoClinics = [place({ id: "across-town", lat: north(8_000).lat, photoLat: north(8_000).lat }), place({ id: "here" })];
  const atSecond = verdict(north(40), twoClinics);
  assert.equal(atSecond.refused, false, "a visit at the customer's second clinic is accepted");
  assert.equal(atSecond.placeId, "here", "and is measured to the clinic he stood at");

  // 🔴 THE PHOTOGRAPH IS THE ANCHOR — but only a sharp one. A place validates on its PIN since
  // 2026-10-11, so a photograph's raw reading can be an iPhone's approximate 2,000 m blur a kilometre off.
  const blurredPhoto = place({ photoLat: north(1_500).lat, photoAccuracyMeters: 2_000 });
  assert.deepEqual(validatedPlaceAnchor(blurredPhoto), { lat: DOOR.lat, lon: DOOR.lon }, "a photograph reading wider than the place's line falls back to the place's own validated point");
  assert.equal(verdict(DOOR, [blurredPhoto]).refused, false, "🔴 so an honest rep at the door is never refused against a blurred photograph");
  const sharpPhotoAway = place({ lat: north(1_000).lat, photoAccuracyMeters: PLACE_MAX_ACCURACY_METERS });
  assert.deepEqual(validatedPlaceAnchor(sharpPhotoAway), { lat: DOOR.lat, lon: DOOR.lon }, "a photograph reading within the place's line IS the anchor, over the point");
  assert.equal(verdict(DOOR, [sharpPhotoAway]).refused, false, "a visit at the photograph is accepted, though the pin sits a kilometre off");
  assert.equal(verdict(north(1_000), [sharpPhotoAway]).refused, false, "🔴 and one at the validated pin is accepted too — the NEARER reading decides (owner, 2026-10-21)");
  assert.equal(verdict(north(2_000), [sharpPhotoAway]).refused, true, "while one a kilometre past the pin and two from the photograph is still refused");
  const unknownAccuracy = place({ lat: north(1_000).lat, photoAccuracyMeters: null });
  assert.deepEqual(validatedPlaceAnchor(unknownAccuracy), { lat: DOOR.lat, lon: DOOR.lon }, "a photograph whose phone reported no accuracy still anchors, as every door in this module takes an unknown accuracy");
  const noPhotoFix = place({ photoLat: null, photoLon: null, photoAccuracyMeters: null, lat: north(20).lat });
  assert.deepEqual(validatedPlaceAnchor(noPhotoFix), { lat: north(20).lat, lon: DOOR.lon }, "a place whose photograph carries no reading — a seat in a polyclinic — anchors on its point");
  assert.equal(validatedPlaceAnchor(place({ lat: Number.NaN, lon: Number.NaN, photoLat: null, photoLon: null })), null, "and a place with no usable reading at all anchors nothing");
  assert.equal(verdict(north(5_000), [place({ lat: Number.NaN, lon: Number.NaN, photoLat: null, photoLon: null })]).refused, false, "which refuses nobody");

  // 🔴 THE NEARER OF THE TWO READINGS DECIDES (owner, 2026-10-21). Sehet Behteem Hospital: the photograph
  // read ±200 m — inside the 250 m "sharp" line — and sat 327 m from the pin the rep captured at the door
  // (±7.9 m). A rep standing 7-91 m from that pin was measured 324-401 m from the photograph and refused
  // 26 times in an afternoon, three days after two visits there had read 52-54 m from the pin.
  const hospital = place({ lat: north(327).lat, photoAccuracyMeters: 200 }); // the photograph is at DOOR; the pin is 327 m north of it
  assert.deepEqual(validatedPlaceAnchor(hospital), { lat: DOOR.lat, lon: DOOR.lon }, "the ±200 m photograph is still the anchor by the sharpness line");
  assert.equal(verdict(north(327), [hospital]).refused, false, "🔴 a rep AT the validated pin is accepted, though the photograph is 327 m away");
  const hospitalMetres = verdict(north(327 + 91), [hospital]);
  assert.equal(hospitalMetres.refused, false, "🔴 and so is one 91 m past the pin — the furthest he stood that afternoon — though he is 418 m from the photograph");
  assert.ok(hospitalMetres.metres !== null && Math.abs(hospitalMetres.metres - 91) <= 1, `the verdict carries the metres to the NEARER reading (${hospitalMetres.metres})`);
  assert.equal(verdict(DOOR, [hospital]).refused, false, "the photograph still counts as a reading: a rep at the photograph is accepted too");
  assert.equal(verdict(north(163), [hospital]).refused, false, "between the two, within the line of both, is accepted");
  const pastBoth = verdict(north(327 + 310), [hospital]);
  assert.equal(pastBoth.refused, true, "🔴 310 m past the pin and 637 m from the photograph is still refused — the line is not widened");
  assert.ok(pastBoth.metres !== null && Math.abs(pastBoth.metres - 310) <= 1, `and the refusal carries the NEARER reading's metres, not the photograph's (${pastBoth.metres})`);
  assert.equal(verdict(north(327 + 299), [hospital]).refused, false, "299 m past the pin is still inside its line");

  // The readings a visit is measured against, place by place.
  assert.equal(validatedPlaceReadings(hospital).length, 2, "a sharp photograph that disagrees with the pin is one reading and the pin another");
  assert.equal(validatedPlaceReadings(place()).length, 1, "a photograph taken at the very point is ONE reading, never counted twice");
  assert.deepEqual(validatedPlaceReadings(blurredPhoto), [{ lat: DOOR.lat, lon: DOOR.lon }], "🔴 a photograph reading wider than the place's line is not a reading at all: the pin alone stands");
  assert.deepEqual(validatedPlaceReadings(noPhotoFix), [{ lat: north(20).lat, lon: DOOR.lon }], "a place whose photograph carries no reading has its point and nothing else");
  assert.deepEqual(validatedPlaceReadings(place({ lat: Number.NaN, lon: Number.NaN, photoLat: null, photoLon: null })), [], "and a place with no usable reading has none");
  const photoOnly = validatedPlaceReadings(place({ lat: Number.NaN, lon: Number.NaN }));
  assert.deepEqual(photoOnly, [{ lat: DOOR.lat, lon: DOOR.lon }], "a place whose point is unusable still has its sharp photograph");
  const twoDoors = [place({ id: "across-town", lat: north(8_000).lat, photoLat: north(8_000).lat }), hospital];
  assert.equal(verdict(north(327), twoDoors).placeId, "p1", "the nearest PLACE still decides, and the verdict names it");
  assert.equal(verdict(north(327), twoDoors).refused, false, "with two places, the nearer reading of the nearer place is what counts");

  // ── 1b · The PIN, not the point the validation settled on (2026-10-22) ──────────────────────────
  // The owner's 2026-10-21 pick names "the photograph's anchor or the place's own validated PIN". The
  // first cut measured `lat`/`lon`, which hold the PHOTOGRAPH whenever its accuracy figure was the sharper
  // one — so on those places the pin was never measured at all. Ahmed Sabry Mesfer's place, as stored:
  // the photograph (±13.4 m) is the point, the pin (±18.4 m) sits 441 m away, and every later visit
  // stood 7 m from the pin.
  const settledOnPhoto = place({
    pointSource: "photo",
    photoAccuracyMeters: 13.4,
    pinLat: north(441).lat,
    pinLon: DOOR.lon,
    pinAccuracyMeters: 18.4,
  }); // lat/lon = the photograph = DOOR
  assert.equal(validatedPlaceReadings(settledOnPhoto).length, 2, "a point settled on the photograph still has its pin as the second reading");
  assert.equal(
    verdict(north(441 + 7), [settledOnPhoto]).refused,
    false,
    "🔴 a rep 7 m from the PIN is accepted though the place's point settled on the photograph 448 m away — the owner named the pin",
  );
  assert.equal(verdict(DOOR, [settledOnPhoto]).refused, false, "the photograph still counts");
  assert.equal(verdict(north(441 + 310), [settledOnPhoto]).refused, true, "and 310 m past the pin is still refused — the line is not widened");
  // Linda Iskandar's place: 2,768 m between the two, every later visit 56 m from the pin.
  const linda = place({ pointSource: "photo", photoAccuracyMeters: 25.3, pinLat: north(2_768).lat, pinLon: DOOR.lon, pinAccuracyMeters: 100 });
  assert.equal(verdict(north(2_768 + 56), [linda]).refused, false, "a rep 56 m from a pin 2.8 km from the photograph is accepted");
  // A pin wider than the place's line is no reading, exactly as a blurred photograph is none.
  const roughPin = place({ pointSource: "photo", pinLat: north(800).lat, pinLon: DOOR.lon, pinAccuracyMeters: 2_000 });
  assert.deepEqual(validatedPlaceReadings(roughPin), [{ lat: DOOR.lat, lon: DOOR.lon }], "a rough pin falls out and the settled point stands alone");
  assert.equal(verdict(north(800), [roughPin]).refused, true, "so a visit at a rough pin is refused");
  // 🔴 A MOVED place: the move is where the place is now, and the pin it corrected opens no door.
  const moved = place({ pointSource: "moved", lat: north(600).lat, pinLat: north(2_000).lat, pinLon: DOOR.lon, pinAccuracyMeters: 10 });
  assert.equal(verdict(north(600), [moved]).refused, false, "a visit at the moved point is accepted");
  assert.equal(verdict(north(2_000), [moved]).refused, true, "🔴 a visit at the OLD pin of a moved place is refused");
  // A seat in a polyclinic carries no photograph reading and answers with the building's point.
  const seated = place({ pointSource: "shared_place", photoLat: null, photoLon: null, photoAccuracyMeters: null, pinLat: north(900).lat, pinLon: DOOR.lon, pinAccuracyMeters: 10 });
  assert.deepEqual(validatedPlaceReadings(seated), [{ lat: DOOR.lat, lon: DOOR.lon }], "a seated place is measured at the building's point only");

  // 🔴 The rule is ONE source line: the verdict walks the place's readings. A refactor back to the photograph
  // alone would pass every behaviour above for a place whose photograph and pin agree, and fail only here.
  const entryRulesSource = stripComments(read("src/lib/phoenix-crm/entry-rules.ts"));
  const verdictSource = functionBody(entryRulesSource, /export function visitAwayFromValidatedPlace\(/);
  assert.match(verdictSource, /for \(const reading of validatedPlaceReadings\(place\)\)/, "the verdict measures against every reading of the place, the pin included");
  assert.doesNotMatch(verdictSource, /validatedPlaceAnchor\(/, "and never against the photograph's anchor alone");

  // The line is the module's own setting, with the owner's 300 m behind anything that is not a distance.
  assert.equal(VISIT_FAR_FROM_PLACE_DEFAULT_METERS, 300, "the owner's maximum");
  assert.equal(verdict(north(310), [place()], 500).refused, false, "the line follows `visit_far_meters`, read live");
  assert.equal(verdict(north(310), [place()], Number.NaN).refused, true, "and a setting that is not a distance falls back to 300 m");
  assert.equal(verdict(north(310), [place()], 0).refused, true, "nor does a zero line refuse every visit at the door");
  assert.equal(verdict({ lat: Number.NaN, lon: Number.NaN }, [place()]).refused, false, "a fix that is not a coordinate is the reading door's refusal, never this one");

  // 🔴 It starts on 20 October 2026 and never reaches back (owner, 2026-10-20: "do not refuse historical
  // — start from today this rule").
  assert.equal(FAR_VISIT_REFUSAL_FROM_DAY, "2026-10-20", "the day the owner ruled");
  assert.equal(farVisitRefusalApplies("2026-10-19"), false, "🔴 a visit captured the day before the rule is never refused, whenever it arrives");
  assert.equal(farVisitRefusalApplies("2026-10-01"), false, "nor any earlier one");
  assert.equal(farVisitRefusalApplies("2026-10-20"), true, "the rule's own day is the first it applies to");
  assert.equal(farVisitRefusalApplies("2026-11-03"), true, "and every day after it");
  assert.equal(farVisitRefusalApplies(""), false, "a day that is not a day applies nothing");
  assert.equal(farVisitRefusalApplies("20/10/2026"), false, "nor a day in another shape");

  // ── 2 · The words the rep reads ────────────────────────────────────────────────────────────────
  // His own work — be at the customer when you log the call — and never the line, his metres, or the
  // existence of a check (Golden Rule #1, as the owner narrowed it for this one refusal).
  assert.doesNotMatch(VISIT_AWAY_FROM_PLACE, /\d/, "no number: never the line, never his distance");
  assert.doesNotMatch(VISIT_AWAY_FROM_PLACE, /\b(gps|check|checked|flag|flagged|integrity|distance|metres|meters|far|photo|picture|validated)\b/i, "and no word for the check");
  assert.match(VISIT_AWAY_FROM_PLACE, /only at the customer's place/, "it says what to do: log the visit at the customer's place");
  assert.match(VISIT_AWAY_FROM_PLACE, /tap Log visit again/, "and it is never a dead end for a rep who IS there");

  // ── 3 · The door: only the rep's own save, before anything is written ─────────────────────────
  const visits = stripComments(read("src/lib/phoenix-crm/server/visits.ts"));
  const saveVisit = functionBody(visits, /export async function saveVisit\(/);
  const ruleAt = saveVisit.indexOf("visitAwayFromValidatedPlace(");
  assert.ok(ruleAt > 0, "saveVisit asks the rule");
  const guard = saveVisit.lastIndexOf('if (enteredAs === "rep" && !checksWaived && farVisitRefusalApplies(captureDay)) {', ruleAt);
  assert.ok(guard > 0 && ruleAt - guard < 200, "🔴 only the REP's own save is asked, and only for a visit captured from 2026-10-20 on — a manager's visit and an older one still save");
  // 🔴 "Do not refuse historical — start from today this rule" (owner, 2026-10-20): the day judged is the
  // day the visit was CAPTURED, exactly as the save dates it — the offline anchor, else the photo slot.
  assert.match(
    saveVisit,
    /const captureDay = cairoBusinessDay\(new Date\(offlineCapturedAt \?\? issuedAt \?\? Date\.now\(\)\)\);/,
    "the rule asks the day the visit was captured, never the day it happened to arrive",
  );
  assert.ok(saveVisit.indexOf("const captureDay =") < guard, "and asks it before the guard reads it");
  // Since 2026-11-10 the refusal goes through `farVisitOutcome`, which files it exactly as before — or, after
  // five refusals from one spot, writes the SFE's hold and lets the visit save (far-visit-safeguards.ts).
  const recordAt = saveVisit.indexOf("await farVisitOutcome(", ruleAt);
  const throwAt = saveVisit.indexOf("if (!outcome.hold) throw validationError(VISIT_AWAY_FROM_PLACE)", ruleAt);
  assert.ok(recordAt > ruleAt && throwAt > recordAt, "the refused attempt is kept for the SFE's board, then the rep reads his refusal — unless the visit is held");
  const claimAt = saveVisit.indexOf("claimRequiredRecording(");
  const saveRpcAt = saveVisit.indexOf('"phoenix_crm_save_visit"');
  assert.ok(claimAt > throwAt, "🔴 refused BEFORE a required recording is claimed, so a refused visit never spends it");
  assert.ok(saveRpcAt > throwAt, "🔴 and before the save writes anything — no row, no notice");
  assert.match(
    saveVisit,
    /\.select\("id, lat, lon, photo_lat, photo_lon, photo_accuracy_meters, pin_lat, pin_lon, pin_accuracy_meters, point_source"\)/,
    "the place read carries the photograph's reading AND the pin, the two a visit is measured against",
  );
  assert.match(saveVisit, /pinLat: numberOrNull\(row\.pin_lat\),/, "🔴 and hands the PIN to the rule — never only the settled point");
  // 🔴 The line is the module's setting for a clinic, and at least 500 m for an account (owner, 2026-11-10: "500 m").
  assert.match(
    saveVisit,
    /farMeters: farRefusalLineFor\(visitedListType, settings\.visitFarMeters, ownFarLine\)/,
    "the line is the module's setting, widened to 500 m for an AM account, or one rep's own closer one — the refusal alone, never the flag",
  );

  // The manager's own single visits never reach this door at all: they are filed through their own path.
  const ownVisitAt = saveVisit.indexOf("fileAsOwnSingleVisit(");
  assert.ok(ownVisitAt > 0 && ownVisitAt < ruleAt, "a manager's own single visit on a vacant territory leaves before the rule");

  // ── 4 · The record the SFE reads ───────────────────────────────────────────────────────────────
  const recorderFile = stripComments(read("src/lib/phoenix-crm/server/refused-readings.ts"));
  const recorder = functionBody(recorderFile, /export async function recordFarVisitRefusal\(/);
  assert.match(recorder, /\): Promise<void> \{\n  try \{/, "it returns void and opens in a try — a failed record never costs the rep his refusal message or a 500");
  assert.match(recorder, /reason: "far_from_place"/, "filed under its own reason");
  assert.match(recorder, /subject_kind: "visit"/, "as a visit");
  assert.match(recorder, /distance_meters:/, "with the metres");
  assert.match(recorder, /place_id: input\.placeId/, "and the place they were measured to");
  assert.match(recorder, /max_accuracy_meters: Math\.round\(input\.farMeters\)/, "and the line it was refused against");
  assert.match(recorder, /catch \(error\)/, "and it swallows its own failures");

  assert.equal(parseRefusedReason("far_from_place"), "far_from_place", "the board reads the new reason as itself");
  const sentence = refusalSentence({
    subjectKind: "visit",
    reason: "far_from_place",
    accuracyMeters: 14,
    photoAccuracyMeters: null,
    maxAccuracyMeters: 300,
    blockedPermission: null,
    distanceMeters: 1_234,
  });
  assert.match(sentence, /1\.2 km away from this customer's validated photo/, `the SFE reads the metres (${sentence})`);
  assert.match(sentence, /within 300 m/, "and the line");
  assert.doesNotMatch(sentence, /too rough/, "and never the rough-reading sentence: the reading was good enough to measure");
  const near = refusalSentence({ subjectKind: "visit", reason: "far_from_place", accuracyMeters: 14, photoAccuracyMeters: null, maxAccuracyMeters: 300, blockedPermission: null, distanceMeters: 412 });
  assert.match(near, /412 m away/, "under a kilometre it reads in metres");
  const unknown = refusalSentence({ subjectKind: "visit", reason: "far_from_place", accuracyMeters: 14, photoAccuracyMeters: null, maxAccuracyMeters: 300, blockedPermission: null, distanceMeters: null });
  assert.doesNotMatch(unknown, /\b0 m\b/, "an unknown distance is never printed as 0 m");

  const board = stripComments(read("src/lib/phoenix-crm/server/refused-readings-board.ts"));
  assert.match(board, /max_accuracy_meters, distance_meters, photo_path/, "the board asks the database for the metres, for both readers");
  assert.match(board, /distanceMeters: numberOrNull\(row\.distance_meters\)/, "and reads them back");

  // ── 5 · The table allows it, and only it carries the metres ────────────────────────────────────
  // The newest migration that re-adds the reason CHECK is the one the database holds.
  const migrations = readdirSync(path.join(process.cwd(), "supabase/migrations")).filter((name) => name.endsWith(".sql")).sort();
  const reasonCheckFile = migrations
    .filter((name) => stripSqlComments(read(`supabase/migrations/${name}`)).includes("add constraint phoenix_crm_refused_readings_reason_check"))
    .pop();
  assert.ok(reasonCheckFile, "a migration still defines the reason CHECK");
  const sql = stripSqlComments(read(`supabase/migrations/${reasonCheckFile}`));
  assert.match(sql, /'far_from_place'::text/, "the newest reason CHECK allows far_from_place");
  // The metres have a CHECK of their own, held by the newest migration that re-adds THAT one.
  const metresCheckFile = migrations
    .filter((name) => stripSqlComments(read(`supabase/migrations/${name}`)).includes("add constraint phoenix_crm_refused_readings_far_from_place_check"))
    .pop();
  assert.ok(metresCheckFile, "a migration still defines the metres CHECK");
  const metresSql = stripSqlComments(read(`supabase/migrations/${metresCheckFile}`));
  const columns = stripSqlComments(read("supabase/migrations/20261020034610_phoenix_crm_refused_visit_far_from_place.sql"));
  assert.match(columns, /add column if not exists place_id uuid/, "the place column exists");
  assert.match(columns, /add column if not exists distance_meters integer/, "and the metres column");
  // Since 2026-11-10 an impossible-location refusal carries the metres too (from the rep's own last visit),
  // never a place: it is refused before any place exists (20261110170000). Since 2026-11-11 so does a
  // capture whose two readings are apart — the metres between them (20261111004733).
  assert.match(
    metresSql,
    /reason = 'far_from_place'::text\s+or \(reason = any \(array\['impossible_travel'::text, 'readings_apart'::text\]\) and place_id is null\)\s+or \(place_id is null and distance_meters is null\)/,
    "and no other reason may carry either of them — an impossible location and two readings apart only the metres",
  );
}
