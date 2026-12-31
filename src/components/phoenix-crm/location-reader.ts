"use client";

/**
 * Phoenix CRM — the page half of `location-reader-probe.ts`: keeps the readings this page was handed
 * and answers, at the moment a capture is sent, whether the browser's location reader is its own.
 *
 * Every Phoenix CRM reader calls `noteReading` from its success callback, and every capture body
 * spreads `locationReaderPayload()` beside its coordinates. Nothing here is shown, refused, awaited
 * or allowed to throw: a rep's save must never be lost because this had a bad day (Golden Rule #1).
 */

import { deviceInstallId } from "@/lib/phoenix-crm/device-install";
import { probeLocationReader, type LocationReaderAnswer } from "@/lib/phoenix-crm/location-reader-probe";
import { KEPT_RAW_READINGS, marksForPoint, rawReadingOf, type RawReading, type ReadingMarks } from "@/lib/phoenix-crm/reading-marks";

/** A handful is plenty: a made-up reading looks made-up every time, and this page may live all day. */
const KEPT_READINGS = 4;

const readings: unknown[] = [];

/** The same readings as plain numbers, for longer: a pin may be sent minutes after it was taken (reading-marks.ts). */
const rawReadings: RawReading[] = [];

/** Keep a reading the page was just handed, so its object type can be asked when a capture is sent. */
export function noteReading(position: unknown): void {
  try {
    readings.push(position);
    if (readings.length > KEPT_READINGS) readings.splice(0, readings.length - KEPT_READINGS);
    const raw = rawReadingOf(position);
    if (raw) rawReadings.push(raw);
    if (rawReadings.length > KEPT_RAW_READINGS) rawReadings.splice(0, rawReadings.length - KEPT_RAW_READINGS);
  } catch {
    // Never in the way of the reading itself.
  }
}

/**
 * What every capture body carries beside its coordinates: the answer under the names `parseCapturedFix` reads, and which
 * browser install sent it (device-install.ts), which until 26 Dec 2026 only the visit form said.
 */
export function locationReaderPayload(): LocationReaderAnswer & { deviceInstallId: string | null } {
  return { ...readerAnswer(), deviceInstallId: deviceInstallId() };
}

function readerAnswer(): LocationReaderAnswer {
  try {
    if (typeof window === "undefined") return { readerReplaced: null, readerFindings: [] };
    const scope = window as unknown as Record<string, unknown>;
    return probeLocationReader(
      {
        navigator: typeof navigator === "undefined" ? undefined : navigator,
        Geolocation: scope.Geolocation,
        GeolocationPosition: scope.GeolocationPosition,
        GeolocationCoordinates: scope.GeolocationCoordinates,
      },
      readings,
    );
  } catch {
    return { readerReplaced: null, readerFindings: [] };
  }
}

/** What the phone said beside the position being sent, or null when this page never read that point. */
export function readingMarksPayload(point: { lat: number; lon: number } | null): { readingMarks: ReadingMarks | null } {
  try {
    return { readingMarks: point ? marksForPoint(rawReadings, point) : null };
  } catch {
    return { readingMarks: null };
  }
}
