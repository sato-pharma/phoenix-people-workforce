import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import {
  FAKE_LOCATION_SIGNS,
  fakeAppOf,
  isLongAndroidPoint,
  judgeFakeLocation,
  LONG_POINT_ORDINARY_SAVES,
  LONG_POINT_OTHER_PEOPLE,
  ONE_METRE_HABIT,
  parseFakeLocationSigns,
  REPEATED_POINTS,
  type EarlierReading,
  type FakeLocationReading,
} from "../src/lib/phoenix-crm/fake-location-rules.ts";
import { fakeLocationNotice, mapLink, marksInWords, splitMapLinks, type FakeLocationFacts } from "../src/lib/phoenix-crm/fake-location-notice.ts";
import { marksForPoint, parseReadingMarks, rawReadingOf, type ReadingMarks } from "../src/lib/phoenix-crm/reading-marks.ts";
import { parseRefusedReason, refusalSentence } from "../src/lib/phoenix-crm/refused-readings-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { attemptInWords, FAKE_LOCATION_SIGN_TEXT, fakeAppName, fakeLocationRefusalText } from "../src/lib/phoenix-crm/server/fake-location-words.ts";
import { audienceAbove, managersToldAt, readFakeLocationAttempt } from "../src/lib/phoenix-crm/server/fake-location-attempts.ts";
import { phoenixCrmFailure } from "../src/lib/phoenix-crm/server/http.ts";
import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import type { PhoenixCrmViewer } from "../src/lib/phoenix-crm/server/access.ts";
import { loadSuspiciousHistory } from "../src/lib/phoenix-crm/server/suspicious-history.ts";
import { canReadSuspiciousVisits, loadSuspiciousVisits } from "../src/lib/phoenix-crm/server/suspicious-visits.ts";
import { REFUSAL_ID_HEADER } from "../src/lib/error-monitor/screen-capture-rules.ts";
import { startDay } from "../src/lib/phoenix-crm/server/day-start.ts";
import { fakeLocationSignsOf, photoReadingOf, readFakeLocationSigns, refuseFakeLocation } from "../src/lib/phoenix-crm/server/fake-location.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A fake location is refused, and the person is told so in Arabic with the app's name in English (owner, 26 Dec 2026).
// The first try goes to HR alone, the second to the direct manager too, the third to the National Sales Manager too,
// every one of them with all its details on the report named Suspicious.
//
// The readings below are real ones: what the fake-location apps handed Chrome on a phone that night, and
// what honest phones have on record beside each line. A sign that refused one honest phone would cost a rep a visit
// he made, so every line is held from both sides.
// ─────────────────────────────────────────────────────────────────────────────

const TODAY = "2026-12-25";
const DOOR = { lat: 30.4656269, lon: 30.9314259 };

function reading(over: Partial<FakeLocationReading> = {}): FakeLocationReading {
  return { ...DOOR, accuracyMeters: 6.4, deviceMocked: null, readerReplaced: false, marks: null, ...over };
}
function earlier(over: Partial<EarlierReading> = {}): EarlierReading {
  return { ...DOOR, accuracyMeters: 6.4, day: "2026-12-20", customerId: "c-1", refusedAsFake: false, ...over };
}
function marks(over: Partial<ReadingMarks> = {}): ReadingMarks {
  return { accuracy: null, altitude: null, altitudeAccuracy: null, heading: null, speed: null, readings: null, points: null, ...over };
}

/** As Chrome handed them over on 25 Dec 2026. */
const FAKE_TRAVELER = marks({ accuracy: 3, altitude: 3, heading: 1, speed: 0.009999999776482582, readings: 12, points: 1 });
const GEO_JOYSTICK = marks({ accuracy: 3, altitude: 12, heading: 0, speed: 0, readings: 54, points: 1 });
const MOCK_LOCATION = marks({ accuracy: 3.9000000953674316, altitude: 12, speed: 0, readings: 1, points: 1 });
const FAKE_GPS = marks({ accuracy: 1, altitude: 65, heading: 0, speed: null, readings: 43, points: 1 });
const GPS_EMULATOR = marks({ accuracy: 1, altitude: 0, heading: 0, speed: 0.0277777798473835, readings: 35, points: 1 });
const GPS_EMULATOR_POINT = { lat: 29.30810546875, lon: 28.189373016357422 };
const LEXA = marks({ accuracy: 3.9000000953674316, altitude: 42.60353469848633, speed: 0.02092679776251316, readings: 31, points: 31 });
const JOYSTICK = marks({ accuracy: 3.208695650100708, altitude: 62.75031638145447, speed: 0, readings: 33, points: 33 });
const FLY_GPS = marks({ accuracy: 1, altitude: 0, heading: 0, readings: 60, points: 1 });
const FAKE_GPS_PRO = marks({ accuracy: 5.352762222290039, altitude: 99.24969834279342, heading: 299.9407958984375, speed: 0.03223934397101402, readings: 23, points: 1 });
/** The version on Google Play that day, off the tablet's Chrome: one height kept to its last digit, a speed of 0, whole errors. */
const FAKE_GPS_PRO_STILL = marks({ accuracy: 9, altitude: 99.40979780627035, heading: 170.804443359375, speed: 0, readings: 5, points: 1 });
/** Fake GPS Go Lite, off the same Chrome: the other app that starts from 100 m, and it always faces the same way. */
const FAKE_GPS_GO = marks({ accuracy: 2.647839069366455, altitude: 99.05181121826172, heading: 72.30000305175781, speed: 0.0020397501066327095, readings: 45, points: 1 });
/** What a rep's phone sent that morning, first read as the Professional app's. */
const LOCAEDIT = marks({ accuracy: 5.99, altitude: 101.7, heading: 1, speed: 0.91, readings: 225, points: 1 });
/** Read off the tablet's Chrome on 26 Dec 2026, twelve readings: what B-145's phone had sent that morning, to the figure. */
const FAKE_GPS_HOPE = marks({ accuracy: 5, altitude: 0, readings: 46, points: 1 });
/** Read on 26 Dec 2026: VPNa's from its own code, Location Changer's off the test phone, Joystick's from its code. */
const VPNA = marks({ accuracy: 2, altitude: 55, heading: 1, readings: 20, points: 1 });
const LOCATION_CHANGER = marks({ accuracy: 1, altitude: 0, speed: 2.777777671813965, readings: 8, points: 1 });
const FAKE_GPS_JOYSTICK = marks({ accuracy: 7.31, altitude: 41.2, speed: 5, readings: 12, points: 1 });
const MOCK_LOCATIONS = marks({ accuracy: 6, altitude: 119, heading: 1, speed: 0, readings: 30, points: 10 });
/** Read on 26 Dec 2026 off an Android 13 tablet, but for MocPOGO, whose false place is paid for: its own code. */
const FAKE_GPS_TURBO = marks({ accuracy: 10, altitude: 10, heading: 1, speed: 0.009999999776482582, readings: 11, points: 1 });
const IMOCKGO = marks({ accuracy: 0.009999999776482582, altitude: 50, heading: 90, speed: 100, readings: 14, points: 1 });
const MOCPOGO = marks({ accuracy: 1, altitude: 0, heading: 0, speed: 60, readings: 14, points: 1 });
const FAKE_GPS_YMWM = marks({ accuracy: 5, altitude: 60, heading: 0, speed: 0, readings: 14, points: 1 });
const FAKE_GPS_APPANCHOR = marks({ accuracy: 5, altitude: 10, heading: 193, speed: 1, readings: 12, points: 1 });
/** Read in the tablet's Chrome that evening, off two files the owner had put there himself. */
const FAKE_GPS_SPOOFER = marks({ accuracy: 1.4412281513214111, altitude: 107, heading: 0, speed: 0, readings: 17, points: 1 });
const FAKE_GPS_GSMART = marks({ accuracy: 1, altitude: 0, heading: 0, readings: 10, points: 1 });
/** What a real phone sends while it lies on a desk: the point moves by centimetres with every reading. */
const OWN_GPS = marks({ accuracy: 5, altitude: 20, speed: 0, readings: 11, points: 11 });

