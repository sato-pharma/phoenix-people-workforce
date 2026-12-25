/**
 * Phoenix CRM — what a phone says beside its position: altitude, heading, speed, and how many different points it
 * gave. Pure: no I/O, no clock, no browser.
 *
 * WHY. On 25 and 26 Dec 2026 the owner had the fake-location apps tried on a phone, one by one, and what each hands
 * Chrome was read. Three of them write figures no receiver gives (`fakeAppOf`), and are refused on the first try:
 *
 *   FakeTraveler 2.3.2           altitude exactly 3, heading exactly 1, speed exactly 0.01, whatever the place
 *   Fake GPS 5.8.2, 5.9.1, 5.10  error exactly 1, altitude exactly 65, heading exactly 0, speed 0 or none
 *   GPS Emulator 3.01            BOTH coordinates are 32-bit figures; a browser's own are 64-bit
 *
 * 🔴 THE REST ARE NOT A SIGN. They give what a phone lying on a desk may also say, and nobody has measured that yet:
 * GeoJoystick, Mock Location, Fake GPS Location (Lexa), GPS JoyStick, Fly GPS, Fake GPS Location Professional and
 * Mock Locations (docs/phoenix-crm-fake-location.md holds the table). Their figures are stored beside every visit
 * (`phoenix_crm_visit_capture_provenance.reading_marks`) so that honest phones can be counted first, and the next
 * sign written on the count. Never on a guess.
 *
 * 🔴 SILENT. Nothing here is shown to the rep or can cost him a save by being missing: null is NOT ASKED.
 */

export type ReadingMarks = {
  /** The accuracy before the page rounds it: 0.04 m is not 0, and 0.96 m is not 1. */
  accuracy: number | null;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
  /** How many readings this page was handed in the minute before this one, and how many different points they were. */
  readings: number | null;
  points: number | null;
};

/** One reading as the browser hands it over, before anything is kept or rounded. */
export type RawReading = {
  lat: number;
  lon: number;
  at: number;
  accuracy: number | null;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
};

/** Readings kept on the page. A watch gives about one a second, and a pin may be sent a few minutes after it. */
export const KEPT_RAW_READINGS = 240;
const COUNTED_BEFORE_MS = 60_000;

const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A browser's own reading as plain numbers, or null when it carries no position. Never throws. */
export function rawReadingOf(position: unknown): RawReading | null {
  try {
    const { coords, timestamp } = position as { coords: Record<string, unknown>; timestamp: unknown };
    const lat = finite(coords.latitude);
    const lon = finite(coords.longitude);
    if (lat === null || lon === null) return null;
    return {
      lat,
      lon,
      at: finite(timestamp) ?? 0,
      accuracy: finite(coords.accuracy),
      altitude: finite(coords.altitude),
      altitudeAccuracy: finite(coords.altitudeAccuracy),
      heading: finite(coords.heading),
      speed: finite(coords.speed),
    };
  } catch {
    return null;
  }
}

/** The marks of the reading being sent: the newest one kept at exactly that point, or null when none was kept. */
export function marksForPoint(kept: readonly RawReading[], point: { lat: number; lon: number }): ReadingMarks | null {
  let index = kept.length - 1;
  while (index >= 0 && (kept[index].lat !== point.lat || kept[index].lon !== point.lon)) index -= 1;
  const sent = kept[index];
  if (!sent) return null;
  const minute = kept.slice(0, index + 1).filter((reading) => Math.abs(sent.at - reading.at) <= COUNTED_BEFORE_MS);
  return {
    accuracy: sent.accuracy,
    altitude: sent.altitude,
    altitudeAccuracy: sent.altitudeAccuracy,
    heading: sent.heading,
    speed: sent.speed,
    readings: minute.length,
    points: new Set(minute.map((reading) => `${reading.lat},${reading.lon}`)).size,
  };
}

/** The marks as the server reads them from a capture's body. Only finite numbers under known names are kept. */
export function parseReadingMarks(raw: unknown): ReadingMarks | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const sent = raw as Record<string, unknown>;
  const count = (value: unknown): number | null => {
    const number = finite(value);
    return number !== null && Number.isInteger(number) && number >= 0 && number <= KEPT_RAW_READINGS ? number : null;
  };
  const marks: ReadingMarks = {
    accuracy: finite(sent.accuracy),
    altitude: finite(sent.altitude),
    altitudeAccuracy: finite(sent.altitudeAccuracy),
    heading: finite(sent.heading),
    speed: finite(sent.speed),
    readings: count(sent.readings),
    points: count(sent.points),
  };
  return Object.values(marks).some((value) => value !== null) ? marks : null;
}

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
