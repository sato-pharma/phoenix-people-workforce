"use client";

import { CheckCircle2, Clock, Loader2, MapPin, TriangleAlert } from "lucide-react";
import { useCallback, useState } from "react";

import { reportRefusedTry, type DeparturePhotoPendingRequest } from "@/components/outstation/departure-photo-card";
import { resolveEvidenceLocationStamp } from "@/components/outstation/evidence-watermark";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { formatPhoenixLongDate } from "@/lib/i18n/format";
import { usablePosition } from "@/lib/outstation/captured-coordinates";
import {
  departureRefusalReasonFromBrowserErrorCode,
  type DepartureLocationRefusalReason,
} from "@/lib/outstation/departure-location-refusals";
import { cairoShortTime } from "@/lib/outstation/dm-expense-rules";
import { SECOND_LOCATION_REQUIRED_MESSAGE } from "@/lib/outstation/location-only-evidence";

type PressState =
  | { kind: "idle" }
  | { kind: "saving"; requestId: number }
  | { kind: "done"; message: string; requestId: number }
  | { kind: "error"; message: string; requestId: number };

/**
 * The second location of a District Manager's No-ticket trip (owner, 1 Jan 2027: "Location twice, no photo";
 * location-only-evidence.ts). One button and no camera: such a trip has no car and no ticket to photograph.
 *
 * It posts to the departure photo's own route, so every rule is the service's and the same one: his own
 * claim, the trip still open, at least 3 hours after the first location, a position reported. This card only
 * says them first. A position far from the first, or a rough one, is sent and flagged, never refused here.
 */
export function DepartureLocationCard({
  mode = "capture",
  onCaptured,
  requests,
}: {
  /** "retake" changes the words only: a second press is the same press, and the earlier one is kept. */
  mode?: "capture" | "retake";
  onCaptured?: (requestId: number) => void;
  requests: DeparturePhotoPendingRequest[];
}) {
  const isRetake = mode === "retake";
  const [state, setState] = useState<PressState>({ kind: "idle" });

  const record = useCallback(
    async (request: DeparturePhotoPendingRequest) => {
      setState({ kind: "saving", requestId: request.id });
      try {
        // The browser's own error code is the cause the approver reads for a refused try, as on the photo.
        const located = await new Promise<{
          position: GeolocationPosition | null;
          reason: DepartureLocationRefusalReason | null;
        }>((resolve) => {
          if (!navigator.geolocation) return resolve({ position: null, reason: "unsupported" });
          navigator.geolocation.getCurrentPosition(
            (value) => resolve({ position: value, reason: null }),
            (error) => resolve({ position: null, reason: departureRefusalReasonFromBrowserErrorCode(error.code) }),
            { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 },
          );
        });
        const fix = usablePosition(located.position?.coords.latitude, located.position?.coords.longitude);
        if (!fix) {
          await reportRefusedTry(request.id, located.reason ?? "position_unavailable");
          throw new Error(SECOND_LOCATION_REQUIRED_MESSAGE);
        }
        const accuracyMeters = located.position?.coords.accuracy ?? null;
        const place = await resolveEvidenceLocationStamp(
          "/api/outstation/reverse-geocode",
          fix.latitude,
          fix.longitude,
          accuracyMeters,
        );
        const response = await fetch(`/api/outstation/${request.id}/departure-photo`, {
          body: JSON.stringify({
            accuracyMeters,
            latitude: fix.latitude,
            locationLabel: place.label,
            longitude: fix.longitude,
          }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error(payload?.message || `Your location could not be saved (${response.status})`);
        setState({
          kind: "done",
          message: typeof payload?.review?.summary === "string" ? payload.review.summary : "Second location recorded.",
          requestId: request.id,
        });
        onCaptured?.(request.id);
      } catch (error) {
        setState({
          kind: "error",
          message: saveFailureMessage(error, "Your location could not be saved."),
          requestId: request.id,
        });
      }
    },
    [onCaptured],
  );

  if (requests.length === 0) return null;

  return (
    <section className="overflow-hidden border border-orange-200 bg-orange-50/60 p-4 sm:p-5" data-departure-location-card>
      <div className="flex items-center gap-2">
        <MapPin aria-hidden className="h-4 w-4 shrink-0 text-orange-600" />
        <span className="bg-orange-100 px-2 py-1 text-phx-sm font-bold uppercase tracking-wider text-orange-700">
          {isRetake ? "Record your location again" : "Second location needed"}
        </span>
      </div>
      <p className="mt-2 max-w-3xl text-phx-md leading-relaxed text-orange-900">
        {isRetake
          ? "Record it again while you are still at the destination. The earlier one is kept and stays visible to your approver."
          : `${requests.length === 1 ? "One expense request is" : `${requests.length} expense requests are`} waiting for your second location. Record it before you leave the destination. No photo is needed. The request does not reach payroll until it is recorded.`}
      </p>

      <div className="mt-4 space-y-3">
        {requests.map((request) => {
          const mine = state.kind !== "idle" && state.requestId === request.id ? state : null;
          const saving = mine?.kind === "saving";
          const open = !request.windowClosed && !request.opensAt;
          return (
            <div className="border border-orange-200 bg-white p-3 sm:p-4" key={request.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">{request.destination}</p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-500">
                    {formatPhoenixLongDate(request.tripStartDate)} – {formatPhoenixLongDate(request.tripEndDate)}
                  </p>
                </div>
                {open && mine?.kind !== "done" ? (
                  <button
                    className="inline-flex min-h-11 items-center gap-2 bg-orange-500 px-4 text-xs font-black text-white hover:bg-orange-600 disabled:opacity-60"
                    disabled={state.kind === "saving"}
                    onClick={() => void record(request)}
                    type="button"
                  >
                    {saving ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <MapPin aria-hidden className="h-4 w-4" />}
                    {saving ? "Recording…" : "Record my location"}
                  </button>
                ) : null}
              </div>

              {mine?.kind === "done" ? (
                <p aria-live="polite" className="mt-2 flex items-start gap-2 text-phx-md leading-relaxed text-emerald-700">
                  <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                  {mine.message}
                </p>
              ) : null}
              {mine?.kind === "error" ? (
                <p aria-live="polite" className="mt-2 flex items-start gap-2 text-phx-md leading-relaxed text-rose-700">
                  <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                  {mine.message}
                </p>
              ) : null}

              {request.windowClosed ? (
                <p className="mt-2 flex items-start gap-2 text-phx-md leading-relaxed text-slate-600" data-departure-window-closed>
                  <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                  The trip ended on {formatPhoenixLongDate(request.tripEndDate)}, so your second location can no longer be
                  recorded. HR will release this claim with a reason.
                </p>
              ) : request.opensAt ? (
                // The server set it only while the press is still closed, so the render never reads the clock.
                <p className="mt-2 flex items-start gap-2 text-phx-md leading-relaxed text-slate-600" data-departure-opens-at>
                  <Clock aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                  Record it at the end of the trip, from {cairoShortTime(Date.parse(request.opensAt))}. It must be at least 3
                  hours after your first location.
                </p>
              ) : !mine ? (
                <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500">
                  <Clock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Record it on the day the trip ends, at least 3 hours after your first location.
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