function runRules(): void {
  assert.deepEqual(judgeFakeLocation(reading(), TODAY).signs, [], "an ordinary reading carries nothing");

  // One reading is enough.
  assert.deepEqual(judgeFakeLocation(reading({ deviceMocked: true }), TODAY).signs, ["mock_reported"]);
  assert.deepEqual(judgeFakeLocation(reading({ readerReplaced: true }), TODAY).signs, ["reader_replaced"]);
  assert.deepEqual(judgeFakeLocation(reading({ readerReplaced: null, deviceMocked: false }), TODAY).signs, [], "not asked is never a sign");
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 0 }), TODAY).signs, ["zero_accuracy"]);
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 0.04 }), TODAY).signs, [], "0.04 m is a claim, 0 is an empty box");
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: null }), TODAY).signs, [], "a phone that gave no figure is never refused for it");

  // The app that marks every position it makes up, on its first try and at any place.
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 3, marks: FAKE_TRAVELER }), TODAY).signs, ["app_fake_traveler"]);
  assert.equal(fakeAppOf(DOOR, { ...FAKE_TRAVELER, accuracy: 8.2 }), "fake_traveler", "whatever accuracy its user typed");
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 1, marks: FAKE_GPS }), TODAY).signs, ["app_fake_gps"], "one reading, long before there is a habit");
  assert.equal(fakeAppOf(DOOR, { ...FAKE_GPS, speed: 0 }), "fake_gps", "its December version writes a speed of 0");
  assert.deepEqual(judgeFakeLocation(reading({ ...GPS_EMULATOR_POINT, accuracyMeters: 1, marks: GPS_EMULATOR }), TODAY).signs, ["app_gps_emulator", "one_metre_long_point"]);
  assert.equal(fakeAppOf(GPS_EMULATOR_POINT, null), "gps_emulator", "the point alone says it, so an older page is caught too");
  // A number both sizes hold exactly says nothing, and one 32-bit figure beside a receiver's own is chance.
  // 🔴 A second app keeps its point that way: DS Fake GPS, off the tablet's Chrome. The error tells the two apart.
  const dsPoint = { lat: 27.552907943725586, lon: 32.68941116333008 };
  const ds = marks({ accuracy: 3, altitude: 135, speed: 0.042490582913160324, readings: 7, points: 1 });
  assert.deepEqual(judgeFakeLocation(reading({ ...dsPoint, accuracyMeters: 3, marks: ds }), TODAY).signs, ["app_ds_fake_gps"]);
  assert.equal(fakeAppName(["app_ds_fake_gps"]), "DS Fake GPS Location");
  assert.deepEqual(judgeFakeLocation(reading({ ...dsPoint, accuracyMeters: 3, marks: { ...ds, altitude: 41 } }), TODAY).signs, ["made_up_figures"], "and at any other figures it is refused with no name");
  assert.deepEqual(judgeFakeLocation(reading({ ...dsPoint, accuracyMeters: 4 }), TODAY).signs, ["made_up_figures"], "from an older page too");
  assert.equal(fakeAppOf({ lat: 30.5, lon: 31.25 }, null), null);
  assert.equal(fakeAppOf({ lat: GPS_EMULATOR_POINT.lat, lon: 28.1893731 }, null), null);
  assert.equal(fakeAppOf({ lat: 30.4656269, lon: GPS_EMULATOR_POINT.lon }, null), null);
  for (const [name, near] of Object.entries({
    "a phone at 3 m above the sea, lying still": marks({ altitude: 3, speed: 0 }),
    "a phone walking north-east at that height": marks({ altitude: 3, heading: 41.5, speed: 1.2 }),
    "heading 1 at a walk": marks({ altitude: 3, heading: 1, speed: 1.1 }),
    "the same height and speed, facing east": marks({ altitude: 3, heading: 90, speed: 0.009999999776482582 }),
    "the same heading and speed at a height its user typed, which many apps write": { ...FAKE_GPS_TURBO, altitude: 33.4 },
    "an error of 1 cm at another height": { ...IMOCKGO, altitude: 51 },
    "an error of 1 cm at another speed": { ...IMOCKGO, speed: 99.6 },
    "a phone at 1 m and sea level in a fast car": { ...MOCPOGO, speed: 60.2 },
    "a phone at 5 m and 60 m whose point moves": { ...FAKE_GPS_YMWM, points: 14 },
    "a phone at 5 m and 60 m, facing somewhere": { ...FAKE_GPS_YMWM, heading: 131 },
    "a walk at 5 m and 10 m": { ...FAKE_GPS_APPANCHOR, points: 12 },
    "a walk near 1 metre a second": { ...FAKE_GPS_APPANCHOR, speed: 1.02 },
    "a phone at 5 m and sea level whose point moves": { ...FAKE_GPS_HOPE, points: 40 },
    "a phone at 5 m and sea level that has only just been asked": { ...FAKE_GPS_HOPE, readings: 4 },
    "a phone at 5 m and sea level that says it is still": { ...FAKE_GPS_HOPE, speed: 0 },
    "a phone at 5 m and half a metre up": { ...FAKE_GPS_HOPE, altitude: 0.5 },
    "a phone at 107 m that says no direction": { ...FAKE_GPS_SPOOFER, heading: null },
    "a phone facing north and still at 107 m and a bit": { ...FAKE_GPS_SPOOFER, altitude: 107.4 },
    "a walk due north at 107 m": { ...FAKE_GPS_SPOOFER, speed: 1.1, points: 17 },
    "the phone's own GPS": OWN_GPS,
    "GeoJoystick, whose name nothing gives away": GEO_JOYSTICK,
    "Mock Location, until honest phones are counted": MOCK_LOCATION,
    "Fake GPS Location by Lexa, until honest phones are counted": LEXA,
    "GPS JoyStick, until honest phones are counted": JOYSTICK,
    "Fly GPS, whose name nothing gives away": FLY_GPS,
    "one point at that height with a finer error than that app writes": { ...FAKE_GPS_PRO_STILL, accuracy: 3.9 },
    "one point at that height with a rougher error than it writes": { ...FAKE_GPS_PRO_STILL, accuracy: 25.1 },
    "a height of exactly 100 m, as somebody types it": { ...FAKE_GPS_PRO_STILL, altitude: 100 },
    "a phone facing 72.3 degrees somewhere else": { ...FAKE_GPS_GO, altitude: 31.2 },
    "a phone at that height facing nearly the same way": { ...FAKE_GPS_GO, heading: 72.31 },
    "the same with no speed at all": { ...FAKE_GPS_PRO, speed: null },
    "the same with no heading": { ...FAKE_GPS_PRO, heading: null },
    "a phone walking at that height, whose point moves": { ...FAKE_GPS_PRO, points: 14 },
    "a phone that has only just woken up": { ...FAKE_GPS_PRO, readings: 4 },
    "one held point in Cairo, at 28 m": { ...FAKE_GPS_PRO, altitude: 28.6 },
    "one held point on higher ground": { ...FAKE_GPS_PRO, altitude: 103.1 },
    "Mock Locations, until honest phones are counted": MOCK_LOCATIONS,
    "a phone lying still at 65 m, with a real error": marks({ accuracy: 4.2, altitude: 65, heading: 0, speed: 0 }),
    "a phone at 1 m and another height": marks({ accuracy: 1, altitude: 64.8, heading: 0, speed: 0 }),
    "a phone at 1 m and 65 m, walking": marks({ accuracy: 1, altitude: 65, heading: 0, speed: 1.3 }),
    "a phone at 1 m and 65 m, facing somewhere": marks({ accuracy: 1, altitude: 65, heading: 212, speed: 0 }),
    "a phone at 2 m and 55 m that says no heading": { ...VPNA, heading: null },
    "the same height and heading with a real error": { ...VPNA, accuracy: 2.4 },
    "the same error and heading a metre higher": { ...VPNA, altitude: 56 },
    "a car near 10 km an hour": { ...LOCATION_CHANGER, speed: 2.78 },
    "a car at exactly 10 km an hour that says where it is heading": { ...LOCATION_CHANGER, heading: 143.2 },
    "a car at 5 metres a second, whose point moves": { ...FAKE_GPS_JOYSTICK, points: 12 },
    "a car at 5 metres a second that has only just been asked": { ...FAKE_GPS_JOYSTICK, readings: 4 },
    "a car near 5 metres a second": { ...FAKE_GPS_JOYSTICK, speed: 5.02 },
    "a car at 5 metres a second that says where it is heading": { ...FAKE_GPS_JOYSTICK, heading: 88 },
  })) {
    assert.equal(fakeAppOf(DOOR, near), null, `never refused on these marks alone: ${name}`);
  }
  assert.equal(fakeAppOf(DOOR, null), null);
  // 🔴 Fake GPS Location Professional, on the first try (owner, 26 Dec 2026: "refuse these signs too"). The first four are what
  // two reps' phones sent that day: for a day "no app writes a speed of 0 there" left them unnamed.
  for (const seen of [
    marks({ accuracy: 13, altitude: 99.01633518296592, heading: 63.4, speed: 0, readings: 11, points: 1 }),
    marks({ accuracy: 5, altitude: 100.9197496469739, heading: 252.3477783203125, speed: 0, readings: 6, points: 1 }),
    marks({ accuracy: 20.397289276123047, altitude: 99.47538814755265, heading: 229.4, speed: 0, readings: 5, points: 1 }),
    marks({ accuracy: 12, altitude: 99.67456897559998, heading: 8.6915283203125, speed: 0, readings: 14, points: 1 }),
    FAKE_GPS_PRO_STILL, { ...FAKE_GPS_PRO_STILL, accuracy: 4 }, { ...FAKE_GPS_PRO_STILL, accuracy: 25 }, FAKE_GPS_PRO, { ...LOCAEDIT, accuracy: 4.6 }, { ...LOCAEDIT, altitude: 99.4 }, { ...LOCAEDIT, heading: 12 }]) {
    assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: seen.accuracy, marks: seen }), TODAY).signs, ["app_fake_gps_professional"]);
  }

  // 🔴 More apps by their own figures, on the first try (owner, 26 Dec 2026: "Install them all and train yourself on all of them").
  for (const [seen, sign, name] of [
    [VPNA, "app_vpna", "AnyTo, VPNa, Dr.Fone or Fake GPS Joystick and Route"],
    [FAKE_GPS_GO, "app_fake_gps_go", "Fake GPS Go"],
    [FAKE_GPS_HOPE, "app_fake_gps_hope", "Fake GPS Location Spoofer, by Hope Factory"],
    [LOCATION_CHANGER, "app_location_changer", "Location Changer"],
    [FAKE_GPS_JOYSTICK, "app_fake_gps_joystick", "Fake GPS and Joystick"],
    [IMOCKGO, "app_imockgo", "iMockGo or Gmocker"],
    [LOCAEDIT, "app_locaedit", "LocaEdit"],
    [marks({ accuracy: 6.0425, altitude: 100.334, heading: 1.877, speed: 0.547, readings: 33, points: 1 }), "app_locaedit", "LocaEdit"],
    [MOCPOGO, "app_mocpogo", "AnyGo, FonesGo or MocPOGO"],
    [FAKE_GPS_YMWM, "app_fake_gps_ymwm", "Fake GPS - Mock Location"],
    [FAKE_GPS_TURBO, "app_fake_gps_turbo", "Fake GPS - GPS Emulator"],
    [FAKE_GPS_APPANCHOR, "app_fake_gps_appanchor", "Fake GPS Location and Joystick"],
    [FAKE_GPS_SPOOFER, "app_fake_gps_spoofer", "Fake GPS Location Spoofer"],
    [{ ...FAKE_GPS_SPOOFER, points: 17 }, "app_fake_gps_spoofer", "Fake GPS Location Spoofer"],
  ] as const) {
    const signs = judgeFakeLocation(reading({ accuracyMeters: seen.accuracy, marks: seen }), TODAY).signs;
    assert.deepEqual(signs, [sign]);
    assert.equal(fakeAppName(signs), name, "and the refusal names it");
  }
  assert.equal(fakeAppOf(DOOR, { ...LOCATION_CHANGER, accuracy: 6, altitude: 30, points: 3 }), "location_changer", "whatever error and height its user set");
  assert.equal(fakeAppOf(DOOR, marks({ accuracy: 1, altitude: 65, readings: 4, points: 1 })), "fake_gps", "as a rep's phone sent it that morning, with no heading and no speed");

  // 🔴 An app nobody has named, on the first try: one point held, at a height no phone measured there.
  const madeUp: Record<string, ReadingMarks> = {
    "GeoJoystick, with figures its user typed": GEO_JOYSTICK,
    "Fly GPS, at a height of exactly 0": FLY_GPS,
    "Fly GPS with its other error": { ...FLY_GPS, accuracy: 3.9000000953674316 },
    "Mock Location: Fake GPS Route, as the tablet read it": marks({ accuracy: 5, altitude: 0, heading: 0, speed: 0, readings: 8, points: 1 }),
    "Location Changer: Mock GPS, as the tablet read it": marks({ accuracy: 3, altitude: 15, heading: 0, speed: 0, readings: 8, points: 1 }),
    "Fake GPS Location Spoofer at a height its user typed": { ...FAKE_GPS_SPOOFER, altitude: 40 },
    "Fake GPS Location: Joystick by gsmartstudio, as the tablet's Chrome read it": FAKE_GPS_GSMART,
    "the same with an error of 5 m typed in": { ...FAKE_GPS_GSMART, accuracy: 5, readings: 9 },
    "a copy of FakeTraveler's code at a height its user typed": { ...FAKE_GPS_TURBO, accuracy: 6.5, altitude: 33.4 },
    "iAnyGo, another copy, while its joystick moves the point": marks({ accuracy: 3, altitude: 2, heading: 1, speed: 0.009999999776482582, readings: 9, points: 9 }),
    "GPS Go, which leaves every figure but the error out": marks({ accuracy: 3, readings: 5, points: 1 }),
    "the next app that starts from 100 m, with an error none of the named ones writes": marks({ accuracy: 3.3, altitude: 99.6, heading: 63.4, speed: 0, readings: 11, points: 1 }),
    "the same at 103.8 m": marks({ accuracy: 13, altitude: 103.8, heading: 63.4, speed: 0, readings: 11, points: 1 }),
  };
  for (const [name, seen] of Object.entries(madeUp)) {
    const signs = judgeFakeLocation(reading({ accuracyMeters: seen.accuracy, marks: seen }), TODAY).signs;
    assert.deepEqual(signs, ["made_up_figures"], name);
    assert.equal(fakeAppName(signs), null, "and no app is named on a guess");
  }
  for (const [name, honest] of Object.entries({
    "a phone lying still, whose point moves": OWN_GPS,
    "a phone with no satellites: the network's own answer, always one point": marks({ accuracy: 100, altitude: 81, readings: 12, points: 1 }),
    "the same at the edge of what is judged": marks({ accuracy: 50, altitude: 0, readings: 12, points: 1 }),
    "a phone that has only just been asked": marks({ accuracy: 5, altitude: 0, readings: 4, points: 1 }),
    "one held point with a height that was measured": marks({ accuracy: 5, altitude: 27.4, speed: 0, readings: 30, points: 1 }),
    "one held point, still, that remembers where it was heading": marks({ accuracy: 5, altitude: 27.4, heading: 41, speed: 0, readings: 30, points: 1 }),
    "a phone facing north and still, whose point moves": marks({ accuracy: 5, altitude: 27.4, heading: 0, speed: 0, readings: 30, points: 28 }),
    "one held point at a round height with a measured error": marks({ accuracy: 6.55, altitude: 24, speed: 0, readings: 30, points: 1 }),
    "one held point at 100 m that says no direction": marks({ accuracy: 12.4, altitude: 100.2, speed: 0, readings: 14, points: 1 }),
    "sea level in Alexandria, whose point moves": marks({ accuracy: 4, altitude: 0, readings: 20, points: 18 }),
    "a phone indoors that gave no height, with the network's error": marks({ accuracy: 20, readings: 30, points: 1 }),
    "a phone that gave no height, with a measured error": marks({ accuracy: 4.7, readings: 30, points: 1 }),
    "a phone that gave no error": marks({ accuracy: null, altitude: 0, readings: 30, points: 1 }),
    "a page that counted nothing": marks({ accuracy: 5, altitude: 0, readings: null, points: null }),
  })) {
    assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 6.4, marks: honest }), TODAY).signs, [], `never refused: ${name}`);
  }

  // 🔴 Exactly 1 m on a long coordinate, on the first reading. Each half alone is honest.
  const longPoint = { lat: 28.0940569571789, lon: 30.7535061612725 };
  assert.deepEqual(judgeFakeLocation(reading({ ...longPoint, accuracyMeters: 1 }), TODAY).signs, ["one_metre_long_point"]);
  assert.deepEqual(judgeFakeLocation(reading({ lat: longPoint.lat, accuracyMeters: 1 }), TODAY).signs, ["one_metre_long_point"], "one long coordinate of the two is enough");
  for (const honest of [1.5, 0.96, 2, 6.4]) assert.deepEqual(judgeFakeLocation(reading({ ...longPoint, accuracyMeters: honest }), TODAY).signs, [], `an iPhone's or a Huawei's own long point, at ${honest} m`);
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.46562691, lon: 30.93142591, accuracyMeters: 1 }), TODAY).signs, [], "eight decimals is not a long one");
  // 🔴 A phone's own seven decimals can arrive with a stray digit in the fifteenth place. Counted, that is a long number.
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.044398300000003, accuracyMeters: 1 }), TODAY).signs, [], "and neither is a stray last digit");

  // Exactly 1 m on an ordinary coordinate: honest once, never a habit.
  const habit = Array.from({ length: ONE_METRE_HABIT }, (_, index) => earlier({ accuracyMeters: 1, lat: 30 + index / 100, customerId: `c-${index}`, day: `2026-12-${20 - index}` }));
  const atOne = reading({ accuracyMeters: 1 });
  assert.deepEqual(judgeFakeLocation(atOne, TODAY).signs, [], "a first reading at 1 m is saved");
  assert.deepEqual(judgeFakeLocation(atOne, TODAY, habit.slice(1)).signs, [], "one short of the habit is saved");
  assert.deepEqual(judgeFakeLocation(atOne, TODAY, habit).signs, ["one_metre_habit"]);
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 1.3 }), TODAY, habit).signs, [], "only the reading that is exactly 1 m is asked");
  assert.deepEqual(judgeFakeLocation(atOne, TODAY, habit.map((entry) => ({ ...entry, day: "2026-12-01" }))).signs, [], "an old habit is forgotten");
  assert.deepEqual(judgeFakeLocation(atOne, TODAY, [habit[0]!, habit[0]!, habit[0]!, habit[0]!, habit[0]!]).signs, [], "one customer on one day is one, however often the phone sent it");
  assert.deepEqual(judgeFakeLocation(atOne, TODAY, [earlier({ accuracyMeters: 1, day: "2026-11-20", refusedAsFake: true })]).signs, ["one_metre_habit"], "a person refused for it once stays known: refused tries leave no visits to count");

  // The same point to the last digit, on another day, and more than once.
  const saved = (index: number, day: string) => earlier({ lat: 30.1 + index / 1000, day, customerId: `c-${index}` });
  const twoBack = [saved(1, "2026-12-01"), saved(1, "2026-12-08"), saved(2, "2026-12-02"), saved(2, "2026-12-09")];
  const third = reading({ lat: 30.103 });
  assert.equal(REPEATED_POINTS, 3);
  assert.deepEqual(judgeFakeLocation(third, TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, ["repeated_points"]);
  assert.deepEqual(judgeFakeLocation(third, TODAY, [saved(1, "2026-12-01"), saved(1, "2026-12-08"), saved(3, "2026-12-10")]).signs, [], "the second such point is saved");
  assert.deepEqual(judgeFakeLocation(third, TODAY, [...twoBack, saved(3, TODAY)]).signs, [], "the same day is one phone standing still");
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.1030001 }), TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, [], "one centimetre away is a phone measuring again");
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.103, accuracyMeters: 100 }), TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, [], "a rough network answer repeats honestly");
  // The database hands a long coordinate back cut to 15 digits; the phone sends 17.
  const long = 31.233500000000014;
  const cut = [saved(1, "2026-12-01"), saved(1, "2026-12-08"), saved(2, "2026-12-02"), saved(2, "2026-12-09"), earlier({ lat: Number(long.toPrecision(15)), day: "2026-12-10" })];
  assert.deepEqual(judgeFakeLocation(reading({ lat: long }), TODAY, cut).signs, ["repeated_points"], "and the two are still the same point");

  // 🔴 One point on a third different day, with another error, is enough by itself.
  const round = (...days: [day: string, accuracyMeters: number][]) => days.map(([day, accuracyMeters]) => earlier({ day, accuracyMeters }));
  const back = reading({ accuracyMeters: 4 });
  assert.deepEqual(judgeFakeLocation(back, TODAY, round(["2026-12-06", 12], ["2026-12-21", 6])).signs, ["same_point_third_day"]);
  assert.deepEqual(judgeFakeLocation(back, TODAY, round(["2026-12-21", 12], ["2026-12-21", 6])).signs, [], "twice on one day is one day");
  assert.deepEqual(judgeFakeLocation(back, TODAY, round(["2026-12-21", 12], [TODAY, 6])).signs, [], "and today is not an earlier one");
  assert.deepEqual(judgeFakeLocation(back, TODAY, round(["2026-10-20", 12], ["2026-12-21", 6])).signs, [], "nor is a day long past");
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 60 }), TODAY, round(["2026-12-06", 70], ["2026-12-21", 80])).signs, [], "a rough network answer repeats honestly");
  // 🔴 A phone answering from its memory repeats the error as well, as one honest rep's did. The saved one is rounded to 8.6.
  assert.deepEqual(judgeFakeLocation(reading({ accuracyMeters: 8.600000381469727 }), TODAY, round(["2026-12-01", 8.6], ["2026-12-07", 8.6])).signs, [], "the same error is one reading kept, never three");

  assert.deepEqual(parseFakeLocationSigns(["zero_accuracy", "made up", 4]), ["zero_accuracy"]);
  assert.match(FAKE_LOCATION_SIGN_TEXT.app_gps_emulator, /GPS Emulator/, "the refusal names the app");
  assert.match(FAKE_LOCATION_SIGN_TEXT.app_fake_gps, /Fake GPS, by ByteRev/);
  for (const sign of FAKE_LOCATION_SIGNS) assert.ok(FAKE_LOCATION_SIGN_TEXT[sign].length > 20, `${sign} is said in words`);
}

