import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  FAKE_LOCATION_SIGNS,
  fakeAppOf,
  judgeFakeLocation,
  LOCATION_NOT_USABLE_AT_THE_PLACE,
  LOCATION_NOT_USABLE_FOR_A_VISIT,
  ONE_METRE_HABIT,
  parseFakeLocationSigns,
  REPEATED_POINTS,
  type EarlierReading,
  type FakeLocationReading,
} from "../src/lib/phoenix-crm/fake-location-rules.ts";
import { fakeLocationNotice, marksInWords, type FakeLocationFacts } from "../src/lib/phoenix-crm/fake-location-notice.ts";
import { marksForPoint, parseReadingMarks, rawReadingOf, type ReadingMarks } from "../src/lib/phoenix-crm/reading-marks.ts";
import { parseRefusedReason, refusalSentence } from "../src/lib/phoenix-crm/refused-readings-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";
import { FAKE_LOCATION_SIGN_TEXT } from "../src/lib/phoenix-crm/server/fake-location-words.ts";
import { fakeLocationSignsOf, photoReadingOf, readFakeLocationSigns, refuseFakeLocation } from "../src/lib/phoenix-crm/server/fake-location.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A fake location is refused, and the Super Admin alone is told everything (owner, 25 Dec 2026: "REFUSE IT AND
// SENT ME A NOTIFICATION AND EMAIL AND IN APP ALL DETAILS").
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
const MOCK_LOCATIONS = marks({ accuracy: 6, altitude: 119, heading: 1, speed: 0, readings: 30, points: 10 });
const OWN_GPS = marks({ accuracy: 5, altitude: 20, speed: 0, readings: 11, points: 1 });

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
  assert.deepEqual(judgeFakeLocation(reading({ ...GPS_EMULATOR_POINT, accuracyMeters: 1, marks: GPS_EMULATOR }), TODAY).signs, ["app_gps_emulator"]);
  assert.equal(fakeAppOf(GPS_EMULATOR_POINT, null), "gps_emulator", "the point alone says it, so an older page is caught too");
  // A number both sizes hold exactly says nothing, and one 32-bit figure beside a receiver's own is chance.
  assert.equal(fakeAppOf({ lat: 30.5, lon: 31.25 }, null), null);
  assert.equal(fakeAppOf({ lat: GPS_EMULATOR_POINT.lat, lon: 28.1893731 }, null), null);
  assert.equal(fakeAppOf({ lat: 30.4656269, lon: GPS_EMULATOR_POINT.lon }, null), null);
  for (const [name, near] of Object.entries({
    "a phone at 3 m above the sea, lying still": marks({ altitude: 3, speed: 0 }),
    "a phone walking north-east at that height": marks({ altitude: 3, heading: 41.5, speed: 1.2 }),
    "heading 1 at a walk": marks({ altitude: 3, heading: 1, speed: 1.1 }),
    "the same height and speed, facing east": marks({ altitude: 3, heading: 90, speed: 0.009999999776482582 }),
    "the same speed at another height": marks({ altitude: 3.2, heading: 1, speed: 0.009999999776482582 }),
    "the phone's own GPS": OWN_GPS,
    "GeoJoystick, until honest phones are counted": GEO_JOYSTICK,
    "Mock Location, until honest phones are counted": MOCK_LOCATION,
    "Fake GPS Location by Lexa, until honest phones are counted": LEXA,
    "GPS JoyStick, until honest phones are counted": JOYSTICK,
    "Fly GPS, until honest phones are counted": FLY_GPS,
    "Fake GPS Location Professional, until honest phones are counted": FAKE_GPS_PRO,
    "Mock Locations, until honest phones are counted": MOCK_LOCATIONS,
    "a phone lying still at 65 m, with a real error": marks({ accuracy: 4.2, altitude: 65, heading: 0, speed: 0 }),
    "a phone at 1 m and another height": marks({ accuracy: 1, altitude: 64.8, heading: 0, speed: 0 }),
    "a phone at 1 m and 65 m that says no heading": marks({ accuracy: 1, altitude: 65, speed: 0 }),
    "a phone at 1 m and 65 m, walking": marks({ accuracy: 1, altitude: 65, heading: 0, speed: 1.3 }),
  })) {
    assert.equal(fakeAppOf(DOOR, near), null, `never refused on these marks alone: ${name}`);
  }
  assert.equal(fakeAppOf(DOOR, null), null);

  // Exactly 1 m: honest once, never a habit.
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
  assert.equal(REPEATED_POINTS, 3, "two would refuse an honest hospital round");
  assert.deepEqual(judgeFakeLocation(third, TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, ["repeated_points"]);
  assert.deepEqual(judgeFakeLocation(third, TODAY, [saved(1, "2026-12-01"), saved(1, "2026-12-08"), saved(3, "2026-12-10")]).signs, [], "the second such point is saved");
  assert.deepEqual(judgeFakeLocation(third, TODAY, [...twoBack, saved(3, TODAY)]).signs, [], "the same day is one phone standing still");
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.1030001 }), TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, [], "one centimetre away is a phone measuring again");
  assert.deepEqual(judgeFakeLocation(reading({ lat: 30.103, accuracyMeters: 100 }), TODAY, [...twoBack, saved(3, "2026-12-10")]).signs, [], "a rough network answer repeats honestly");
  // The database hands a long coordinate back cut to 15 digits; the phone sends 17.
  const long = 31.233500000000014;
  const cut = [saved(1, "2026-12-01"), saved(1, "2026-12-08"), saved(2, "2026-12-02"), saved(2, "2026-12-09"), earlier({ lat: Number(long.toPrecision(15)), day: "2026-12-10" })];
  assert.deepEqual(judgeFakeLocation(reading({ lat: long }), TODAY, cut).signs, ["repeated_points"], "and the two are still the same point");

  assert.deepEqual(parseFakeLocationSigns(["zero_accuracy", "made up", 4]), ["zero_accuracy"]);
  assert.match(FAKE_LOCATION_SIGN_TEXT.app_gps_emulator, /GPS Emulator/, "the refusal names the app");
  assert.match(FAKE_LOCATION_SIGN_TEXT.app_fake_gps, /Fake GPS, by ByteRev/);
  for (const sign of FAKE_LOCATION_SIGNS) assert.ok(FAKE_LOCATION_SIGN_TEXT[sign].length > 20, `${sign} is said in words`);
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
const DM: OrgSeat = { ...SEAT, seatId: "SEAT-D", parentSeatId: null, tier: "DM", path: ["SEAT-D"], occupantHrId: "DM-0007" };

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
    org: buildOrgIndex([SEAT, DM]),
    seat: SEAT,
    senderHrId: REP,
    isTest: false,
    customerId: "c-1",
    visit: { kind: "single", companionHrIds: [], products: ["Product A"], comment: "A word" },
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
        assert.equal(said, LOCATION_NOT_USABLE_FOR_A_VISIT);
        assert.doesNotMatch(said, /fake|mock|app that|cheat|fraud/i, "🔴 the person refused never reads why");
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
    assert.equal(caught.tables.phoenix_crm_visits!.length, 1, "and no visit is written");
  });

  // 🔴 The alert, all the way to the email service: to the Super Admin alone, nobody copied, with every row in it.
  // The general template draws no details table, so the rows need the alert's own (the first run dropped them all).
  const told = world();
  const person = (hrId: string, name: string) => ({ hr_id: hrId, full_name: name, nickname: null, work_email: `${hrId.toLowerCase()}@satopharma.com`, status: "active" });
  told.tables.employees = [person(REP, "Test Rep"), person("DM-0007", "Test Manager"), person("SA-0001", "Test Admin"), person("SF-0001", "Test Sfe")];
  told.tables.app_auth_users = [
    { hr_id: "SA-0001", role: "Super Admin", is_active: true },
    { hr_id: "SF-0001", role: "SFE Manager", is_active: true },
    { hr_id: "TEST-SA", role: "Super Admin", is_active: true },
  ];
  const seen = await withPostgrestStandIn(
    told,
    async () => {
      await assert.rejects(() => refuseFakeLocation(capture({ accuracyMeters: 3, readingMarks: FAKE_TRAVELER }), undefined, now));
    },
    // "production", because anywhere else every email is turned to the testing address. The stand-in lets nothing out.
    { env: { APP_ENV: "production", EMAIL_NOTIFICATIONS_ENABLED: "true", NOTIFICATION_EMAIL_FROM: "Phoenix <phoenix@satopharma.com>", RESEND_API_KEY: "re_stand_in" } },
  );
  const events = seen.filter((call) => call.kind === "write" && call.method === "POST" && call.table === "notification_events").map((call) => call.body as Record<string, unknown>);
  assert.deepEqual(events.map((event) => event.employee_hr_id), ["SA-0001"], "🔴 one person is told: not the manager, not the SFE Manager, not a test login");
  const mail = seen.filter((call) => call.kind === "outbound" && !call.target.includes("telegram")).map((call) => JSON.stringify(call.body)).filter((body) => body.includes("Fake location refused"));
  assert.ok(mail.length > 0, "and it is emailed");
  for (const body of mail) {
    assert.ok(body.includes("sa-0001@satopharma.com"), body.slice(-400));
    assert.doesNotMatch(body, /dm-0007@|mr-0412@|sf-0001@/i, "🔴 nobody else is on it, copied or hidden");
    for (const row of ["District manager", "Doctor One (PM)", "FakeTraveler", "Last normal position", "Product A", "A word", "maps?q=30.4656269,30.9314259"]) assert.ok(body.includes(row), `every detail reaches the email: ${row}`);
  }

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
    assert.equal(photoReadingOf({ photoLat: null, photoLon: null, photoAccuracyMeters: null }), null);
  });
}

