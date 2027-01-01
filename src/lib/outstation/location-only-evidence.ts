/**
 * The trip that owes NO PHOTO: a District Manager's "No ticket" trip (owner, 1 Jan 2027).
 *
 * WHY. A No-ticket trip has no car and no ticket, so there is nothing to photograph: yet the form
 * demanded an arrival photo and then a departure photo, and even asked for "one live photo of the car".
 * B-119 told the owner so, and the proof was already on file: 11 of the 15 claims whose photos showed
 * only cloth or a plain colour were No-ticket trips. Asked what such a trip should ask for instead, the
 * owner picked "Location twice, no photo": his location on arrival, and again at least 3 hours later
 * before he leaves, so the length of the stay is still proven. He had already made the photos optional on
 * a Medical Rep's No-ticket expense (27 Dec 2026, medical-rep-manual-expense.ts).
 *
 * WHAT CHANGES, AND WHAT DOES NOT. Only the picture goes. Both records stay, each with its time and its
 * GPS position, and every rule that reads them stays: the second one is at least 3 hours after the first
 * (dm-expense-rules.ts), inside the trip's last Cairo day, and refused without a position
 * (departure-photo-location.ts). Fuel and Ticket trips keep both photos, for every role.
 *
 * HOW IT IS STORED. In the same two columns as the photos' own metadata, with `source: "location_only"`
 * and no image path. That value is written by the server alone: a client may only ever claim
 * `live_camera` or `upload` (app/api/outstation/request-body.ts), and validateLiveArrivalEvidence refuses
 * any other source. So `tripEvidenceOnFile` may trust it, and a claim HR later re-types to Ticket keeps
 * the record it was filed with instead of being asked for a photo of a trip that is over.
 *
 * 🔴 `tripEvidenceOnFile` is the ONE answer to "is the arrival / departure on file?". Never read an image
 * path for that again: a location-only claim has none, and would be held out of payroll for ever.
 *
 * Pure and client-safe: the claim form, the portal cards and the server read the same answers.
 */
import { usablePosition } from "@/lib/outstation/captured-coordinates";
import { isDistrictManagerRole } from "@/lib/outstation/dm-expense-rules";
import type { OutstationCarEvidenceMetadata } from "@/lib/outstation/types";

export const LOCATION_ONLY_SOURCE = "location_only" as const;

/**
 * How rough the second location may be before the approver is asked to look. The same line his
 * double-visit confirmations are held to (dm-work-allowance-server.ts). Flagged, never refused: a poor
 * GPS fix may not strand an honest claim (departure-evidence.ts, owner 2026-08-04).
 */
export const LOCATION_ONLY_ROUGH_METERS = 500;

export function isLocationOnlyTrip(trip: {
  employeeRole: string | null | undefined;
  transportationType: string | null | undefined;
}): boolean {
  return (
    isDistrictManagerRole(trip.employeeRole) &&
    String(trip.transportationType ?? "").trim().toLowerCase() === "no_ticket"
  );
}

/** True for a stored record that is a location with no photo, and that really holds a place and a time. */
export function isLocationOnlyRecord(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  const record = metadata as {
    capturedAt?: unknown;
    capturedLatitude?: unknown;
    capturedLongitude?: unknown;
    source?: unknown;
  };
  return (
    record.source === LOCATION_ONLY_SOURCE &&
    typeof record.capturedAt === "string" &&
    !Number.isNaN(Date.parse(record.capturedAt)) &&
    usablePosition(
      record.capturedLatitude as number | null | undefined,
      record.capturedLongitude as number | null | undefined,
    ) !== null
  );
}

export type TripEvidenceInput = {
  carEvidenceImagePath?: string | null;
  carEvidenceMetadata?: unknown;
  departureEvidenceImagePath?: string | null;
  departureEvidenceMetadata?: unknown;
  employeeRole: string | null | undefined;
  transportationType: string | null | undefined;
};

/**
 * What the payroll gate asks of a trip: is the arrival on file, is the departure on file, and is this a
 * trip that owes locations instead of photos (which changes only the words). A photo always counts, on
 * every trip: a claim filed before this rule, or by a phone still holding the old page, carries one.
 */
export function tripEvidenceOnFile(trip: TripEvidenceInput): {
  hasArrivalPhoto: boolean;
  hasDeparturePhoto: boolean;
  locationOnly: boolean;
} {
  return {
    hasArrivalPhoto: Boolean(trip.carEvidenceImagePath) || isLocationOnlyRecord(trip.carEvidenceMetadata),
    hasDeparturePhoto: Boolean(trip.departureEvidenceImagePath) || isLocationOnlyRecord(trip.departureEvidenceMetadata),
    locationOnly: isLocationOnlyTrip(trip),
  };
}

// ── The words, where a photo's would be wrong ────────────────────────────────────────────────────

/** The second press with no position. "required" makes the route answer 400, as the photo's refusal does. */
export const SECOND_LOCATION_REQUIRED_MESSAGE =
  "Your location is required, and this device did not report one. Turn on location for Phoenix, then press Record my location again.";

/** The second press after the trip's last Cairo day ("must be" makes the route answer 400). */
export function secondLocationWindowClosedMessage(tripEndDate: string | null | undefined): string {
  const lastDay = String(tripEndDate ?? "").slice(0, 10);
  return (
    `Your second location must be recorded while the trip is open, and it closed at the end of ${lastDay}. ` +
    "HR can release the claim with a reason."
  );
}

/** The one sentence that stands where a photo would be, for the employee and for his approver. */
export const LOCATION_ONLY_NO_PHOTO_NOTE = "Location recorded. A No ticket trip owes no photo.";

/** The approver's sentence on a claim HR re-typed to Fuel or Ticket: its locations stand, and no photo was ever taken. */
export const LOCATION_ONLY_RETYPED_NOTE = "Only a location is on file, no photo: this claim was filed as No ticket.";

// ── The records ──────────────────────────────────────────────────────────────────────────────────

/**
 * The arrival record of a location-only claim: the position captured on the form's Destination step, which
 * is where he stood when he filed the claim. Nothing new is asked of him for it.
 */
export function arrivalLocationRecord(capture: {
  capturedAt: string;
  capturedLatitude: number;
  capturedLongitude: number;
  employeeHrId: string;
  locationLabel: string | null;
}): OutstationCarEvidenceMetadata {
  return {
    capturedAt: capture.capturedAt,
    capturedLatitude: capture.capturedLatitude,
    capturedLocationLabel: capture.locationLabel,
    capturedLongitude: capture.capturedLongitude,
    employeeHrId: capture.employeeHrId,
    requestDraftId: null,
    requestId: null,
    source: LOCATION_ONLY_SOURCE,
  };
}