/** What an app that shakes its point sent Chrome on the tablet: figures like a phone's, and a number no phone writes. */
const SHAKEN = { lat: 28.087429849221664, lon: 30.76204912839721 };
const SHAKEN_MARKS = marks({ accuracy: 3.208695650100708, altitude: 62.75031638145447, speed: 0, readings: 33, points: 33 });
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36";

function runLongPoints(): void {
  const long = (over: Partial<FakeLocationReading> = {}, agent: string | null = ANDROID_CHROME) => isLongAndroidPoint(reading({ ...SHAKEN, accuracyMeters: 3.2090001106262207, marks: SHAKEN_MARKS, ...over }), agent);
  assert.equal(long(), true);
  assert.equal(long({ lon: DOOR.lon }), true, "one long coordinate of the two is enough");
  // 🔴 A place that was searched for has seven decimals like a phone's, and the error beside it does not: LocaEdit, as two reps'
  // phones sent it, and Krgen's Fake GPS Pro, which shakes every figure like a real phone.
  for (const made of [5.697088241577148, 5.0650506019592285, 5.808167457580566, 8.334351539611816]) assert.equal(long({ ...DOOR, accuracyMeters: made }), true, `an error of ${made}`);
  // Read off honest phones that day, the last from one with no satellites.
  for (const honest of [13.038000106811523, 4.25, 4.333000183105469, 13.66100025177002, 2.4159998893737793, 21.87700080871582, 999.9990234375, 8, 100]) {
    assert.equal(long({ ...DOOR, accuracyMeters: honest }), false, `a phone's own error of ${honest}`);
  }
  assert.equal(long({}, "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"), true, "a phone that asks for the desktop page");
  for (const [name, over] of Object.entries<Partial<FakeLocationReading>>({
    "a phone's own seven decimals": DOOR,
    "seven decimals with a stray last digit, as fourteen honest visits carry": { lat: 30.044398300000003, lon: 31.235712500000002 },
    "an approximate place, which is long and honest at 2,000 m": { accuracyMeters: 2_000 },
    "the same at the edge": { accuracyMeters: 1_000 },
    "a position that carries no error": { accuracyMeters: null },
    "a position this page never read, as one out of a photo's own file": { marks: null },
    "a phone app that read the satellites itself, and said so": { deviceMocked: false },
  })) {
    assert.equal(long(over), false, `never asked about: ${name}`);
  }
  for (const [name, agent] of Object.entries({
    "an iPhone": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1",
    "Chrome on an iPhone": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1",
    "a Huawei": "Mozilla/5.0 (Linux; Android 12; HUAWEI ABC) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5735.196 Mobile Safari/537.36",
    "a Huawei by its services": "Mozilla/5.0 (Linux; Android 10; K; HMSCore 6.15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 HuaweiBrowser/16.0 Mobile Safari/537.36",
    "Firefox on Android": "Mozilla/5.0 (Android 14; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0",
    "a computer": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
  })) {
    assert.equal(long({}, agent), false, `🔴 writes long numbers honestly: ${name}`);
  }
  assert.equal(long({}, null), false);
  // By itself the length says nothing: only a phone that writes ordinary ones is judged by it.
  const shaken = reading({ ...SHAKEN, accuracyMeters: 3.2, marks: SHAKEN_MARKS });
  assert.deepEqual(judgeFakeLocation(shaken, TODAY).signs, []);
  assert.deepEqual(judgeFakeLocation({ ...shaken, longForThisPhone: false }, TODAY).signs, []);
  assert.deepEqual(judgeFakeLocation({ ...shaken, longForThisPhone: true }, TODAY).signs, ["long_android_point"]);
  assert.equal(fakeAppName(["long_android_point"]), null, "and no app is named on a guess");
}

