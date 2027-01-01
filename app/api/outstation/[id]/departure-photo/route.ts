import { NextResponse } from "next/server";
import { z } from "zod";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { readAccuracyInput } from "@/lib/geo/coordinate-input";
import { readDeparturePhotoPosition } from "@/lib/outstation/departure-evidence";
import { captureOutstationDeparturePhoto } from "@/lib/outstation/service";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { OutstationPhotoRefusedError, photoRefusalCode } from "@/lib/outstation/blank-frame";
import { odometerRefusedTriesOf } from "@/lib/outstation/odometer-scan-rules";
import { parseJsonBody } from "@/lib/http/request-body";
import { parseOutstationRequestId } from "@/lib/outstation/request-id";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The DEPARTURE photo — the second live capture every outstation request must carry (owner
 * request 2026-08-04). Posted by the employee before he leaves the destination.
 *
 * Ownership is enforced in the SERVICE, not here: `captureOutstationDeparturePhoto` checks that
 * the caller is the submitting employee or an outstation admin. The permission check below only
 * establishes that the caller may touch the outstation module at all.
 */
/** A GPS coordinate as a number, or as text; readDeparturePhotoPosition reads both, and null is no fix. */
const departureCoordinateField = z.union([z.number(), z.string()]).nullable().optional();

/**
 * What the departure-photo card sends (departure-photo-card.tsx): the stamped JPEG as a data URL — never capped
 * here, the service judges its size — and the position it was taken at. The location card
 * (departure-location-card.tsx) sends the position and how exact it is, and no photo: a District Manager's
 * No-ticket trip owes none (owner, 1 Jan 2027). WHICH trip may come without one is the service's call.
 */
const DeparturePhotoBodySchema = z.object({
  accuracyMeters: departureCoordinateField,
  imageDataUrl: z.string().nullable().optional(),
  latitude: departureCoordinateField,
  locationLabel: z.string().nullable().optional(),
  longitude: departureCoordinateField,
  /** Departure photos this card already had refused for their odometer: from 1 the photo is kept (owner, 2026-11-25). */
  odometerRefusedTries: z.union([z.number(), z.string()]).nullable().optional(),
});

function departurePhotoStatus(error: unknown) {
  if (isForbiddenError(error)) return 403;
  // A blank frame, or a car photo whose odometer cannot be read (owner, 2026-11-23): take it again.
  if (error instanceof OutstationPhotoRefusedError) return 400;
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  // Already captured: the request is not in a state that accepts another photo. 409 rather than
  // 400 so a double-tap on a slow connection is distinguishable from a bad payload.
  if (message.includes("already been captured")) return 409;
  if (
    message.includes("required") ||
    message.includes("invalid") ||
    message.includes("must be") ||
    message.includes("too large") ||
    message.includes("empty") ||
    message.includes("not available") ||
    message.includes("missing") ||
    message.includes("captured inside the app")
  ) {
    return 400;
  }
  return 500;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "outstation", "create");

    const { id: rawId } = await params;
    const id = parseOutstationRequestId(rawId);
    if (id === null) {
      return NextResponse.json(
        { error: "invalid_outstation_id", message: "Request id is invalid." },
        { status: 400 },
      );
    }

    const parsedBody = await parseJsonBody(request, DeparturePhotoBodySchema);
    if (!parsedBody.ok) {
      return NextResponse.json({ error: "invalid_request_body", message: parsedBody.message }, { status: 400 });
    }
    const body = parsedBody.data;
    // Empty on a location-only trip. Any other trip without its photo is refused in the service, which
    // knows the trip; its message carries "required", so the status map above answers 400.
    const imageDataUrl = String(body.imageDataUrl ?? "") || null;

    // Read here, judged in the service: a photo with no position is refused there (owner ruling,
    // 2026-09-18, departure-photo-location.ts), and its message carries "required", so the status
    // map above answers 400. A far or inaccurate position is still accepted and only flagged. Never
    // `Number(body.latitude)` here: `Number(null)` is 0, which stored a no-fix photo at 0,0.
    const { latitude, longitude } = readDeparturePhotoPosition(body);

    const result = await captureOutstationDeparturePhoto(access, {
      accuracyMeters: readAccuracyInput(body.accuracyMeters),
      imageDataUrl,
      latitude,
      locationLabel: typeof body.locationLabel === "string" ? body.locationLabel : null,
      longitude,
      odometerRefusedTries: odometerRefusedTriesOf(body.odometerRefusedTries),
      requestId: id,
    });

    return NextResponse.json({
      gateStatus: result.gateStatus,
      review: result.review,
      success: true,
    });
  } catch (error) {
    const message = clientSafeErrorMessage(error, "Unable to save your departure photo or location.");
    return NextResponse.json(
      {
        error: isForbiddenError(error) ? "forbidden" : (photoRefusalCode(error) ?? "outstation_departure_photo_failed"),
        message,
      },
      { status: departurePhotoStatus(error) },
    );
  }
}
