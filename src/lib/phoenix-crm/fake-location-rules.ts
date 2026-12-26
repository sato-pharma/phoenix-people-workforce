/**
 * Phoenix CRM — a position no phone can measure is refused. Pure: no I/O. What the person then reads and who is told are
 * in `server/fake-location-words.ts` and `server/fake-location-attempts.ts`.
 *
 * Owner, 25 Dec 2026, asked what should happen to a visit caught with a fake location: *"REFUSE IT AND SENT ME A
 * NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*. That ends, for the signs below and for nothing else, the
 * 2026-09-25 rule that a spoofed capture saves in silence. Every other sign in `location-integrity.ts` stays what
 * it was: evidence on the Location integrity board, refused to nobody.
 *
 * 🔴 A REFUSAL NEEDS MORE PROOF THAN A FLAG. A flag costs a rep a question; a refusal costs him a visit he made,
 * at the customer's door. So a sign is here only if no honest phone gives it, measured on production before it
 * was written: 36,570 visits by 109 people, 1 October to 25 December 2026. The first signs refuse 1,117 of them, and
 * every one belongs to eight people whose false positions were already proven or carry a fake app's own mark. Signs 7 to
 * 9 were added on 26 December (owner: "refuse these signs too") after the same replay, on visits, starts of work, places,
 * photos and refused tries together: docs/phoenix-crm-fake-location.md, "The three signs of 26 December".
 * `tests/phoenix-crm-fake-location.test.ts` pins each line and the honest readings that sit just beside it.
 *
 *   1. `mock_reported`    — the phone itself said the position came from a mock provider.
 *   2. `reader_replaced`  — the browser's own location reader had been swapped (location-reader-probe.ts).
 *   3. `zero_accuracy`    — the phone claimed an error of EXACTLY 0 m. No receiver claims that; a tool that
 *                           leaves the figure unset does. 507 visits, three people, nobody else.
 *   4. `one_metre_habit`  — an error of EXACTLY 1 m, for the sixth customer visit in two weeks (one customer on one day
 *                           counts once). One such reading can be real (nine honest ones stand on record), a
 *                           habit of them is not.
 *   5. `app_fake_traveler`, `app_fake_gps`, `app_gps_emulator` — the figures are the ones that app writes on every
 *                           position it makes up, read off the app itself on a phone (`fakeAppOf`). Each is a
 *                           sign of its own, so the refusal names the app. One reading is enough.
 *   6. `repeated_points`  — the reading is, to its last digit, one this person already sent on another day, and
 *                           at least three different points of theirs came back that way. A phone never measures
 *                           the same point twice to the last digit; a list of saved favourites does nothing else.
 *                           Nobody outside the proven cases has more than one such point.
 *   7. `app_fake_gps_professional` — one single point in every reading of a minute, about 100 m above the sea wherever it is,
 *                           with a direction and an error between 4 and 25 m. The app's own habits together, read from its
 *                           code; an honest phone lying still gives a new point each time and no direction.
 *   8. `one_metre_long_point` — an error of EXACTLY 1 m on a coordinate of more than eight decimals. Honest phones that
 *                           write long coordinates never claim less than 1.5 m, on some 11,800 visits by 48 people.
 *   9. `same_point_third_day` — one point, to its last digit, on a third different day with another error. A phone that
 *                           answers from its memory repeats the error too (one honest rep did, on four days), so a
 *                           changed error means the phone measured again and could not land on the same digit.
 *  10. `app_vpna`, `app_location_changer`, `app_fake_gps_joystick`, `app_imockgo`, `app_mocpogo`, `app_fake_gps_ymwm`,
 *      `app_fake_gps_turbo`, `app_fake_gps_appanchor`, `app_fake_gps_spoofer`, `app_fake_gps_hope`, `app_locaedit`, `app_fake_gps_go`, `app_ds_fake_gps` — more apps by the figures fixed in their
 *                           own code (owner, 26 Dec 2026: "Install them all and train yourself on all of them"). Which were
 *                           also read off a phone: the table in the doc.
 *  11. `long_android_point` — a coordinate finer than seven decimals from Chrome on an Android phone that has saved ordinary
 *                           ones before (owner, 26 Dec 2026: "until all your gaps regarding this matter is closed"). It is
 *                           what an app that shakes its point cannot copy: Android's own location service writes seven, an
 *                           app's position arrives with fourteen or more. Of 22,568 such visits by 75 people, 1,205 are long
 *                           and every one is from nine people already caught. 🔴 The error says it too: Android gives it in three
 *                           decimals, and an app that searched for its place writes seven in the point and a dozen there. Of
 *                           401 such visits only five carry a finer one, all fakes. Asked of the database, and only when a long one
 *                           arrives (`phoenix_crm_long_point_facts`).
 *  12. `made_up_figures`  — an app nobody has named yet: five readings or more give one single point at an error under
 *                           50 m, beside a figure nobody measured (`isMadeUp`). Most of the apps tested write that way.
 *
 * 🔴 NEVER LOOSEN A NUMBER HERE WITHOUT REPLAYING IT. Lowering the habit to 3 refuses an honest rep's visit of
 * 15 October 2026; dropping "another error" from sign 9 refuses another's of 7 December.
 */