/** The whole door, inside a request that names its browser: which phone is asked about, and what stops the sign. */
async function runLongPointsAtTheDoor(): Promise<void> {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external.js");
  const from = <T>(agent: string, ask: () => T): T =>
    workAsyncStorage.run({ route: "/api/phoenix-crm/visits" }, () => workUnitAsyncStorage.run({ headers: new Headers({ "user-agent": agent }), phase: "action", type: "request" }, ask));
  const now = new Date("2026-12-25T11:00:00.000Z");
  const install = "075ea7f0-1111-4222-8333-444455556666";
  const press = async (facts: unknown, over: { raw?: Record<string, unknown>; point?: { lat: number; lon: number }; agent?: string; isTest?: boolean } = {}) => {
    const scene = world();
    scene.rpc = { phoenix_crm_long_point_facts: () => facts };
    let signs: string[] = [];
    const calls = await withPostgrestStandIn(scene, async () => {
      signs = await from(over.agent ?? ANDROID_CHROME, () =>
        readFakeLocationSigns(
          { raw: { accuracyMeters: 3.2, readingMarks: SHAKEN_MARKS, deviceInstallId: install, ...over.raw }, fix: { ...(over.point ?? SHAKEN), deviceMocked: null, readerReplaced: false }, senderHrId: REP.toLowerCase(), isTest: over.isTest ?? false },
          now,
        ),
      );
    });
    return { signs, asked: rpcCalls(calls, "phoenix_crm_long_point_facts").map((call) => call.body) };
  };
  const answer = (ordinary: number, others: number) => [{ ordinary_saves: ordinary, other_people: others }];

  const caught = await press(answer(84, 1));
  assert.deepEqual(caught.signs, ["long_android_point"], "🔴 a phone that writes seven decimals and now writes fifteen is refused, however its point shakes");
  assert.deepEqual((await press(answer(84, 1), { point: DOOR })).signs, ["long_android_point"], "🔴 and so is an ordinary place whose error is finer than Android writes one");
  assert.deepEqual(caught.asked, [{ p_install: install, p_hr_id: REP, p_at: now.toISOString() }]);
  assert.deepEqual((await press(answer(LONG_POINT_ORDINARY_SAVES, LONG_POINT_OTHER_PEOPLE - 1))).signs, ["long_android_point"]);
  assert.deepEqual((await press(answer(LONG_POINT_ORDINARY_SAVES - 1, 0))).signs, [], "🔴 a phone with no ordinary saves of its own may be one without Google's services");
  assert.deepEqual((await press(answer(84, LONG_POINT_OTHER_PEOPLE))).signs, [], "🔴 many phones at once is Google's doing, and nobody is refused for it");
  assert.deepEqual((await press({ status: 500, body: { message: "down" } })).signs, [], "🔴 unread is no: a slow database refuses nobody");
  assert.deepEqual((await press([])).signs, []);

  for (const [name, over] of Object.entries<Parameters<typeof press>[1] & object>({
    "an ordinary position": { point: DOOR, raw: { readingMarks: { ...SHAKEN_MARKS, accuracy: 3.2090001106262207 } } },
    "an iPhone": { agent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1" },
    "a page that does not say which browser it is": { raw: { deviceInstallId: null } },
    "a made-up install": { raw: { deviceInstallId: "1; drop" } },
    "a test account": { isTest: true },
  })) {
    const honest = await press(answer(84, 0), over);
    assert.deepEqual([honest.signs, honest.asked], [[], []], `and an honest save is not even asked about: ${name}`);
  }
  // Every screen that sends a position says which browser it came from, from the one place.
  assert.match(stripComments(readFileSync("src/components/phoenix-crm/location-reader.ts", "utf8")), /return \{ \.\.\.readerAnswer\(\), deviceInstallId: deviceInstallId\(\) \};/);
  for (const file of ["src/components/phoenix-crm/use-silent-fix.ts", "src/components/phoenix-crm/place-editor.tsx", "src/components/phoenix-crm/shared-place-screens.tsx"]) {
    assert.match(stripComments(readFileSync(file, "utf8")), /\.\.\.locationReaderPayload\(\)/, `${file} sends which browser it is`);
  }
}

function runMarks(): void {
  const position = (lat: number, at: number, coords: Record<string, unknown> = {}) => ({ coords: { latitude: lat, longitude: 31, accuracy: 3, altitude: 3, altitudeAccuracy: null, heading: NaN, speed: null, ...coords }, timestamp: at });
  const first = rawReadingOf(position(30, 1_000))!;
  assert.equal(first.heading, null, "NaN is what a browser says for no heading");
  assert.equal(rawReadingOf({}), null);
  assert.equal(rawReadingOf(null), null);
  const kept = [first, rawReadingOf(position(30, 100_000))!, rawReadingOf(position(30.1, 101_000))!, rawReadingOf(position(30, 102_000, { altitude: 7 }))!, rawReadingOf(position(30.2, 103_000))!];
  const sent = marksForPoint(kept, { lat: 30, lon: 31 });
  assert.equal(sent?.altitude, 7, "the newest reading at exactly the point being sent");
  assert.deepEqual([sent?.readings, sent?.points], [3, 2], "counted over the minute before it, itself included");
  assert.equal(marksForPoint(kept, { lat: 29, lon: 31 }), null, "a point this page never read has no marks");

  assert.deepEqual(parseReadingMarks({ ...FAKE_TRAVELER, note: "x" }), FAKE_TRAVELER, "the server reads back what the page sent, and no other key");
  for (const junk of [null, undefined, "3", [3], {}, { altitude: "3" }, { altitude: null }]) assert.equal(parseReadingMarks(junk), null, "an older page is not asked, never refused");
  assert.equal(parseReadingMarks({ altitude: 1, readings: -4, points: 2.5 })?.readings, null);
}

const REP = "MR-0412";
const SEAT: OrgSeat = { seatId: "SEAT-R", parentSeatId: "SEAT-D", tier: "REP", path: ["SEAT-D", "SEAT-R"], occupantHrId: REP, lineCode: "AI", lineName: "Anti Infective", areaName: "North 1", regionName: "North", seatLabel: null };
const DM: OrgSeat = { ...SEAT, seatId: "SEAT-D", parentSeatId: "SEAT-N", tier: "DM", path: ["SEAT-N", "SEAT-D"], occupantHrId: "DM-0007" };
const NSM: OrgSeat = { ...SEAT, seatId: "SEAT-N", parentSeatId: null, tier: "NSM", path: ["SEAT-N"], occupantHrId: "NS-0003" };
const ORG = buildOrgIndex([{ ...SEAT, path: ["SEAT-N", "SEAT-D", "SEAT-R"] }, DM, NSM]);

function world(): StandIn {
  return {
    tables: {
      phoenix_crm_refused_readings: [],
      phoenix_crm_visits: [
        { entered_by_hr_id: REP, is_test: false, imported_from_ireports360_at: null, linked_from_visit_id: null, lat: 30.1, lon: 31.1, accuracy_meters: 9.2, visit_date: TODAY, customer_id: "c-9", captured_at: "2026-12-25T10:00:00.000Z" },
      ],
      phoenix_crm_customers: [{ id: "c-1", name: "Doctor One", list_type: "PM" }],
      phoenix_crm_places: [{ customer_id: "c-1", status: "active", is_test: false, lat: DOOR.lat, lon: DOOR.lon }],
      employees: [
        { hr_id: REP, full_name: "Test Rep", nickname: null },
        { hr_id: "DM-0007", full_name: "Test Manager", nickname: null },
      ],
      phoenix_crm_team_starts: [{ team_seat_id: "SEAT-D", starts_on: "2026-10-03", stops_on: null }],
      app_auth_users: [],
    },
  };
}

async function runRefusal(): Promise<void> {
  const now = new Date("2026-12-25T11:00:00.000Z");
  const capture = (raw: Record<string, unknown>) => ({
    subjectKind: "visit" as const,
    raw,
    fix: { ...DOOR, deviceMocked: null, readerReplaced: false },
    org: ORG,
    seat: ORG.seats.get("SEAT-R")!,
    senderHrId: REP,
    isTest: false,
    customerId: "c-1",
    visit: { kind: "double", companionHrIds: ["DM-0007"], products: ["Product A"], comment: "A word" },
  });

  const honest = world();
  await withPostgrestStandIn(honest, async (seen) => {
    await refuseFakeLocation(capture({ accuracyMeters: 6.4, readingMarks: OWN_GPS }), undefined, now);
    assert.equal(honest.tables.phoenix_crm_refused_readings!.length, 0, "an honest visit files nothing");
    assert.equal(seen.filter((call) => call.kind === "write").length, 0, "and writes nothing at all");
  });

  const caught = world();
  await withPostgrestStandIn(caught, async () => {
    await assert.rejects(
      () => refuseFakeLocation(capture({ accuracyMeters: 3, readingMarks: FAKE_TRAVELER }), undefined, now),
      (error: unknown) => {
        const said = String((error as Error).message);
        assert.equal(said.split("\n")[0], "Fake location app: FakeTraveler or a copy of it", "the app's name comes first, in English");
        assert.match(said, /الزيارة دي اتمنعت ومتسجلتش/);
        assert.match(said, /لو حاولت مرة تانية/, "and he is warned what a second try does");
        // The id of the refusal goes out in a header, so the page's picture of this screen is filed with it.
        assert.equal(phoenixCrmFailure(error, "no").headers.get(REFUSAL_ID_HEADER), String(caught.tables.phoenix_crm_refused_readings![0]!.id));
        return true;
      },
    );
    const [row] = caught.tables.phoenix_crm_refused_readings!;
    assert.equal(caught.tables.phoenix_crm_refused_readings!.length, 1);
    assert.equal(row!.reason, "fake_location");
    assert.deepEqual(row!.fake_signs, ["app_fake_traveler"]);
    assert.deepEqual(row!.reading_marks, FAKE_TRAVELER, "what the phone said is kept with the refusal");
    assert.equal(row!.rep_hr_id, REP);
    assert.equal(row!.visit_date, TODAY);
    assert.equal(row!.fake_attempt, 1);
    assert.deepEqual(row!.fake_told_hr_ids, [], "the first try goes to HR alone");
    assert.equal(caught.tables.phoenix_crm_visits!.length, 1, "and no visit is written");
  });

  // 🔴 The first alert, all the way to the email service: to HR alone, nobody copied, with every row in it.
  // The general template draws no details table, so the rows need the alert's own (the first run dropped them all).
  const told = world();
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null, work_email: `${hrId.toLowerCase()}@satopharma.com`, status: "active" });
  told.tables.employees = [person(REP, "Test Rep"), person("DM-0007", "Test Manager"), person("NS-0003", "Test National"), person("SA-0001", "Test Admin"), person("SF-0001", "Test Sfe")];
  told.tables.app_auth_users = [
    { hr_id: "SA-0001", role: "Super Admin", is_active: true },
    { hr_id: "SF-0001", role: "SFE Manager", is_active: true },
    { hr_id: "TEST-SA", role: "Super Admin", is_active: true },
  ];
  // His Telegram is connected, as the real one is. An earlier test's "Telegram is off" stays in memory for 30 seconds.
  clearTelegramGovernanceCache();
  told.tables.notification_channel_settings = [{ channel: "telegram", enabled_globally: true }];
  told.tables.notification_preferences = [{ hr_id: "SA-0001", telegram_enabled: true }];
  told.tables.telegram_connections = [{ hr_id: "SA-0001", status: "connected", telegram_chat_id: "4100" }];
  told.outbound = (seen) => (seen.target.includes("telegram") ? { status: 200, body: { ok: true, result: { message_id: 1 } } } : { status: 200, body: { id: "sent" } });
  // "production", because anywhere else every email is turned to the testing address. The stand-in lets nothing out.
  const env = { APP_ENV: "production", EMAIL_NOTIFICATIONS_ENABLED: "true", NOTIFICATION_EMAIL_FROM: "Phoenix <phoenix@satopharma.com>", RESEND_API_KEY: "re_stand_in", TELEGRAM_BOT_TOKEN: "1:stand-in", NEXT_PUBLIC_APP_URL: "https://phoenix-hr.satopharma.com" };
  const press = async (minute: number, customerId = "c-1", queuedSeconds: number | null = null) => {
    const at = new Date(now.getTime() + minute * 60_000);
    let said = "";
    const calls = await withPostgrestStandIn(
      told,
      async () => {
        await assert.rejects(
          () => refuseFakeLocation({ ...capture({ accuracyMeters: 3, readingMarks: FAKE_TRAVELER }), customerId, deviceCapturedAt: at.toISOString(), queuedSeconds }, undefined, at),
          (error: unknown) => Boolean((said = String((error as Error).message))),
        );
      },
      { env },
    );
    const events = calls.filter((call) => call.kind === "write" && call.method === "POST" && call.table === "notification_events").map((call) => call.body as Record<string, unknown>);
    const mail = calls.filter((call) => call.kind === "outbound" && !call.target.includes("telegram")).map((call) => JSON.stringify(call.body)).filter((body) => body.includes("Suspicious: Test Rep"));
    return { calls, events, mail, said, to: events.map((event) => String(event.employee_hr_id)) };
  };
  const first = await press(0);
  assert.deepEqual(first.to, ["SA-0001"], "🔴 the first try goes to HR alone: not the manager, not the SFE Manager, not a test login");
  const seen = first.calls;
  const mail = seen.filter((call) => call.kind === "outbound" && !call.target.includes("telegram")).map((call) => JSON.stringify(call.body)).filter((body) => body.includes("Suspicious: Test Rep"));
  assert.ok(mail.length > 0, "and it is emailed");
  for (const body of mail) {
    assert.ok(body.includes("sa-0001@satopharma.com"), body.slice(-400));
    assert.doesNotMatch(body, /dm-0007@|mr-0412@|sf-0001@/i, "🔴 nobody else is on it, copied or hidden");
    for (const row of ["District manager", "Doctor One (PM)", "FakeTraveler", "Last normal position", "Product A", "A word", "maps?q=30.4656269,30.9314259"]) assert.ok(body.includes(row), `every detail reaches the email: ${row}`);
  }

  // 🔴 The same press sent again, because the phone lost the reply: one row, no second message, and the same words.
  const resent = await press(0);
  assert.equal(told.tables.phoenix_crm_refused_readings!.length, 1, "a press sent again is not a second try");
  assert.deepEqual(resent.to, []);
  assert.equal(resent.said, first.said);

  // 🔴 Two more visits the phone kept without signal arrive seconds later, both pressed before he read that message.
  const kept = structuredClone(told.tables.phoenix_crm_refused_readings);
  for (const [seconds, customerId] of [[5, "c-4"], [10, "c-5"]] as const) {
    const late = await press(seconds / 60, customerId, 1_200);
    assert.deepEqual(late.to, ["SA-0001"], "🔴 HR is told of each, and no manager before he has read one warning");
    assert.equal(late.said, first.said);
  }
  assert.deepEqual(told.tables.phoenix_crm_refused_readings!.map((row) => row.fake_attempt), [1, 1, 1]);
  told.tables.phoenix_crm_refused_readings = kept!;

  const second = await press(5, "c-2");
  assert.deepEqual(second.to, ["SA-0001", "DM-0007"], "🔴 the second goes to HR and the direct manager");
  assert.match(second.said, /دي تاني محاولة/);
  const third = await press(10, "c-3");
  assert.deepEqual(third.to, ["SA-0001", "DM-0007", "NS-0003"], "🔴 the third to the National Sales Manager as well");
  const told2 = second.events.map((event) => [String(event.employee_hr_id), /Said to be with/.test(JSON.stringify(event))]);
  assert.deepEqual(told2, [["SA-0001", true], ["DM-0007", false]], "🔴 and only HR's copy says who he said was with him");
  assert.match(third.said, /دي المحاولة رقم 3[^]*مدير المبيعات القومي[^]*Suspicious/);
  for (const body of [...second.mail, ...third.mail]) assert.doesNotMatch(body, /dm-0007@|ns-0003@|mr-0412@|sf-0001@/i, "🔴 and never by email to anybody but HR");
  assert.deepEqual(told.tables.phoenix_crm_refused_readings!.map((row) => [row.fake_attempt, row.fake_told_hr_ids]), [[1, []], [2, ["DM-0007"]], [3, ["DM-0007", "NS-0003"]]]);
  assert.ok(told.tables.phoenix_crm_refused_readings!.every((row) => Array.isArray(row.fake_details) && row.fake_details.length > 8), "every detail is kept with its try");

  // The report: HR reads all three with the pictures, a manager only what was sent to them, anybody else nothing.
  told.tables.user_error_screens = [{ id: "7c0b9a52-0a2e-4d9c-8f0b-0c1f4b1f3a11", created_at: now.toISOString(), refused_reading_id: told.tables.phoenix_crm_refused_readings![2]!.id }];
  const as = (hrId: string, isSuperAdmin = false) => ({ hrId, isSuperAdmin, org: ORG }) as unknown as PhoenixCrmViewer;
  await withPostgrestStandIn(told, async () => {
    // 🔴 A manager's copy begins on 26 December 2026 in Cairo; what is older is the Super Admin's alone (owner, that day).
    const tries = told.tables.phoenix_crm_refused_readings!;
    const pressed = tries.map((row) => row.refused_at);
    for (const row of tries) row.refused_at = "2026-12-25T21:59:59.000Z";
    assert.deepEqual([(await loadSuspiciousVisits(as("DM-0007"))).length, (await loadSuspiciousVisits(as("NS-0003"))).length], [0, 0], "🔴 no manager reads what came before");
    assert.equal((await loadSuspiciousVisits(as("SA-0001", true))).length, 3, "while he reads it all");
    tries.forEach((row, index) => (row.refused_at = new Date(Date.parse(String(pressed[index])) + 86_400_000).toISOString()));
    const hr = await loadSuspiciousVisits(as("SA-0001", true));
    assert.deepEqual(hr.map((row) => row.attemptNumber), [3, 2, 1], "newest first");
    assert.deepEqual([hr[0]!.person, hr[0]!.app, hr[0]!.told], ["Test Rep", "FakeTraveler or a copy of it", ["HR", "Test Manager", "Test National"]]);
    assert.ok(hr[0]!.details.some((detail) => detail.label === "Products" || detail.value.includes("Product A")), "with what he was about to save");
    assert.deepEqual(hr.map((row) => row.screens?.length), [1, 0, 0], "the picture of his screen is on the try it belongs to");
    const manager = await loadSuspiciousVisits(as("DM-0007"));
    assert.deepEqual(manager.map((row) => row.attemptNumber), [3, 2], "🔴 a manager never reads the first try, as the rep was told");
    assert.ok(manager.every((row) => row.screens === null), "🔴 and never the picture, which is in the admin account alone");
    const saysWhoWasWithHim = (rows: typeof hr) => rows.map((row) => row.details.some((detail) => ["Visit type", "Said to be with"].includes(detail.label)));
    assert.deepEqual([saysWhoWasWithHim(hr), saysWhoWasWithHim(manager)], [[true, true, true], [false, false]], "🔴 nor who he said was with him, which only HR reads");
    assert.ok(manager[0]!.details.some((detail) => detail.label === "Products"), "while every other detail is there");
    assert.deepEqual((await loadSuspiciousVisits(as("NS-0003"))).map((row) => row.attemptNumber), [3]);
    await assert.rejects(() => loadSuspiciousVisits(as(REP)), /Not found/, "a rep has no such page");
    tries.forEach((row, index) => (row.refused_at = pressed[index]));
  });
  assert.equal(canReadSuspiciousVisits(as(REP)), false);

  // 🔴 The visits saved before Phoenix refused them: his alone, three counts apart, and one person's opened by name.
  const past = world();
  const saved = (id: string, over: Record<string, unknown>) => ({ id, is_test: false, seat_id: "SEAT-R", rep_hr_id: REP, manager_hr_id: null, entered_by_hr_id: REP, customer_id: "c-1", list_type: "PM", ...DOOR, accuracy_meters: 0, captured_at: "2026-12-01T10:00:00.000Z", ...over });
  past.tables.phoenix_crm_visits = [saved("v-1", {}), saved("v-2", { captured_at: "2026-12-03T10:00:00.000Z", list_type: "AM" }), saved("v-3", { list_type: "Pharmacy" }), saved("v-4", { rep_hr_id: "DM-0007", entered_by_hr_id: "DM-0007" }), saved("v-5", {})];
  past.tables.phoenix_crm_visits_left_out = ["v-1", "v-2", "v-3", "v-4"].map((visit_id) => ({ visit_id, reason: "Fake location: the phone's error was written as exactly 0 m by an app" }));
  await withPostgrestStandIn(past, async () => {
    for (const reader of ["DM-0007", "NS-0003", REP]) await assert.rejects(() => loadSuspiciousHistory(as(reader), null), /Not found/, "🔴 no manager and no rep has it");
    const closed = await loadSuspiciousHistory(as("SA-0001", true), null);
    assert.deepEqual(closed.people.map((entry) => [entry.person, entry.am, entry.pm, entry.pharmacies]), [["Test Rep", 1, 1, 1], ["Test Manager", 0, 1, 0]], "a visit he did not rule out is not on it");
    assert.equal(closed.open, null);
    const { open } = await loadSuspiciousHistory(as("SA-0001", true), REP.toLowerCase());
    assert.deepEqual(open!.visits.map((visit) => visit.id)[0], "v-2", "newest first");
    assert.deepEqual([open!.visits.length, open!.visits[0]!.customer, open!.visits[0]!.reason], [3, "Doctor One", "The phone's error was written as exactly 0 m by an app"]);
    assert.equal((await loadSuspiciousHistory(as("SA-0001", true), "MR-9999")).open, null, "a name that is not on it opens nothing");
  });
  assert.doesNotMatch(readFileSync("app/employee-portals/suspicious/page.tsx", "utf8"), /history/i, "🔴 and a manager's page never speaks of it");

  // 🔴 EVERY TRY REACHES HR AT ONCE, however many (owner, 26 Dec 2026), the Telegram first; a manager one a customer a day.
  const fourth = await press(12, "c-3");
  const fifth = await press(13, "c-3");
  assert.deepEqual([fourth.to.filter((hrId) => hrId === "SA-0001").length, fifth.to.filter((hrId) => hrId === "SA-0001").length], [1, 1], "the same customer, a minute apart: HR is told both");
  assert.notEqual(fourth.events[0]!.event_key, fifth.events[0]!.event_key);
  const managerKeys = [...fourth.events, ...fifth.events].filter((event) => event.employee_hr_id === "DM-0007").map((event) => event.event_key);
  assert.equal(new Set(managerKeys).size, 1, "while a manager reads one for that customer that day");
  const sentOut = fourth.calls.filter((call) => call.kind === "outbound").map((call) => (call.target.includes("telegram") ? "telegram" : JSON.stringify(call.body).includes("Suspicious: Test Rep") ? "email" : "other")).filter((kind) => kind !== "other");
  assert.equal(sentOut[0], "telegram", `🔴 a slow email never holds the Telegram: ${sentOut.join(", ")}`);
  assert.ok(sentOut.includes("email"), "and the email still goes");

  // 🔴 A try that could not be filed leaves the next one with the same number: a different press is still told.
  told.tables.phoenix_crm_refused_readings = [];
  const afterLost = await press(20, "c-2");
  assert.notEqual(afterLost.events[0]!.event_key, first.events[0]!.event_key, "two presses never share one notice");

  // 🔴 "I started working" is refused too (owner, 26 Dec 2026): he reads the app's name, HR gets the Telegram at once,
  // nothing is saved, and no manager is told that he started.
  const repViewer = (over: Partial<PhoenixCrmViewer> = {}) =>
    ({ hrId: REP, isSuperAdmin: false, isTestPersona: false, canCreate: true, org: ORG, visitDay: TODAY, ownTerritories: [ORG.seats.get("SEAT-R")!], waitingTerritories: [], scopeTerritories: [ORG.seats.get("SEAT-R")!], waitingScopeTerritories: [], ...over }) as unknown as PhoenixCrmViewer;
  const pressStart = async (over: Record<string, unknown>, viewer = repViewer()) => {
    let said = "";
    clearTelegramGovernanceCache();
    const calls = await withPostgrestStandIn(
      { ...told, rpc: { ...told.rpc, phoenix_crm_start_day: () => ({ created: false, day_start: { started_at: now.toISOString(), planned_am_minute: null } }) } },
      async () => {
        await startDay(viewer, { seatId: "SEAT-R", ...DOOR, ...over }).catch((error: unknown) => (said = String((error as Error).message)));
      },
      { env },
    );
    const events = calls.filter((call) => call.kind === "write" && call.method === "POST" && call.table === "notification_events").map((call) => call.body as Record<string, unknown>);
    return { calls, events, said, saved: calls.filter((call) => call.rpc === "phoenix_crm_start_day").length };
  };
  told.tables.phoenix_crm_refused_readings = [];
  const fakeStart = { accuracyMeters: 3, readingMarks: FAKE_TRAVELER, deviceCapturedAt: "2026-12-26T06:00:00.000Z" };
  const started = await pressStart(fakeStart);
  assert.match(started.said, /^Fake location app: FakeTraveler or a copy of it\nبداية الشغل دي اتمنعت[^]*لو حاولت مرة تانية/, "🔴 he reads which app it is, and what the next try does");
  assert.equal(started.saved, 0, "🔴 and nothing is saved, so his manager is never told he started");
  assert.deepEqual(started.events.map((event) => [event.employee_hr_id, event.event_type]), [["SA-0001", "fake_location_refused"]]);
  const telegram = started.calls.filter((call) => call.kind === "outbound" && call.target.includes("telegram")).map((call) => JSON.stringify(call.body)).join("\n");
  assert.match(telegram, /I started working[^]*FakeTraveler/, "🔴 the Telegram says what was pressed, and the app");
  assert.doesNotMatch(telegram, /customer|visit/i, "and speaks of no customer and no visit");
  assert.deepEqual(told.tables.phoenix_crm_refused_readings!.map((row) => [row.subject_kind, row.customer_id, row.fake_attempt]), [["day_start", null, 1]]);
  await pressStart({ ...fakeStart, deviceCapturedAt: "2026-12-26T06:10:00.000Z" });
  assert.deepEqual(told.tables.phoenix_crm_refused_readings!.map((row) => [row.fake_attempt, row.fake_told_hr_ids]), [[1, []], [2, ["DM-0007"]]], "one count with his visits: the second try goes to the direct manager");
  await withPostgrestStandIn(told, async () => {
    const [latest] = await loadSuspiciousVisits(as("SA-0001", true));
    assert.deepEqual([latest!.subject, latest!.customer, latest!.app], ["Start of work", "“I started working”", "FakeTraveler or a copy of it"], "and Suspicious says what it was");
  });
  assert.equal((await pressStart({ accuracyMeters: 6.4 })).saved, 1, "an honest press is saved as before");
  assert.equal((await pressStart(fakeStart, repViewer({ isTestPersona: true }))).saved, 1, "and a test account is never asked");
  assert.match(stripComments(readFileSync("src/components/phoenix-crm/day-start-button.tsx", "utf8")), /\.\.\.silentFixPayload\(fix, /, "the button sends what the phone said beside the position, which is what names the app");
  assert.match(stripComments(readFileSync("app/api/phoenix-crm/day-start/route.ts", "utf8")), /startDay\(viewer, body \?\? \{\}\)/, "and the route hands the whole of it over");

  // 🔴 An address the rep typed in his comment is words. Only the map address Phoenix writes becomes a link.
  const map = mapLink({ lat: -30.4656269, lon: 30 });
  assert.deepEqual(splitMapLinks(`3 m from the place. ${map}`), [{ text: "3 m from the place. ", isMap: false }, { text: map, isMap: true }]);
  for (const typed of ["https://example.test/login", `${map}.example.test/login`, "https://www.google.com.example.test/maps?q=1,2", `x${map}`]) {
    assert.deepEqual(splitMapLinks(`see ${typed}`), [{ text: `see ${typed}`, isMap: false }], `🔴 never a link: ${typed}`);
  }
  assert.match(readFileSync(new URL("../src/components/admin/suspicious-visits-view.tsx", import.meta.url), "utf8"), /splitMapLinks\(value\)/);

  // 🔴 It fails open: a history that cannot be read refuses nobody on the signs that need it.
  const down: StandIn = { ...world(), failReads: { phoenix_crm_visits: { status: 500, body: { message: "down" } } } };
  await withPostgrestStandIn(down, async () => {
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 1 }), TODAY), [], "a slow database refuses nobody");
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 0 }), TODAY), ["zero_accuracy"], "while a sign that needs no history still stands");
  });

  const habit = world();
  habit.tables.phoenix_crm_visits = Array.from({ length: 5 }, (_, index) => ({
    entered_by_hr_id: REP, is_test: false, imported_from_ireports360_at: null, linked_from_visit_id: null, lat: 30 + index / 10, lon: 31, accuracy_meters: 1, visit_date: `2026-12-2${index}`, customer_id: `c-${index}`,
  }));
  await withPostgrestStandIn(habit, async () => {
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 1 }), TODAY), ["one_metre_habit"], "the history is read from the person's own saved visits");
    // 🔴 The phone lost the reply and sends the same visit again: its own saved row is in the history by now.
    habit.tables.phoenix_crm_visits![4]!.id = "visit-saved";
    const again = { ...capture({ accuracyMeters: 1 }), visitId: "visit-saved" };
    assert.deepEqual(await readFakeLocationSigns(again, now), [], "a press sent again is answered with its own visit, never refused");
    assert.deepEqual(await readFakeLocationSigns({ ...again, visitId: "visit-new" }, now), ["one_metre_habit"], "while a new visit is still judged");
    assert.deepEqual(await readFakeLocationSigns({ ...again, visitId: null, isTest: true }, now), [], "a test entry is never judged against the real person's history");
  });

  // 🔴 One point come back on a third day, read from the person's own visits and refused tries together.
  const returning = world();
  returning.tables.phoenix_crm_visits = [["2026-12-06", 12], ["2026-12-21", 6]].map(([day, accuracy], index) => ({
    entered_by_hr_id: REP, is_test: false, imported_from_ireports360_at: null, linked_from_visit_id: null, ...DOOR, accuracy_meters: accuracy, visit_date: day, customer_id: `c-${index}`,
  }));
  await withPostgrestStandIn(returning, async () => {
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 4 }), TODAY), ["same_point_third_day"]);
    returning.tables.phoenix_crm_refused_readings = [{ rep_hr_id: REP, reason: "fake_location", is_test: false, ...DOOR, accuracy_meters: 6, visit_date: "2026-12-21", customer_id: "c-1", fake_signs: ["same_point_third_day"] }];
    returning.tables.phoenix_crm_visits!.pop();
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 4 }), TODAY), ["same_point_third_day"], "a refused try left no visit, and its day still counts");
  });

  // A refusal for another sign, at 1 m, never starts the 1 m habit.
  const other = world();
  other.tables.phoenix_crm_refused_readings = [{ rep_hr_id: REP, reason: "fake_location", is_test: false, lat: 30.4, lon: 31, accuracy_meters: 1, visit_date: "2026-12-20", customer_id: "c-2", fake_signs: ["reader_replaced"] }];
  await withPostgrestStandIn(other, async () => {
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 1 }), TODAY), []);
    other.tables.phoenix_crm_refused_readings![0]!.fake_signs = ["one_metre_habit"];
    assert.deepEqual(await fakeLocationSignsOf(REP, reading({ accuracyMeters: 1 }), TODAY), ["one_metre_habit"]);
  });

  // 🔴 A place is fixed on the PHOTO's reading, so an honest pin never carries a fake photo through.
  await withPostgrestStandIn(world(), async () => {
    const place = { ...capture({ accuracyMeters: 6.4 }), subjectKind: "place" as const };
    assert.deepEqual(await readFakeLocationSigns({ ...place, photoReading: photoReadingOf({ photoLat: 30.4, photoLon: 30.9, photoAccuracyMeters: 0 }) }, now), ["zero_accuracy"]);
    assert.deepEqual(await readFakeLocationSigns({ ...place, photoReading: photoReadingOf({ photoLat: 30.4, photoLon: 30.9, photoAccuracyMeters: 2000 }) }, now), [], "an iPhone's rough photo reading is honest");
    assert.deepEqual(await readFakeLocationSigns({ ...place, photoReading: photoReadingOf({ photoLat: 28.0940569571789, photoLon: 30.7535061612725, photoAccuracyMeters: 1 }) }, now), ["one_metre_long_point"]);
    assert.equal(photoReadingOf({ photoLat: null, photoLon: null, photoAccuracyMeters: null }), null);
  });
}

