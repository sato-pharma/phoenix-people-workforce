/**
 * Phoenix CRM — a position no phone can measure is refused, and the Super Admin is told. Pure: no I/O.
 *
 * Owner, 25 Dec 2026, asked what should happen to a visit caught with a fake location: *"REFUSE IT AND SENT ME A
 * NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*. That ends, for the signs below and for nothing else, the
 * 2026-09-25 rule that a spoofed capture saves in silence. Every other sign in `location-integrity.ts` stays what
 * it was: evidence on the Location integrity board, refused to nobody.
 *
 * 🔴 A REFUSAL NEEDS MORE PROOF THAN A FLAG. A flag costs a rep a question; a refusal costs him a visit he made,
 * at the customer's door. So a sign is here only if no honest phone gives it, measured on production before it
 * was written: 36,570 visits by 109 people, 1 October to 25 December 2026. The signs refuse 1,117 of them, and every
 * one belongs to eight people whose false positions were already proven or carry a fake app's own mark.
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
 *                           One honest rep has two such points and nobody has three.
 *
 * 🔴 NEVER LOOSEN A NUMBER HERE WITHOUT REPLAYING IT. Lowering the habit to 3 refuses an honest rep's visit of
 * 15 October 2026; lowering the points to 2 refuses another's hospital round.
 */

import { type LocationReaderAnswer } from "@/lib/phoenix-crm/location-reader-probe";
import { type ReadingMarks } from "@/lib/phoenix-crm/reading-marks";

export const FAKE_LOCATION_SIGNS = [
  "mock_reported",
  "reader_replaced",
  "app_fake_traveler",
  "app_fake_gps",
  "app_gps_emulator",
  "zero_accuracy",
  "one_metre_habit",
  "repeated_points",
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

/** One position as the door received it. `accuracyMeters` is the phone's own figure, NOT the stored, rounded one. */
export type FakeLocationReading = {
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  deviceMocked: boolean | null;
  readerReplaced: LocationReaderAnswer["readerReplaced"];
  /** What the phone said beside the position. Null or absent is NOT ASKED: an older page. */
  marks?: ReadingMarks | null;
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
export type FakeApp = "fake_traveler" | "fake_gps" | "gps_emulator";

/** FakeTraveler's 0.01 as a phone stores it: a 32-bit figure, handed to the page as 0.009999999776482582. */
const FAKE_TRAVELER_SPEED = Math.fround(0.01);

/**
 * A browser hands over a 64-bit coordinate. GPS Emulator keeps its point as a 32-bit one, so what arrives is
 * 29.30810546875 and never the 29.3081055 a receiver gives. Replayed on 26 Dec 2026 over every position on record,
 * about 80,000 of them: 587 carry it, from three people, each at an error of exactly 1 m, and no honest one does.
 * A short figure such as 30.5 is the same number in both sizes and says nothing, so it is never judged.
 */
function isThirtyTwoBitPoint(point: { lat: number; lon: number }): boolean {
  const { lat, lon } = point;
  if (Math.fround(lat) !== lat || Math.fround(lon) !== lon) return false;
  return Number(lat.toFixed(7)) !== lat || Number(lon.toFixed(7)) !== lon;
}

/** The app that made this position up, or null. Every constant an app writes must be there, exactly. */
export function fakeAppOf(point: { lat: number; lon: number }, marks: ReadingMarks | null | undefined): FakeApp | null {
  if (isThirtyTwoBitPoint(point)) return "gps_emulator";
  if (!marks) return null;
  if (marks.altitude === 3 && marks.heading === 1 && marks.speed !== null && Math.fround(marks.speed) === FAKE_TRAVELER_SPEED) return "fake_traveler";
  // The version of November leaves the speed out and the one of December writes 0.
  if (marks.accuracy === 1 && marks.altitude === 65 && marks.heading === 0 && (marks.speed === null || marks.speed === 0)) return "fake_gps";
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
  if (reading.accuracyMeters === 0) signs.push("zero_accuracy");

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
    }
  }

  return { fake: signs.length > 0, signs };
}

/**
 * What the person reads. About his own phone and his own work, true, and with a way out for a phone that is
 * merely unwell. 🔴 It never says why (Golden Rule #1): naming the sign teaches the one person caught what to
 * change next. The Super Admin reads the reason; nobody else does.
 */
export const LOCATION_NOT_USABLE_FOR_A_VISIT =
  "The location your phone sent could not be used, so this visit is not saved. Close the other apps on your phone, turn location off and on again, then tap Log visit again.";
export const LOCATION_NOT_USABLE_AT_THE_PLACE =
  "The location your phone sent could not be used, so this is not saved. Close the other apps on your phone, turn location off and on again, then press Capture location again.";

export function parseFakeLocationSigns(value: unknown): FakeLocationSign[] {
  const sent: unknown[] = Array.isArray(value) ? value : [];
  return FAKE_LOCATION_SIGNS.filter((sign) => sent.includes(sign));
}
