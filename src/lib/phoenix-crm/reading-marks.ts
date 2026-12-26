/**
 * Phoenix CRM — what a phone says beside its position: altitude, heading, speed, and how many different points it
 * gave. Pure: no I/O, no clock, no browser.
 *
 * WHY. On 25 and 26 Dec 2026 the owner had the fake-location apps tried on a phone, one by one, and what each hands
 * Chrome was read. Four of them write figures no receiver gives (`fakeAppOf`, in fake-location-rules.ts), and are
 * refused on the first try:
 *
 *   FakeTraveler 2.3.2           altitude exactly 3, heading exactly 1, speed exactly 0.01, whatever the place
 *   Fake GPS 5.8.2, 5.9.1, 5.10  error exactly 1, altitude exactly 65, heading exactly 0, speed 0 or none
 *   GPS Emulator 3.01            BOTH coordinates are 32-bit figures; a browser's own are 64-bit
 *   Fake GPS Location Professional 1.93   one single point over many readings, about 100 m up, while it says it moves
 *
 * Since the evening of 26 Dec 2026 more are, some twenty in all: by name where an app's own code fixes its figures, and by one
 * sign that names none, a point that never moves beside figures nobody measured (`isMadeUp`). The table of apps is in
 * docs/phoenix-crm-fake-location.md, "The apps of his list".
 *
 * 🔴 THE REST ARE NOT A SIGN. Fake GPS Location (Lexa), GPS JoyStick, Location Joystick and Mock Locations move their point a
 * little, as a phone does. Their figures are stored beside every visit
 * (`phoenix_crm_visit_capture_provenance.reading_marks`) so that honest phones can be counted first, and the next
 * sign written on the count. Never on a guess.
 *
 * 🔴 SILENT. Nothing here is shown to the rep or can cost him a save by being missing: null is NOT ASKED.
 * 🔴 THIS FILE IS SENT TO HIS PHONE. It only carries the figures; what they mean is judged on the server, and no name of
 * an app or word for a sign is written in its code (tests/phoenix-crm-blind-half.test.ts).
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