import { type LocationReaderAnswer } from "@/lib/phoenix-crm/location-reader-probe";
import { type ReadingMarks } from "@/lib/phoenix-crm/reading-marks";

export const FAKE_LOCATION_SIGNS = [
  "mock_reported",
  "reader_replaced",
  "app_fake_traveler",
  "app_fake_gps",
  "app_gps_emulator",
  "app_fake_gps_professional",
  "app_vpna",
  "app_location_changer",
  "app_fake_gps_joystick",
  "app_imockgo",
  "app_mocpogo",
  "app_fake_gps_ymwm",
  "app_fake_gps_turbo",
  "app_fake_gps_appanchor",
  "app_fake_gps_spoofer",
  "app_fake_gps_hope",
  "app_locaedit",
  "app_fake_gps_go",
  "app_ds_fake_gps",
  "made_up_figures",
  "long_android_point",
  "zero_accuracy",
  "one_metre_long_point",
  "one_metre_habit",
  "repeated_points",
  "same_point_third_day",
] as const;
export type FakeLocationSign = (typeof FAKE_LOCATION_SIGNS)[number];

/** Different customer-days already read at exactly 1 m, inside the look-back, before the next one is refused. */
export const ONE_METRE_HABIT = 5;
export const ONE_METRE_LOOKBACK_DAYS = 14;

/** Different points this person sent again, to the last digit, on another day. */
export const REPEATED_POINTS = 3;
export const REPEATED_POINTS_LOOKBACK_DAYS = 45;
/**
 * A reading this rough or rougher repeats honestly: with no satellites a phone gives the network's own answer for
 * the area, and that answer is the same every time (eight honest repeats on record, all at 100 m or more).
 */
export const REPEAT_MAX_ACCURACY_METERS = 50;

/** Different earlier days on which one point was sent, before its next return with another error is refused. */
export const SAME_POINT_EARLIER_DAYS = 2;
/**
 * Two errors closer than this are the same one. A saved error is rounded to a tenth of a metre and the one being judged is
 * the phone's own, so 8.6 on file and 8.600000381 at the door are one figure and must never read as two.
 */
export const SAME_ERROR_METERS = 0.2;

/** More decimals than this and a coordinate is a long one: Android's own location service stops at seven. */
const LONG_POINT_DECIMALS = 8;
/** What Android's own location service gives a browser. */
const ANDROID_DECIMALS = 7;
/** And its error: 13.038 m, handed over as 13.038000106811523 because it is kept as a 32-bit figure. */
const ANDROID_ERROR_DECIMALS = 3;
/** Twice what a 32-bit figure can be off by, as a share of itself. */
const THIRTY_TWO_BIT_SLIP = 1.2e-7;
/**
 * 🔴 THE LENGTH IS MEASURED, NEVER COUNTED. A position is seven decimals multiplied out, so an honest one can arrive as
 * 30.044398300000003: counted, that is fifteen decimals. Fourteen visits of four people carry such a digit.
 */
