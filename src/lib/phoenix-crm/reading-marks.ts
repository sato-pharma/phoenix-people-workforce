/**
 * Phoenix CRM — what a phone says beside its position: altitude, heading, speed, and how many different points it
 * gave. Pure: no I/O, no clock, no browser.
 *
 * WHY. On 25 Dec 2026 the owner had three fake-location apps tried on a phone, and every visit saved. The position
 * and its accuracy could not tell them apart from an honest phone: two claimed 3 m and one 3.9 m, and 3 m is the
 * figure Chrome gives most often on honest phones. The other figures did differ, and the page never sent them:
 *
 *   FakeTraveler 2.3.2      altitude exactly 3, heading exactly 1, speed exactly 0.01, whatever the place
 *   GeoJoystick 0.1.5       the altitude its user typed, heading 0 and speed 0 while still
 *   Mock Location 0.2.3     the altitude in its file, no heading, speed 0
 *
 * 🔴 ONLY THE FIRST IS A REFUSAL (`carriesFakeAppMarks`): three constants together that no receiver gives. The other
 * two are what a phone lying on a desk may also say, and nobody has measured that yet. They are stored beside
 * every visit (`phoenix_crm_visit_capture_provenance.reading_marks`) so that honest phones can be counted first,
 * and a second sign written on the count. Never on a guess.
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

/** FakeTraveler's 0.01 as a phone stores it: a 32-bit figure, handed to the page as 0.009999999776482582. */
const FAKE_TRAVELER_SPEED = Math.fround(0.01);

/** The three constants FakeTraveler puts on every position it makes up. All three, exactly, or nothing. */
export function carriesFakeAppMarks(marks: ReadingMarks | null | undefined): boolean {
  if (!marks) return false;
  return marks.altitude === 3 && marks.heading === 1 && marks.speed !== null && Math.fround(marks.speed) === FAKE_TRAVELER_SPEED;
}