function runNotice(): void {
  const facts: FakeLocationFacts = {
    subjectKind: "visit", person: "Test Rep", territory: "North 1 · Anti Infective", manager: "Test Manager", customer: "Doctor One", customerList: "PM", visitKind: "single",
    companions: [], products: ["Product A"], comment: "A word", at: "25 Dec 2026, 1:00 PM", ...DOOR, accuracyMeters: 3.9000000953674316, marks: FAKE_TRAVELER, metresFromPlace: 0,
    phone: "Android phone, Chrome 143", lastOrdinary: { at: "25 Dec 2026, 12:00 PM", minutesBefore: 60, metresAway: 43_700, lat: 30.1, lon: 31.1 }, refusedInMonth: 2, reasons: [FAKE_LOCATION_SIGN_TEXT.app_fake_traveler],
  };
  const notice = fakeLocationNotice(facts);
  for (const said of ["Test Rep", "Doctor One (PM)", "Test Manager", "1:00 PM", "FakeTraveler", "43.7 km away", "Claimed error 3.9 m", "Android phone, Chrome 143", "Product A", "A word", "https://www.google.com/maps?q=30.4656269,30.9314259"]) {
    assert.ok(notice.message.includes(said), `all details means this one too: ${said}`);
  }
  assert.equal(marksInWords(FAKE_TRAVELER), "Altitude 3 m, heading 1°, speed 0.01 m/s. 12 readings in a minute, all the same point.");
  assert.equal(marksInWords(null), null, "an older page says nothing, and nothing is printed");
  const bare = fakeLocationNotice({ ...facts, manager: null, lastOrdinary: null, refusedInMonth: null, marks: null, phone: null, comment: null });
  assert.doesNotMatch(bare.message, /null|undefined|NaN/, "a fact that could not be read is left out");
  assert.equal(parseRefusedReason("fake_location"), "fake_location");
  assert.match(refusalSentence({ subjectKind: "visit", reason: "fake_location", accuracyMeters: 0, photoAccuracyMeters: null, maxAccuracyMeters: null, blockedPermission: null, fakeReasons: [FAKE_LOCATION_SIGN_TEXT.zero_accuracy] }), /fake location.*exactly 0 metres/);
}

function runDoors(): void {
  const visits = stripComments(readFileSync("src/lib/phoenix-crm/server/visits.ts", "utf8"));
  assert.match(visits, /checksWaived \? Promise\.resolve\(\[\]\) : readFakeLocationSigns\(/, "a test account is never asked (owner, 13 Dec 2026)");
  assert.ok(visits.indexOf("await refuseFakeLocation(") < visits.indexOf('callPhoenixCrm<Row>("phoenix_crm_save_visit"'), "the refusal comes before the visit is written");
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
  assert.doesNotMatch(LOCATION_NOT_USABLE_AT_THE_PLACE, /fake|mock/i);
  // Every screen that sends a position sends its marks from the one place.
  for (const file of ["src/components/phoenix-crm/use-silent-fix.ts", "src/components/phoenix-crm/place-editor.tsx", "src/components/phoenix-crm/shared-place-screens.tsx"]) {
    assert.match(stripComments(readFileSync(file, "utf8")), /\.\.\.readingMarksPayload\(/, `${file} sends what the phone said beside the position`);
  }
}

export async function runPhoenixCrmFakeLocationTests(): Promise<void> {
  runRules();
  runMarks();
  runNotice();
  runDoors();
  await runRefusal();
}