const STRAY_DIGIT = 1e-10;

/** This rough or rougher, a phone set to share only its approximate place writes long numbers honestly (always 2,000 m). */
export const LONG_POINT_MAX_ACCURACY_METERS = 1_000;
/** Ordinary positions one phone must have saved before a long one from it means anything. */
export const LONG_POINT_ORDINARY_SAVES = 3;
/** When this many OTHER people's phones wrote long in three days, it is Google or the browser that changed, and nobody is refused. */
export const LONG_POINT_OTHER_PEOPLE = 5;

/** One position as the door received it. `accuracyMeters` is the phone's own figure, NOT the stored, rounded one. */
export type FakeLocationReading = {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  deviceMocked: boolean | null;
  readerReplaced: LocationReaderAnswer["readerReplaced"];
  /** What the phone said beside the position. Null or absent is NOT ASKED: an older page. */
  marks?: ReadingMarks | null;
  /** True when this same phone writes ordinary positions and this one is longer. Absent is NOT ASKED: nothing is said. */
  longForThisPhone?: boolean;
};

/** One earlier reading of the same person: a saved visit, or a capture refused by this rule. */
export type EarlierReading = {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  /** The Cairo visit day it was filed under, `YYYY-MM-DD`. */
  day: string;
  customerId: string | null;
  /** True when it was itself refused for the 1 m habit. One is enough to keep the habit known. */
  refusedAsFake: boolean;
};

/** The fake-location apps whose own figures give them away. */
export type FakeApp =
  | "fake_traveler"
  | "fake_gps"
  | "gps_emulator"
  | "fake_gps_professional"
  | "vpna"
  | "location_changer"
  | "fake_gps_joystick"
  | "imockgo"
  | "mocpogo"
  | "fake_gps_ymwm"
  | "fake_gps_turbo"
  | "fake_gps_appanchor"
  | "fake_gps_spoofer"
  | "fake_gps_hope"
  | "locaedit"
  | "fake_gps_go"
  | "ds_fake_gps";

/**
 * 🔴 SEVERAL APPS SHARE ONE CODE, so a name here can stand for more than one (FAKE_APP names, fake-location-words.ts). Read on
 * 26 Dec 2026 from the apps' own files: AnyTo, VPNa, Dr.Fone and Fake GPS Joystick and Route write the same three figures, and so do MocPOGO, AnyGo and FonesGo.
 */
/** FakeTraveler's 0.01 as a phone stores it: a 32-bit figure, handed to the page as 0.009999999776482582. */
const FAKE_TRAVELER_SPEED = Math.fround(0.01);

/**
 * A browser hands over a 64-bit coordinate. GPS Emulator keeps its point as a 32-bit one, so what arrives is
 * 29.30810546875 and never the 29.3081055 a receiver gives. Replayed on 26 Dec 2026 over every position on record,
 * about 80,000 of them: 587 carry it, from three people, each at an error of exactly 1 m, and no honest one does.
 * A short figure such as 30.5 is the same number in both sizes and says nothing, so it is never judged.
 * 🔴 NOT ITS ALONE: DS Fake GPS keeps its point the same way, read off the tablet that evening, at errors of 2 m and more. So the
 * name goes by the error, and a 32-bit point at any other figure is refused without one.
 */
function isThirtyTwoBitPoint(point: { lat: number; lon: number }): boolean {
  const { lat, lon } = point;
  if (Math.fround(lat) !== lat || Math.fround(lon) !== lon) return false;
  return Number(lat.toFixed(7)) !== lat || Number(lon.toFixed(7)) !== lon;
}

/** What Fake GPS Location Professional writes: a height of 100 m, give or take 3, never a whole number. */
const PROFESSIONAL_ALTITUDE = { from: 97, to: 103 };
/** Its error, held by its own code between these two. */
const PROFESSIONAL_ERROR = { from: 4, to: 25 };