function runWords(): void {
  const said = (over: Partial<Parameters<typeof fakeLocationRefusalText>[0]> = {}) =>
    fakeLocationRefusalText({ subjectKind: "visit", signs: ["app_fake_gps"], attempt: 1, direct: true, national: true, ...over });
  for (const attempt of [null, 1, 2, 3, 9]) {
    const [title, ...rest] = said({ attempt }).split("\n");
    assert.equal(title, "Fake location app: Fake GPS");
    assert.equal(rest.length, 3);
    // His order: the app's name in English, every sentence after it in Arabic. HR and Suspicious are the only Latin words left.
    assert.deepEqual([...new Set(rest.join(" ").match(/[A-Za-z]+/g) ?? [])].filter((word) => !["HR", "Suspicious"].includes(word)), []);
  }
  // 🔴 It promises only what happens: a rep with no manager above is never told that one will read it.
  assert.doesNotMatch(said({ direct: false, national: false, attempt: 3 }), /مدير|Suspicious/);
  assert.doesNotMatch(said({ national: false, attempt: 3 }), /القومي/);
  assert.doesNotMatch(said({ attempt: null }), /مدير|Suspicious|مرة تانية/, "🔴 and a try that could not be counted promises nothing about the next one");
  assert.match(said({ signs: ["zero_accuracy"] }), /^Fake location app\n/, "an app the signs do not name is not given one");
  assert.match(said({ signs: ["reader_replaced"] }), /^Browser add-on that changes the location\n/);
  assert.match(said({ subjectKind: "place" }), /المكان ده اتمنع ومتسجلش/);
  assert.equal(fakeAppName(["app_gps_emulator"]), "GPS Emulator");
  assert.match(said({ signs: ["app_fake_gps_professional"] }), /^Fake location app: Fake GPS Location Professional\n/, "the refusal names it as the phone's own menu does");
  assert.match(said({ signs: ["one_metre_long_point", "same_point_third_day"] }), /^Fake location app\n/, "while these two prove an app and never which");
  assert.equal(attemptInWords(2), "Second attempt");

  assert.deepEqual(audienceAbove(ORG, "SEAT-R", REP), { direct: "DM-0007", national: "NS-0003" });
  assert.deepEqual(audienceAbove(ORG, "SEAT-R", "dm-0007"), { direct: "NS-0003", national: null }, "a manager who sent it is never the one told about it");
  const audience = { direct: "DM-0007", national: "NS-0003" };
  assert.deepEqual([null, 1, 2, 3, 12].map((attempt) => managersToldAt(attempt, audience).length), [0, 0, 1, 2, 2]);
}

