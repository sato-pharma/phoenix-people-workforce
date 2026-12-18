"use client";

import { useEffect, useState } from "react";

import { phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { ZoomablePhoto } from "@/components/ui/zoomable-photo";
import type { MarketingCustomerPhoto } from "@/lib/marketing-requests/customer-photo-service";
import { cairoDateTime } from "@/lib/marketing-requests/request-report-columns";

type PhotoState = { customerId: string; photo: MarketingCustomerPhoto | null; unavailable: boolean };

/**
 * The customer's signboard, under the name the requester picked and again on the request he sent
 * (owner, 15 Dec 2026: "in marketing request must appear the signboard photo of customer").
 *
 * The answer is kept WITH the customer it is for, so a slow photo can never appear under the next
 * customer he picks.
 */
export function MarketingCustomerPhotoBlock({
  customerId,
  customerName,
}: {
  customerId: string;
  customerName: string | null;
}) {
  const [state, setState] = useState<PhotoState | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!customerId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `/api/marketing-requests/customer-photo?customerId=${encodeURIComponent(customerId)}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = (await response.json()) as { photo?: MarketingCustomerPhoto | null };
        setState({ customerId, photo: payload.photo ?? null, unavailable: !response.ok });
      } catch {
        if (!controller.signal.aborted) setState({ customerId, photo: null, unavailable: true });
      }
    })();
    return () => controller.abort();
  }, [attempt, customerId]);

  if (!customerId) return null;
  const name = customerName || "the customer";
  const current = state?.customerId === customerId ? state : null;

  if (!current) {
    return <p className="text-phx-sm font-medium text-slate-500">Loading the signboard photo of {name}…</p>;
  }
  if (!current.photo) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-3 py-2 text-phx-sm font-medium text-slate-600">
        <p>
          {current.unavailable
            ? "The signboard photo could not be loaded."
            : "No signboard photo is on file for this customer."}
        </p>
        {current.unavailable ? (
          <button
            className={phxButtonGhostClassName}
            onClick={() => {
              setState(null);
              setAttempt((value) => value + 1);
            }}
            type="button"
          >
            Try again
          </button>
        ) : null}
      </div>
    );
  }
  const { capturedAt, label, url } = current.photo;
  const takenAt = cairoDateTime(capturedAt);
  return (
    <figure className="border border-slate-200 bg-white sm:flex">
      <ZoomablePhoto
        alt={`Signboard of ${name}`}
        caption={`${label} · ${name}`}
        className="h-56 w-full bg-slate-50 object-contain sm:w-auto sm:min-w-40 sm:max-w-[60%] sm:shrink-0"
        src={url}
      />
      <figcaption className="min-w-0 border-t border-slate-200 px-3 py-2 sm:flex sm:flex-col sm:justify-center sm:border-l sm:border-t-0 sm:px-4">
        <p className="text-phx-sm font-bold text-slate-800">
          Signboard of <bdi>{name}</bdi>
        </p>
        <p className="mt-0.5 text-phx-xs font-semibold text-slate-600">
          {label}
          {takenAt ? ` · ${takenAt}` : ""}
        </p>
        <p className="mt-0.5 text-phx-xs font-medium text-slate-500">Tap the photo to open it full size.</p>
      </figcaption>
    </figure>
  );
}