/**
 * Fake GPS Location Professional holds one point and shakes the rest. Its code, read on 26 Dec 2026: the error goes up or down by whole
 * metres and is held between 4 and 25, the height is 100 give or take 3, the direction wanders by half a degree or more. Standing
 * still it writes a speed of 0 and keeps one height; the version of the winter before kept a small speed instead.
 * 🔴 The speed of 0 was first read as "no app writes that", and two reps' fakes went unnamed for a day. It is this app: 437 long
 * positions of one of them run from exactly 4.0 to exactly 25.0 m.
 */
function isFakeGpsProfessional(marks: ReadingMarks): boolean {
  const { accuracy, altitude } = marks;
  if (!isHeldPoint(marks) || accuracy === null || altitude === null || marks.heading === null || marks.speed === null) return false;
  if (accuracy < PROFESSIONAL_ERROR.from || accuracy > PROFESSIONAL_ERROR.to || Number.isInteger(altitude)) return false;
  return altitude >= PROFESSIONAL_ALTITUDE.from && altitude <= PROFESSIONAL_ALTITUDE.to;
}

/** Fake GPS Go Lite faces one way, always: 72.3 degrees, kept as a 32-bit figure. Its height is 100 m, give or take 1. */
const GO_LITE_HEADING = Math.fround(72.3);

function isFakeGpsGo(marks: ReadingMarks): boolean {
  return marks.heading !== null && Math.fround(marks.heading) === GO_LITE_HEADING && marks.altitude !== null && marks.altitude >= 99 && marks.altitude <= 101;
}

/**
 * LocaEdit's own sums, read from its file and off the tablet's Chrome on 26 Dec 2026: an error of 5 to 7, a height of 100 to 102, a
 * direction of 0 to 3 and a speed of 0 to 1, each a fixed figure and a throw of the dice. The Professional app shakes the same four
 * further, so a reading inside all of them is LocaEdit's. Both reps first read as Professional's stand inside, six readings of six.
 */
function isLocaEdit(marks: ReadingMarks): boolean {
  const { accuracy, altitude, heading, speed } = marks;
  if (accuracy === null || altitude === null || heading === null || speed === null || !isHeldPoint(marks)) return false;
  return accuracy >= 5 && accuracy <= 7 && altitude >= 100 && altitude <= 102 && heading >= 0 && heading <= 3 && speed > 0 && speed <= 1;
}

/** Location Changer's 10 km an hour, turned into metres a second and kept as a 32-bit figure: 2.777777671813965. */
const LOCATION_CHANGER_SPEED = Math.fround(10 / 3.6);
/** Fake GPS and Joystick: 5 metres a second on every position, whatever error and height it makes up beside it. */
const JOYSTICK_SPEED = 5;
/** Fewer readings than this at one point is only a phone that has just woken up. */
const HELD_MIN_READINGS = 5;

/** One single point, again and again. An honest phone answers so only from the network, at an error of 100 m. */
function isHeldPoint(marks: ReadingMarks): boolean {
  return marks.points === 1 && marks.readings !== null && marks.readings >= HELD_MIN_READINGS;
}

/**
 * 🔴 5 IS A FIGURE A REAL PHONE CAN SAY, so it is judged only where no real phone can: five or more readings in one minute
 * at 18 km an hour, on one single point, facing nowhere.
 */
function isFakeGpsJoystick(marks: ReadingMarks): boolean {
  return marks.speed === JOYSTICK_SPEED && marks.heading === null && isHeldPoint(marks);
}

/** iMockGo and Gmocker, two apps with one code: 0.01 m, 50 m up, 100 metres a second, facing east. */
const IMOCKGO_ERROR = Math.fround(0.01);

/** The height several apps start from. The ones read by 26 Dec 2026 are named above; this is for the next one. */
const HUNDRED_METRES = { from: 97, to: 104 };

/** An error finer than this comes from satellites, and they always give a height beside it. */
const SATELLITE_ERROR_METERS = 10;