async function runCount(): Promise<void> {
  const press = { lat: DOOR.lat, lon: DOOR.lon, deviceCapturedAt: "2026-12-26T10:00:00.000Z" };
  const row = (over: Record<string, unknown>) => ({ id: "r-1", rep_hr_id: REP, reason: "fake_location", is_test: false, lat: DOOR.lat, lon: DOOR.lon, device_captured_at: "2026-12-01T10:00:00.000Z", fake_attempt: 1, ...over });
  const standIn = world();
  await withPostgrestStandIn(standIn, async () => {
    assert.equal((await readFakeLocationAttempt(REP, press)).number, 1);
    standIn.tables.phoenix_crm_refused_readings = [row({ fake_attempt: null })];
    assert.equal((await readFakeLocationAttempt(REP, press)).number, 1, "a refusal from before he was warned is never counted against him");
    standIn.tables.phoenix_crm_refused_readings = [row({ rep_hr_id: "MR-0999", fake_attempt: 4 }), row({ reason: "accuracy", fake_attempt: null })];
    assert.equal((await readFakeLocationAttempt(REP, press)).number, 1, "nor is anybody else's, nor any other refusal");
    standIn.tables.phoenix_crm_refused_readings = [row({ fake_attempt: 2, id: "r-2" })];
    assert.deepEqual(await readFakeLocationAttempt(REP, press), { number: 3, repeat: false, refusalId: null }, "it never starts again, however long ago");
    assert.deepEqual(await readFakeLocationAttempt(REP, { ...press, deviceCapturedAt: "2026-12-01T10:00:00.000Z" }), { number: 2, repeat: true, refusalId: "r-2" });
    // Number 2 was given at 10:05, and a kept visit took it again at 10:06.
    standIn.tables.phoenix_crm_refused_readings = [row({ fake_attempt: 2, id: "r-3", refused_at: "2026-12-26T10:06:00.000Z" }), row({ fake_attempt: 2, id: "r-2", refused_at: "2026-12-26T10:05:00.000Z" }), row({ refused_at: "2026-12-26T09:00:00.000Z" })];
    const at = async (time: string) => (await readFakeLocationAttempt(REP, press, new Date(`2026-12-26T${time}.000Z`))).number;
    assert.equal(await at("10:04:59"), 2, "🔴 pressed before he was given number 2, so it is not his third");
    assert.equal(await at("10:05:30"), 3, "pressed after it, so it is: the kept visit that took the number later does not hold it back");
  });
  await withPostgrestStandIn({ ...world(), failReads: { phoenix_crm_refused_readings: { status: 500, body: { message: "down" } } } }, async () => {
    assert.equal((await readFakeLocationAttempt(REP, press)).number, null, "unread is not a number, so no manager is told");
  });
}

