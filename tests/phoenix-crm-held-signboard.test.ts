import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { buildingSignNamesCustomer } from "../src/lib/phoenix-crm/own-building-rules.ts";
import { settleHeldSignboard, type HeldSignboardPlace } from "../src/lib/phoenix-crm/server/signboard-holds.ts";
import {
  boardReadingThatNamesHim,
  buildingSignboardNow,
  HELD_SIGNBOARD_MAX_LOST_READS,
  heldSignboardCheckToKeep,
  heldSignboardLostReads,
  heldSignboardLostReadToKeep,
  heldSignboardOutcome,
  heldSignboardReaderIsDown,
  heldSignboardReadHappened,
  judgeSignboards,
  SIGNBOARD_HELD_MAX_READS,
  signboardAsksForAPhoto,
  signboardBacklogOutcome,
  signboardDoorAction,
  signboardDoorHolds,
  signboardHoldStillReading,
  signboardReadsCustomerName,
  signboardReadsRecorded,
  signboardRejudge,
  signboardUnjudged,
  type PhoenixCrmSign,
  type PhoenixCrmSignboardCheck,
  type SignboardCheckReason,
} from "../src/lib/phoenix-crm/signboard-rules.ts";
import { stripComments } from "./support/comment-strip.ts";
import { placeCheckListSource } from "./support/place-check-list-source.ts";
import { placeCheckSplitSource } from "./support/place-check-split-source.ts";
import { withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — a signboard the door could not confirm is HELD, re-read by the system, approved by the
 * system once it reads the name, and the Super Admin's only when it never does (owner, 2026-10-17).
 *
 * His words on the Place checks page, looking at the photos filed "Not readable": *"how come any
 * unreadable should be not validated, should be wait until the system check and I manual approve or
 * reject"* — "I can read them. So why you cannot?" — answered "Hold; re-read; else you decide", with
 * "The system is checking" for the rep and an Approve of his own on Not confirmed. For a reading
 * service that is down: *"try to reread, try to fix, try to fall back on other way. If you couldn't
 * read them, then hold for manual review."*
 *
 * Measured that day on 40 production photos: the cheap door reader confirmed 1 of 30 a person reads at
 * a glance; the middle tier at the door, the strong blind re-read and the guided read checked by a blind
 * close look together confirmed 16 of 30, with 0 wrong names — where the guided read on its own copied
 * the name it was handed 8 times.
 */

const ROOT = new URL("../", import.meta.url);

function read(path: string): string {
  return readFileSync(new URL(path, ROOT), "utf8").replace(/\r\n/g, "\n");
}

function check(verdict: PhoenixCrmSignboardCheck["verdict"], reason: SignboardCheckReason | null): PhoenixCrmSignboardCheck {
  return { ...signboardUnjudged("unreadable"), reason, verdict };
}

function sign(over: Partial<PhoenixCrmSign>): PhoenixCrmSign {
  return { box: null, kind: "medical", legibility: "clear", personNames: [], placeNames: [], text: null, ...over };
}

function checkTheDoorHolds(): void {
  // 🔴 Everything but a match holds at the door — an unreadable sign included, which was VALIDATED
  // until 2026-10-17 and is what filled Not confirmed.
  assert.equal(signboardDoorHolds(check("match", null)), false, "a sign that names him validates at once");
  for (const verdict of ["other_name", "no_name"] as const) {
    assert.equal(signboardDoorHolds(check(verdict, verdict === "other_name" ? "sign_other_name" : "sign_no_name")), true, `${verdict} holds`);
  }
  for (const reason of ["unreadable", "call_failed", "no_api_key", "no_bytes", "unconfirmed"] as const) {
    assert.equal(signboardDoorHolds(check("unjudged", reason)), true, `🔴 unjudged / ${reason} holds at the door now — the system re-reads it`);
  }
  // One review row, one decision; and a name with nothing to compare has no question to re-read.
  assert.equal(signboardDoorHolds(check("unjudged", "held_elsewhere")), false, "a place Google already holds is not held twice");
  assert.equal(signboardDoorHolds(check("unjudged", "name_unusable")), false, "a name that folds away is never held on a sign");
}

function checkTheReReads(): void {
  // 🔴 TWO, NOT FOUR, SINCE 2026-10-18 (owner: re-reading the same photo is "a total wasting of money").
  // One held photo cost typically 10 and at most 13 answered calls at four reads; a photo the one
  // re-read cannot confirm is fixed by a new photo, never by reading the old one again.
  assert.equal(SIGNBOARD_HELD_MAX_READS, 2, "the door's read and ONE re-read");
  assert.equal(heldSignboardOutcome(check("match", null), 1), "approve", "a confirmed reading approves");
  assert.equal(heldSignboardOutcome(check("match", null), SIGNBOARD_HELD_MAX_READS), "approve", "even on the last read");
  assert.equal(heldSignboardOutcome(check("unjudged", "unreadable"), 1), "again", "the door's read alone: one re-read left");
  assert.equal(heldSignboardOutcome(check("unjudged", "unreadable"), 2), "done", "the one re-read spent: it is his");
  assert.equal(heldSignboardOutcome(check("unjudged", "unreadable"), 4), "done", "a place counted under the old four stays done");
  assert.equal(heldSignboardOutcome(check("other_name", "sign_other_name"), 2), "done", "the system never rejects — a negative is his too");

  // The count lives on the row, so a crash cannot reset it.
  assert.equal(signboardReadsRecorded(null), 0, "no check is no read");
  assert.equal(signboardReadsRecorded({ verdict: "unjudged" }), 1, "a check from before the count had one read");
  assert.equal(signboardReadsRecorded({ attempts: 3 }), 3);

  const spent = heldSignboardCheckToKeep(check("unjudged", "unreadable"), 2, "done");
  assert.equal(spent.attempts, 2, "the count is written");
  assert.equal(spent.reason, "unreadable_final", "and the last unreadable read says every read was spent");
  assert.equal(heldSignboardCheckToKeep(check("unjudged", "unreadable"), 1, "again").reason, "unreadable", "not before it");
  assert.equal(heldSignboardCheckToKeep(check("unjudged", "call_failed"), 2, "done").reason, "call_failed", "a lost call is never called unreadable");

  // 🔴 A READER THAT NEVER ANSWERED READ NOTHING (18 Oct 2026, 01:00 Cairo: the AI account ran out of
  //    credit and 241 re-reads came back `call_failed`). Counted, every held place would spend its four
  //    reads in a few hours and page him once each for a photograph nobody looked at.
  assert.equal(heldSignboardReadHappened(check("unjudged", "call_failed")), false, "a lost call spends no read");
  assert.equal(heldSignboardReadHappened(check("unjudged", "no_api_key")), false, "nor does a missing key");
  for (const reason of ["unreadable", "no_bytes", "unconfirmed"] as const) {
    assert.equal(heldSignboardReadHappened(check("unjudged", reason)), true, `unjudged / ${reason} is a read that answered`);
  }
  assert.equal(heldSignboardReadHappened(check("other_name", "sign_other_name")), true);
  assert.equal(heldSignboardReadHappened(check("match", null)), true);
  // The run stops asking a reader that is down — but never because one photo's calls keep failing.
  assert.equal(heldSignboardReaderIsDown({ answered: 0, unread: 3 }), true, "three unread and nothing answered: the reader is down");
  assert.equal(heldSignboardReaderIsDown({ answered: 0, unread: 2 }), false, "two may be two bad photographs");
  assert.equal(heldSignboardReaderIsDown({ answered: 1, unread: 9 }), false, "a reader that answered once is up");

  // 🔴 BUT ONE PHOTO CAN NO LONGER LOSE EVERY CALL FOR EVER (code review, 19 Oct 2026): it stayed first in
  //    the queue, was paid for every hour, and he was never told. Counted only on a run that read others.
  const door = { ...check("unjudged", "unreadable"), attempts: 1 };
  assert.equal(heldSignboardLostReadToKeep(door, 0), null, "a run that read nobody is an outage: nothing is counted");
  assert.equal(heldSignboardLostReadToKeep(null, 3), null, "nor without a stored check to carry the count");
  const once = heldSignboardLostReadToKeep(door, 2);
  assert.ok(once && !once.done && once.check.lostReads === 1, "the first lost read on a run that read others is counted");
  assert.equal(once?.check.attempts, 1, "and spends none of the place's reads");
  let stored: unknown = door;
  for (let run = 1; run < HELD_SIGNBOARD_MAX_LOST_READS; run += 1) stored = heldSignboardLostReadToKeep(stored, 1)?.check;
  assert.equal(heldSignboardLostReads(stored), HELD_SIGNBOARD_MAX_LOST_READS - 1, "counted run after run");
  const last = heldSignboardLostReadToKeep(stored, 1);
  assert.ok(last?.done, `after ${HELD_SIGNBOARD_MAX_LOST_READS} lost runs in a row the place is handed to him`);
  assert.equal(last?.check.attempts, SIGNBOARD_HELD_MAX_READS, "as a place with every read spent, which leaves the queue");
  assert.equal(last?.check.reason, "unreadable_final", "and the board says every read was spent");
  const answered = heldSignboardCheckToKeep(check("unjudged", "unreadable"), 2, "done");
  assert.equal(heldSignboardLostReads(answered), 0, "a read that answers replaces the check, so the count is of runs IN A ROW");

  const still = { isTest: false, pending: true, signboardHold: true, stored: { attempts: 1 } };
  assert.equal(signboardHoldStillReading(still), true, "a held sign with its re-read still to come is still being read");
  assert.equal(signboardHoldStillReading({ ...still, stored: { attempts: 2 } }), false, "not once the re-read is spent");
  assert.equal(signboardHoldStillReading({ ...still, pending: false }), false, "nor once it is decided");
  assert.equal(signboardHoldStillReading({ ...still, signboardHold: false }), false, "nor for a Google or a timetable hold");
  assert.equal(signboardHoldStillReading({ ...still, isTest: true }), false, "nor a test entry, which the hourly pass never reads");
}

function checkTheNameMustBeRead(): void {
  // 🔴 The owner's AM rule makes a frame whose clear signs name no place a MATCH — right for a blind
  // read, and the exact hole a STEERED read would walk through: a close look that read only
  // "صيدلية" would confirm whatever name the guided read was handed.
  const am = { customerName: "مستشفى النور التخصصي", listType: "AM" as const };
  const pharmacyOnly = [sign({ text: "صيدلية" })];
  assert.equal(
    judgeSignboards({ croppedFraction: 0.18, note: null, signPresent: true, signs: pharmacyOnly, ...am }).verdict,
    "match",
    "the AM rule alone calls this a match",
  );
  assert.equal(signboardReadsCustomerName(pharmacyOnly, am), false, "🔴 but it never READ his name, so a guided answer is not confirmed by it");
  assert.equal(signboardReadsCustomerName([sign({ placeNames: ["مستشفى النور التخصصي"], text: "مستشفى النور التخصصي" })], am), true, "his name, read");

  const pm = { customerName: "احمد سمير عبدالله", listType: "PM" as const };
  assert.equal(signboardReadsCustomerName([sign({ personNames: ["د. احمد سمير"], text: "د. احمد سمير" })], pm), true);
  assert.equal(signboardReadsCustomerName([sign({ personNames: ["د. محمود حسن"], text: "د. محمود حسن" })], pm), false, "another person is not him");
}

function checkTheDoorPaths(): void {
  const list = stripComments(read("src/lib/phoenix-crm/server/list.ts"));
  assert.ok(!list.includes("signboardHoldsForReview"), "🔴 the door no longer asks the narrow question");
  // Since 2026-10-18 both doors hold through the scanner's own answer (`signboardDoorAction`), which
  // refuses a photo with no readable name up to twice first and holds on anything else but a match.
  assert.equal(list.split("signboard.holds").length - 1, 2, "both doors — a first validation and another clinic — hold on the scanner's answer");
  assert.ok(list.includes('holds: action.kind !== "save"'), "and the scanner's answer is its door action, never a second rule");
  assert.equal(list.split("await settleHeldSignboard(").length - 1, 2, "and both re-read it straight after the reply");
  // Since 23 Nov 2026 the same line also waits on the sign-wins rule (tests/phoenix-crm-sign-wins.test.ts).
  assert.equal(list.split("&& !signboardHold && !signMayWin) {").length - 1, 2, "neither tells the Super Admin at the door: the system has not finished");

  // The re-read runs AFTER the reply and AFTER the door's own verdict is recorded, so its count is 2.
  const validate = list.slice(list.indexOf('afterResponse("phoenix-crm validate: post-save records"'));
  assert.ok(validate.indexOf("recordPlaceSignboard(validated.placeId") < validate.indexOf("await settleHeldSignboard("), "validate: recorded, then re-read");
  const added = list.slice(list.indexOf('afterResponse("phoenix-crm add place: post-save records"'));
  assert.ok(added.indexOf("recordPlaceSignboard(added.placeId") < added.indexOf("await settleHeldSignboard("), "add place: recorded, then re-read");

  const venues = stripComments(read("src/lib/phoenix-crm/server/shared-places.ts"));
  assert.ok(venues.includes("signboardDoorHolds(signboard)"), "a building is held on anything but a match too");
  assert.ok(!venues.includes("signboard-holds"), "🔴 but a building is never re-read or approved by the system — his decision alone");
}

function checkTheSystemOnlyApproves(): void {
  const holds = stripComments(read("src/lib/phoenix-crm/server/signboard-holds.ts"));
  assert.ok(holds.includes('decision: "approve"'), "the system approves a confirmed hold");
  assert.ok(!holds.includes('decision: "reject"'), "🔴 and never rejects — a frame nobody can read is the Super Admin's");
  assert.ok(holds.includes("actor_hr_id: SIGNBOARD_SYSTEM_ACTOR"), "as the SYSTEM, through the same RPC his own button runs");
  assert.ok(!holds.includes("phoenix_crm_shared_places"), "never a building");
  assert.ok(holds.includes('.eq("google->>verdict", "signboard")'), "only a SIGNBOARD hold — never a Google or a timetable one");
  assert.ok(holds.includes('.eq("is_test", false)'), "real entries only on the hourly pass");
  const unreadAt = holds.indexOf('if (!heldSignboardReadHappened(read)) return "unread";');
  assert.ok(unreadAt > 0 && unreadAt < holds.indexOf("const reads = place.readsSoFar + 1"), "a lost call or a missing key spends no read");
  const breakerAt = holds.indexOf("heldSignboardReaderIsDown({ answered: result.read, unread: result.unread })");
  assert.ok(
    breakerAt > 0 && breakerAt < holds.indexOf("const settled = await settleHeldSignboard(place"),
    "the hourly run asks whether the reader is down before every place",
  );
  const unreadCountAt = holds.indexOf('if (settled === "unread")');
  assert.ok(
    unreadCountAt > 0 && unreadCountAt < holds.indexOf("result.read += 1"),
    "and an unread place is never counted as a read that answered",
  );
  const reader = stripComments(read("src/lib/phoenix-crm/server/signboard-check.ts"));
  const held = reader.slice(reader.indexOf("export async function rereadHeldPlaceSignboard("));
  assert.ok(
    held.includes('if (!cropped) return unjudged("no_bytes");'),
    "a photo that cannot be opened is a read that answered — it never gets better",
  );
  assert.ok(
    held.includes('if (!bytes) return unjudged("call_failed");') && !held.includes('if (!bytes) return unjudged("no_bytes");'),
    "🔴 but a photo the bucket did not hand back was never read: a storage blip spends nothing",
  );
  const countedAt = holds.indexOf("for (const place of unanswered)");
  assert.ok(
    countedAt > holds.indexOf("await Promise.all(") && holds.includes("keepLostHeldSignboard(place, result.read,"),
    "the hourly run counts its unanswered places after every read is in, against what the run READ",
  );
  assert.ok(/if \(outcome === "done" && !place\.isTest && context\.seat\)/.test(holds), "he is told only when every read is spent");

  // The board shows the system's decision as a word, never as a code.
  const actor = /SIGNBOARD_SYSTEM_ACTOR = "([A-Z]+)"/.exec(holds)?.[1];
  const reviews = placeCheckSplitSource("validation-reviews", read);
  const decider = /const SYSTEM_DECIDER = "([A-Z]+)"/.exec(reviews)?.[1];
  assert.ok(actor && actor === decider, "the board's word for the system is the actor the system writes");
  assert.ok(reviews.includes('? "The system"'), "and it reads 'The system'");

  // Nothing else reads a held place on its own count.
  const sweep = stripComments(read("src/lib/phoenix-crm/server/signboard-sweep.ts"));
  assert.ok(sweep.includes("loadHeldSignboardPlaceIds()"), "the night's pass reads the held set");
  assert.ok(sweep.includes("read.filter((place) => !held.has(place.placeId))"), "and leaves every held place to the held re-read");

  const cron = stripComments(read("app/api/cron/phoenix-crm-visit-rollup/route.ts"));
  assert.ok(cron.includes('afterResponse("phoenix_crm_held_signboard_recheck"'), "the hourly re-read rides the roll-up, after its reply");
  assert.ok(cron.indexOf("runPhoenixCrmVisitRollup()") < cron.indexOf("runHeldSignboardRecheck()"), "and after the roll-up itself");
}

function checkHisApprove(): void {
  const reviews = stripComments(placeCheckSplitSource("validation-reviews", read));
  const start = reviews.indexOf("export async function approveValidatedPlace(");
  assert.ok(start > 0, "the Super Admin can approve a place the system could not confirm");
  const body = reviews.slice(start, reviews.indexOf("\n}\n", start));
  assert.ok(body.indexOf("canDecideValidationReviews(viewer)") < body.indexOf("getSupabaseAdmin()"), "the Super Admin alone, before anything is read");
  // The decision stands and nothing is re-decided; only the comment written with the press still reaches the rep (owner, 2026-11-01).
  assert.match(
    body,
    /if \(existing && existing\.status !== "pending"\) \{\s*await tellDecisionComment\(viewer, "place", placeId, note\);\s*return \{ placeId, approved: false, waitingForBuilding: false \};\s*\}/,
    "a decided place is left as it is",
  );
  assert.ok(body.includes('reason: "confirmed_by_admin"'), "the review row says he confirmed it");
  assert.ok(body.includes('{ onConflict: "place_id" }'), "an upsert on the UNIQUE place_id");
  assert.ok(body.includes('decision: "approve"') && !body.includes('decision: "reject"'), "through the one approve");

  const route = read("app/api/phoenix-crm/validation-reviews/approve/route.ts");
  assert.match(route, /assertSameOriginMutation\(request\)/, "the route checks the origin");
  assert.match(route, /assertPermission\(access, "phoenix_crm", "approve"\)/, "and the module's approve right — both deciders hold it");
  assert.match(route, /approveValidatedPlace\(viewer, await request\.json\(\)\)/, "before the service decides who may press it");
  assert.ok(read("src/lib/security/access-registry.ts").includes('pattern: "/api/phoenix-crm/validation-reviews/approve"'), "and it is in the access registry");

  const list = stripComments(placeCheckListSource("validated-place-list", read));
  assert.match(list, /const decider = mode !== "team" && decides;/, "🔴 a district manager's board approves nothing, nor the SFE Manager's (owner, 2026-11-19)");
  assert.match(list, /\{decider \? <Approve row=\{row\} \/> : null\}/, "and Approve is drawn behind that one test");
  assert.ok(list.includes('"/api/phoenix-crm/validation-reviews/approve", { placeId: row.placeId, note: answer.note }'), "ticked rows approve through the same route");

  const queue = stripComments(placeCheckListSource("validation-review-queue", read));
  assert.ok(queue.includes("row.systemStillReading ?"), "Needs you says when the system is still reading a sign");
}

/**
 * 🔴 A NAME WRITTEN BY HAND ON A PIECE OF PAPER WAITS FOR HIM (owner, 27 Dec 2026, "Make slips wait too"). Three
 * customers stood validated on a slip held up at a door. Each road by which one could still pass is walked here.
 */
async function checkANoteWrittenByHand(): Promise<void> {
  const him = { customerName: "سامي عادل منصور", listType: "PM" as const };
  const slip = sign({ handwrittenNote: true, personNames: ["سامي عادل منصور"], text: "د/ سامي عادل منصور" });
  const plate = sign({ personNames: ["سامي عادل منصور"], text: "دكتور سامي عادل منصور" });
  const otherPlate = sign({ placeNames: ["BLS Medical"], text: "BLS Medical" });
  const frame = { croppedFraction: 0.18, note: null, problem: "none" as const, signPresent: true };
  const judge = (...signs: PhoenixCrmSign[]) => judgeSignboards({ ...frame, ...him, signs });

  const held = judge(otherPlate, slip);
  assert.equal(held.verdict, "unjudged", "🔴 his name on a slip is no validation");
  assert.equal(held.reason, "sign_handwritten");
  assert.equal(held.signText, slip.text, "and the slip is what the Super Admin is shown");
  assert.equal(judge(slip, plate).verdict, "match", "a real plate in the same photo still validates him");
  assert.equal(judge(plate).verdict, "match", "and an ordinary plate is untouched");
  assert.equal(judge(sign({ ...slip, personNames: ["هاني فؤاد نجيب"], text: "هاني فؤاد نجيب" })).verdict, "other_name", "a slip naming somebody else is another name, as before");
  assert.equal(judgeSignboards({ ...frame, ...him, problem: "no_plate", signs: [slip] }).reason, "unreadable", "a photo with no plate at all still asks the rep for one first");

  const hospital = { customerName: "مستشفى النور التخصصي", listType: "AM" as const };
  const hospitalSlip = sign({ handwrittenNote: true, placeNames: ["مستشفى النور التخصصي"], text: "مستشفى النور التخصصي" });
  assert.equal(judgeSignboards({ ...frame, ...hospital, signs: [hospitalSlip] }).reason, "sign_handwritten", "an AM name on a slip waits too");
  const nameless = sign({ handwrittenNote: true, text: "العيادة بالدور الثاني" });
  assert.equal(judgeSignboards({ ...frame, ...hospital, signs: [nameless] }).reason, "sign_handwritten", "🔴 a slip naming no place is no hospital's own sign");
  assert.equal(judgeSignboards({ ...frame, ...hospital, signs: [nameless, sign({ text: "الاستقبال" })] }).verdict, "match", "a hospital's department sign beside one still is");
  assert.equal(judgeSignboards({ ...frame, ...hospital, signs: [hospitalSlip], subject: "building" }).reason, "sign_handwritten", "and a building's name on a slip waits");

  // The door: saved and held on the first photo. A new photo of the same slip would read the same.
  assert.equal(signboardAsksForAPhoto(held, "PM"), false, "no retake is asked");
  assert.deepEqual(signboardDoorAction(held, 0, "PM"), { kind: "hold", tries: 1 }, "🔴 held on the first try, never saved");
  assert.equal(signboardDoorHolds(held), true, "a building's door holds it too");
  assert.equal(heldSignboardOutcome(held, 1), "done", "it is his at once");
  assert.equal(signboardBacklogOutcome(held, "PM"), "keep", "and an old place's is kept for him, never confirmed");

  // 🔴 What is stored never confirms anybody later: not him, not the next customer, not the building.
  assert.equal(signboardRejudge(held, him), null, "judging the stored reading again confirms nobody");
  const at = { lat: 30.05, lon: 31.24 };
  const reading = (signs: PhoenixCrmSign[]) => [{ ...at, check: { ...held, signs }, placeId: "p1", takenAt: "2026-12-26T10:00:00Z" }];
  const photo = { ...at, takenAt: new Date("2026-12-27T10:00:00Z") };
  assert.equal(boardReadingThatNamesHim({ ...him, photo, readings: reading([slip]) }), null, "a slip on another photo of the same door lends nothing");
  assert.equal(boardReadingThatNamesHim({ ...him, photo, readings: reading([plate]) })?.verdict, "match", "a plate there still does");
  const building = { ...held, placeNames: hospitalSlip.placeNames, signs: [hospitalSlip] };
  assert.equal(buildingSignboardNow(building, hospital.customerName).verdict, "unjudged", "nor does the building board");
  assert.equal(buildingSignNamesCustomer({ ...hospital, stored: building }), null, "nor a customer who is the building itself");

  // 🔴 The re-read never happens: a second reading that missed the pen would let the system approve him.
  const place: HeldSignboardPlace = { ...him, customerId: "c1", isTest: true, photoBrick: null, photoPath: "p.jpg", placeId: "p1", readsSoFar: 1, repHrId: "X-1", reviewId: "r1", seatId: "s1", storedCheck: held };
  const standIn = { tables: { phoenix_crm_places: [{ id: "p1", photo_captured_at: null, photo_lat: null, photo_lon: null, signboard_check: held }] } };
  const seen = await withPostgrestStandIn(standIn, async () => {
    assert.equal(await settleHeldSignboard(place, { seat: undefined }), "done", "the system hands it over without reading it");
  });
  assert.ok(!seen.some((entry) => entry.kind === "storage" || entry.kind === "outbound" || entry.kind === "rpc"), "no photo is fetched, no reader asked, nothing approved");
  const kept = standIn.tables.phoenix_crm_places[0].signboard_check;
  assert.equal(kept.reason, "sign_handwritten", "the reason stays on the place");
  assert.equal(kept.attempts, SIGNBOARD_HELD_MAX_READS, "with every read spent, so the hourly run never takes it");

  const list = stripComments(read("src/lib/phoenix-crm/server/list.ts"));
  assert.equal(list.split("storedCheck: keptSignboard?.check").length - 1, 2, "🔴 both doors hand their own reading over, or the slip is read again");
  const reader = stripComments(read("src/lib/phoenix-crm/server/signboard-check.ts"));
  assert.match(reader, /handwritten_note: \{ type: "boolean"/, "the reader is asked about every sign");
  assert.ok(reader.includes('"kind", "handwritten_note"]'), "and must answer");
  assert.ok(reader.includes("raw.handwritten_note === true ? { handwrittenNote: true }"), "and its answer is kept on the sign");
  assert.ok(reader.includes("if (signboardWaitsOnANote(judged)) return remember(judged);"), "a slip is never cropped and read again as a sign");
  assert.ok(reader.includes("if (chosen.handwrittenNote) for (const sign of close.signs) sign.handwrittenNote = true;"), "and a crop of one stays one");
  assert.ok(reader.includes("blind.signs.some((sign) => sign.handwrittenNote)) return blind;"), "🔴 nor is the reader that is told the name sent to it");
}

export async function runPhoenixCrmHeldSignboardTests(): Promise<void> {
  await checkANoteWrittenByHand();
  checkTheDoorHolds();
  checkTheReReads();
  checkTheNameMustBeRead();
  checkTheDoorPaths();
  checkTheSystemOnlyApproves();
  checkHisApprove();
  console.log("phoenix-crm held signboard: OK");
}