/**
 * An app nobody has named: one point held for five readings or more, at an error under 50 m, beside a figure nobody measured.
 * Counted on 26 Dec 2026 on the first 422 visits that carry what the phone said: 344 of them can be judged here, by 76 people.
 * A point was held on seven, by four people, each about 100 m up where their own phones, or a colleague's, read 19 to 88. No
 * honest phone held one.
 * 🔴 A FIGURE IS ASKED ALL THE SAME, because two days of phones are few and a refusal costs a visit:
 *   - a height of exactly 0, which eight apps write and no phone did;
 *   - a direction of exactly 0 beside a speed of exactly 0: an app that leaves both empty. A phone that lies still gives no
 *     direction at all, and none of the 441 visits read by then carried the pair;
 *   - a whole height beside a whole error, as typed figures are. Each alone is honest, 21 and 36 times;
 *   - about 100 m with a direction, as four apps write it, each its own way (Professional, LocaEdit, Fake GPS Go Lite);
 *   - no height at all beside a whole error of a few metres.
 */
function isMadeUp(marks: ReadingMarks): boolean {
  const { accuracy, altitude } = marks;
  if (isFakeTravelerCode(marks)) return true;
  if (!isHeldPoint(marks) || accuracy === null || accuracy >= REPEAT_MAX_ACCURACY_METERS) return false;
  if (marks.heading === 0 && marks.speed === 0) return true;
  if (altitude === null) return Number.isInteger(accuracy) && accuracy < SATELLITE_ERROR_METERS;
  if (altitude === 0) return true;
  if (Number.isInteger(altitude) && Number.isInteger(accuracy)) return true;
  return marks.heading !== null && altitude >= HUNDRED_METRES.from && altitude <= HUNDRED_METRES.to;
}

/**
 * FakeTraveler's code is public and sits inside many apps (iAnyGo and Dr.Fone among them): facing exactly 1 at exactly 0.01, whatever
 * error and height each writes beside it, and whether its joystick moves the point or not. No honest visit carries the pair.
 */
function isFakeTravelerCode(marks: ReadingMarks): boolean {
  return marks.heading === 1 && marks.speed !== null && Math.fround(marks.speed) === FAKE_TRAVELER_SPEED;
}

function isLongPoint(point: { lat: number; lon: number }): boolean {
  return isFinerThan(point, LONG_POINT_DECIMALS);
}

function isFinerThan(point: { lat: number; lon: number }, decimals: number): boolean {
  return [point.lat, point.lon].some((value) => Math.abs(value - Number(value.toFixed(decimals))) > STRAY_DIGIT);
}

/** Is the error written more finely than Android writes one? A whole number never is. */
function isFinerError(meters: number): boolean {
  return Math.abs(meters - Number(meters.toFixed(ANDROID_ERROR_DECIMALS))) > meters * THIRTY_TWO_BIT_SLIP;
}

/**
 * Is this a position whose length is worth asking about? Chrome on an Android phone, a real reading of this page (the marks
 * say so: a position read out of a photo file has none), and not a rough one.
 * 🔴 AN iPHONE, A HUAWEI, FIREFOX AND A COMPUTER WRITE LONG NUMBERS HONESTLY, ALWAYS. A new Huawei may call itself plain
 * Android, which is why the phone's own earlier saves are asked too.
 */