function runNotice(): void {
  const facts: FakeLocationFacts = {
    subjectKind: "visit", person: "Test Rep", territory: "North 1 · Anti Infective", manager: "Test Manager", customer: "Doctor One", customerList: "PM", visitKind: "single",
    companions: [], products: ["Product A"], comment: "A word", at: "25 Dec 2026, 1:00 PM", ...DOOR, accuracyMeters: 3.9000000953674316, marks: FAKE_TRAVELER, metresFromPlace: 0,
    phone: "Android phone, Chrome 143", fromHome: false, lastOrdinary: { at: "25 Dec 2026, 12:00 PM", minutesBefore: 60, metresAway: 43_700, lat: 30.1, lon: 31.1 }, attempt: "Second attempt", app: "FakeTraveler", toldManagers: ["Test Manager"], reasons: [FAKE_LOCATION_SIGN_TEXT.app_fake_traveler],
  };
  const notice = fakeLocationNotice(facts, "hr");
  for (const said of ["Test Rep", "Doctor One (PM)", "Test Manager", "1:00 PM", "FakeTraveler", "43.7 km away", "Second attempt", "Claimed error 3.9 m", "Android phone, Chrome 143", "Product A", "A word", "https://www.google.com/maps?q=30.4656269,30.9314259"]) {
    assert.ok(notice.message.includes(said), `all details means this one too: ${said}`);
  }
  // 🔴 Who he said was with him is HR's alone (owner, 26 Dec 2026).
  const double = { ...facts, visitKind: "double", companions: ["Test Manager"] };
  assert.ok(["Visit type: Double", "Said to be with: Test Manager"].every((line) => fakeLocationNotice(double, "hr").message.includes(line)));
  assert.doesNotMatch(fakeLocationNotice(double, "manager").message, /Visit type|Double|Said to be with/, "a manager's notice never says a manager was on the visit");
  assert.equal(marksInWords(FAKE_TRAVELER), "Altitude 3 m, heading 1°, speed 0.01 m/s. 12 readings in a minute, all the same point.");
  assert.equal(marksInWords(null), null, "an older page says nothing, and nothing is printed");
  const bare = fakeLocationNotice({ ...facts, manager: null, lastOrdinary: null, attempt: null, app: null, marks: null, phone: null, comment: null }, "hr");
  assert.doesNotMatch(bare.message, /null|undefined|NaN/, "a fact that could not be read is left out");
  assert.equal(parseRefusedReason("fake_location"), "fake_location");
  assert.match(refusalSentence({ subjectKind: "visit", reason: "fake_location", accuracyMeters: 0, photoAccuracyMeters: null, maxAccuracyMeters: null, blockedPermission: null, fakeReasons: [FAKE_LOCATION_SIGN_TEXT.zero_accuracy] }), /fake location.*exactly 0 metres/);
}

function runDoors(): void {
  const visits = stripComments(readFileSync("src/lib/phoenix-crm/server/visits.ts", "utf8"));
  assert.match(visits, /checksWaived \? Promise\.resolve\(\[\]\) : readFakeLocationSigns\(/, "a test account is never asked (owner, 13 Dec 2026)");
  assert.ok(visits.indexOf("await refuseFakeLocation(") < visits.indexOf('callPhoenixCrm<Row>("phoenix_crm_save_visit"'), "the refusal comes before the visit is written");
  assert.match(visits, /await refuseFakeLocation\(\s*\{[^]*?\bqueuedSeconds,[^]*?\},\s*fakeSigns,/, "and it is told how long the phone kept the visit, or three kept visits climb three steps at once");
  const list = stripComments(readFileSync("src/lib/phoenix-crm/server/list.ts", "utf8"));
  assert.equal((list.match(/if \(!checksWaived\) \{\s*await refuseFakeLocation\(\{\s*subjectKind: "place",/g) ?? []).length, 2, "both doors that fix a customer's place ask it: a fake there would make every later visit read as right");
  const buildings = stripComments(readFileSync("src/lib/phoenix-crm/server/shared-places.ts", "utf8"));
  assert.match(buildings, /if \(!checksWaived\) \{\s*await refuseFakeLocation\(\{\s*subjectKind: "place",/, "and so does a building's: every customer seated in it is measured against its one point");
  for (const [name, source, doors] of [["list.ts", list, 2], ["shared-places.ts", buildings, 1]] as const) {
    assert.equal((source.match(/photoReading: photoReadingOf\(/g) ?? []).length, doors, `${name} hands over the photo's own reading, the one the place is fixed on`);
  }
  const progress = stripComments(readFileSync("src/lib/phoenix-crm/server/validation-progress.ts", "utf8"));
  assert.ok(progress.includes('viewer.isSuperAdmin ? query : query.neq("reason", "fake_location")'), "🔴 nor does the SFE Manager meet one on Validation progress");
  const board = stripComments(readFileSync("src/lib/phoenix-crm/server/refused-readings-board.ts", "utf8"));
  assert.ok(board.includes('mock ? query : query.neq("reason", "fake_location")'), "🔴 the SFE Manager never reads these rows");
  // Every screen that sends a position sends its marks from the one place.
  for (const file of ["src/components/phoenix-crm/use-silent-fix.ts", "src/components/phoenix-crm/place-editor.tsx", "src/components/phoenix-crm/shared-place-screens.tsx"]) {
    assert.match(stripComments(readFileSync(file, "utf8")), /\.\.\.readingMarksPayload\(/, `${file} sends what the phone said beside the position`);
  }
}

export async function runPhoenixCrmFakeLocationTests(): Promise<void> {
  runRules();
  runLongPoints();
  runMarks();
  runWords();
  runNotice();
  runDoors();
  await runCount();
  await runLongPointsAtTheDoor();
  await runRefusal();
}