export function isLongAndroidPoint(reading: FakeLocationReading, userAgent: string | null): boolean {
  if (!userAgent || !/(Android|X11; Linux)/.test(userAgent) || !/Chrome\//.test(userAgent) || /HMSCore|Huawei|Harmony/i.test(userAgent)) return false;
  if (!reading.marks || reading.deviceMocked !== null || reading.accuracyMeters === null || reading.accuracyMeters >= LONG_POINT_MAX_ACCURACY_METERS) return false;
  return isFinerThan(reading, ANDROID_DECIMALS) || isFinerError(reading.accuracyMeters);
}

/** The app that made this position up, or null. Every mark an app leaves must be there. */
export function fakeAppOf(point: { lat: number; lon: number; accuracyMeters?: number | null }, marks: ReadingMarks | null | undefined): FakeApp | null {
  if (isThirtyTwoBitPoint(point)) {
    // An older page sends no marks, and its error is asked all the same: every one of the 587 on record stood at exactly 1 m.
    if ((point.accuracyMeters ?? marks?.accuracy ?? 1) === 1) return "gps_emulator";
    return marks?.altitude === 135 && marks.heading === null ? "ds_fake_gps" : null;
  }
  if (!marks) return null;
  if (isFakeTravelerCode(marks)) {
    if (marks.altitude === 3) return "fake_traveler";
    // The same two figures from another app, at the error and the height it starts with. Typed over, they name nobody (`isMadeUp`).
    if (marks.accuracy === 10 && marks.altitude === 10) return "fake_gps_turbo";
  }
  // The version of November leaves the speed out and the one of December writes 0. A rep's phone sent it on 26 Dec 2026 with
  // no heading either; of 282 visits with these figures on record, no honest one stood at exactly 65 m.
  if (marks.accuracy === 1 && marks.altitude === 65 && (marks.heading === null || marks.heading === 0) && (marks.speed === null || marks.speed === 0)) return "fake_gps";
  if (isFakeGpsGo(marks)) return "fake_gps_go";
  if (isLocaEdit(marks)) return "locaedit";
  if (isFakeGpsProfessional(marks)) return "fake_gps_professional";
  if (marks.accuracy === 2 && marks.altitude === 55 && marks.heading === 1) return "vpna";
  if (marks.accuracy !== null && Math.fround(marks.accuracy) === IMOCKGO_ERROR && marks.altitude === 50 && marks.speed === 100 && marks.heading === 90) return "imockgo";
  if (marks.accuracy === 1 && marks.altitude === 0 && marks.speed === 60 && marks.heading === 0) return "mocpogo";
  if (marks.accuracy === 5 && marks.altitude === 60 && marks.speed === 0 && marks.heading === 0 && isHeldPoint(marks)) return "fake_gps_ymwm";
  if (marks.accuracy === 5 && marks.altitude === 10 && marks.speed === 1 && marks.heading !== null && isHeldPoint(marks)) return "fake_gps_appanchor";
  // 🔴 THE POINT IS NOT ASKED TO HOLD: this app has a switch that shakes it. Two fresh copies wrote the same three figures, and
  // of 572 visits that carry what the phone said, none stood at exactly 107 m and none said direction 0 beside speed 0.
  if (marks.altitude === 107 && marks.speed === 0 && marks.heading === 0) return "fake_gps_spoofer";
  // B-145's phone sent these four on 26 Dec 2026, and the tablet's Chrome read them off this app the same evening. Of 25 more apps
  // read that night, no other leaves the speed and the direction out beside a height of 0 and an error of 5.
  if (marks.accuracy === 5 && marks.altitude === 0 && marks.speed === null && marks.heading === null && isHeldPoint(marks)) return "fake_gps_hope";
  if (marks.speed !== null && Math.fround(marks.speed) === LOCATION_CHANGER_SPEED && marks.heading === null) return "location_changer";
  if (isFakeGpsJoystick(marks)) return "fake_gps_joystick";
  return null;
}

export type FakeLocationVerdict = { fake: boolean; signs: FakeLocationSign[] };

/**
 * A coordinate as both sides of a comparison can hold it. The phone sends up to 17 digits and the database's API
 * hands a stored one back cut to 15, so comparing raw numbers never matched a phone with long coordinates
 * (242 repeats were missed that way between October and December 2026).
 */
export function pointKey(point: { lat: number; lon: number }): string {
  return `${Number(point.lat.toPrecision(15))},${Number(point.lon.toPrecision(15))}`;
}

function daysBetween(earlier: string, later: string): number {
  return Math.round((Date.parse(`${later}T00:00:00Z`) - Date.parse(`${earlier}T00:00:00Z`)) / 86_400_000);
}

/** Which history a reading needs before it can be judged. An ordinary save needs only the one-row question. */
export function needsOneMetreHistory(reading: Pick<FakeLocationReading, "accuracyMeters">): boolean {
  return reading.accuracyMeters === 1;
}

/** A reading rough enough to repeat honestly is never asked about repeats; neither is one with no figure. */
export function canJudgeRepeats(reading: Pick<FakeLocationReading, "accuracyMeters">): boolean {
  return reading.accuracyMeters !== null && Number.isFinite(reading.accuracyMeters) && reading.accuracyMeters < REPEAT_MAX_ACCURACY_METERS;
}

/** How many different points came back, to the last digit, on another day. */
export function pointsSentAgain(readings: readonly EarlierReading[]): number {
  const days = new Map<string, Set<string>>();
  for (const reading of readings) {
    if (!canJudgeRepeats(reading)) continue;
    const key = pointKey(reading);
    days.set(key, (days.get(key) ?? new Set<string>()).add(reading.day));
  }
  return [...days.values()].filter((entry) => entry.size >= 2).length;
}

/**
 * Judge one position. `earlier` is the same person's own readings, in any order; what falls outside each
 * look-back is left out here, so a caller may hand over more than is needed and never less.
 */
export function judgeFakeLocation(reading: FakeLocationReading, today: string, earlier: readonly EarlierReading[] = []): FakeLocationVerdict {
  const signs: FakeLocationSign[] = [];
  if (reading.deviceMocked === true) signs.push("mock_reported");
  if (reading.readerReplaced === true) signs.push("reader_replaced");
  const app = fakeAppOf(reading, reading.marks);
  if (app) signs.push(`app_${app}`);
  else if (isThirtyTwoBitPoint(reading) || (reading.marks && isMadeUp(reading.marks))) signs.push("made_up_figures");
  if (reading.longForThisPhone === true) signs.push("long_android_point");
  if (reading.accuracyMeters === 0) signs.push("zero_accuracy");
  if (reading.accuracyMeters === 1 && isLongPoint(reading)) signs.push("one_metre_long_point");

  const past = earlier.filter((entry) => {
    const age = daysBetween(entry.day, today);
    return Number.isFinite(age) && age >= 0;
  });

  if (needsOneMetreHistory(reading)) {
    const atOneMetre = past.filter((entry) => entry.accuracyMeters === 1);
    const customerDays = new Set(
      atOneMetre.filter((entry) => daysBetween(entry.day, today) <= ONE_METRE_LOOKBACK_DAYS).map((entry) => `${entry.customerId ?? ""}|${entry.day}`),
    );
    // Once refused for it, the habit stays known: refused tries leave no visits, so counting visits alone would
    // forget the person two weeks after the first refusal and let the next five through.
    if (atOneMetre.some((entry) => entry.refusedAsFake) || customerDays.size >= ONE_METRE_HABIT) signs.push("one_metre_habit");
  }

  if (canJudgeRepeats(reading)) {
    const key = pointKey(reading);
    const recent = past.filter((entry) => daysBetween(entry.day, today) <= REPEATED_POINTS_LOOKBACK_DAYS && canJudgeRepeats(entry));
    const sentBefore = recent.filter((entry) => pointKey(entry) === key && entry.day !== today);
    if (sentBefore.length > 0) {
      const now: EarlierReading = { lat: reading.lat, lon: reading.lon, accuracyMeters: reading.accuracyMeters, day: today, customerId: null, refusedAsFake: false };
      if (pointsSentAgain([...recent, now]) >= REPEATED_POINTS) signs.push("repeated_points");
      const errors = [...sentBefore, now].map((entry) => entry.accuracyMeters ?? 0);
      const earlierDays = new Set(sentBefore.map((entry) => entry.day)).size;
      if (earlierDays >= SAME_POINT_EARLIER_DAYS && Math.max(...errors) - Math.min(...errors) > SAME_ERROR_METERS) signs.push("same_point_third_day");
    }
  }

  return { fake: signs.length > 0, signs };
}

export function parseFakeLocationSigns(value: unknown): FakeLocationSign[] {
  const sent: unknown[] = Array.isArray(value) ? value : [];
  return FAKE_LOCATION_SIGNS.filter((sign) => sent.includes(sign));
}
