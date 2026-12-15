"use client";

import { useEffect, useState } from "react";
import { Check, MapPin, Plus } from "lucide-react";

import { LoadingSpinner } from "@/components/ui/loading-state";
import {
  NEARBY_PHARMACIES_SHOWN,
  nearbyPharmaciesNotice,
  type NearbyPharmaciesPayload,
  type NearbyPharmacy,
} from "@/lib/marketing-requests/nearby-pharmacies";
import { formatDistance } from "@/lib/phoenix-crm/geo";

type Answer = NearbyPharmaciesPayload | "failed" | null;

/**
 * Customer Validation: the pharmacies within 2,000 m of the doctor just picked (owner, 2026-12-15). One
 * tap puts one on the form. The caller gives it a `key` per doctor, so a new pick starts clean.
 */
export function NearbyPharmaciesPanel({
  areaSeatId,
  crmCustomerId,
  distributorName,
  isOnForm,
  mayAttach,
  onAdd,
}: {
  areaSeatId: string;
  crmCustomerId: string;
  distributorName: (distributorId: number) => string | null;
  isOnForm: (pharmacy: NearbyPharmacy) => boolean;
  /** False for a pharmacy on file the form's own list does not hold yet, so it could not show it. */
  mayAttach: (pharmacy: NearbyPharmacy) => boolean;
  onAdd: (pharmacy: NearbyPharmacy) => void;
}) {
  const [answer, setAnswer] = useState<Answer>(null);
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const params = new URLSearchParams({ area: areaSeatId, doctor: crmCustomerId });
        const response = await fetch(`/api/marketing-requests/nearby-pharmacies?${params.toString()}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = await response.json();
        if (controller.signal.aborted) return;
        setAnswer(response.ok && Array.isArray(payload?.pharmacies) ? (payload as NearbyPharmaciesPayload) : "failed");
      } catch {
        if (!controller.signal.aborted) setAnswer("failed");
      }
    })();
    return () => controller.abort();
  }, [areaSeatId, attempt, crmCustomerId]);

  const pharmacies = answer && answer !== "failed" ? answer.pharmacies.filter(mayAttach) : [];
  const notice = answer === "failed"
    ? { mayRetry: true, text: "The nearby pharmacies could not load. You can still add one below." }
    : answer && nearbyPharmaciesNotice(answer, pharmacies.length);
  const shown = showAll ? pharmacies : pharmacies.slice(0, NEARBY_PHARMACIES_SHOWN);

  return (
    <section aria-busy={answer === null} className="min-w-0 border border-slate-200 bg-white" data-testid="nearby-pharmacies">
      <p className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-phx-md font-bold text-slate-800">
        <MapPin aria-hidden className="h-4 w-4 shrink-0 text-orange-600" />
        <span className="min-w-0 break-words">
          Pharmacies within 2 km{pharmacies.length > 0 ? ` (${pharmacies.length})` : ""}
        </span>
      </p>
      {answer === null ? (
        <p className="flex items-center gap-2 px-3 py-3 text-phx-sm font-semibold text-slate-600" role="status">
          <LoadingSpinner />
          Looking around this doctor
        </p>
      ) : null}
      {notice?.mayRetry ? (
        <div className="flex flex-col gap-2 border-b border-slate-200 px-3 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-phx-sm font-semibold text-amber-800">{notice.text}</p>
          <button
            className="min-h-10 shrink-0 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
            onClick={() => {
              setAnswer(null);
              setAttempt((current) => current + 1);
            }}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : notice ? (
        <p className="px-3 py-3 text-phx-sm font-semibold text-slate-600">{notice.text}</p>
      ) : null}
      {pharmacies.length > 0 ? (
        <>
          <ul>
            {shown.map((pharmacy) => {
              const added = isOnForm(pharmacy);
              const codes = pharmacy.codes.flatMap((line) => {
                const distributor = distributorName(line.distributorId);
                return distributor ? [`${distributor} ${line.code}`] : [];
              });
              return (
                <li
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-b-0"
                  key={`${pharmacy.source}:${pharmacy.id}`}
                >
                  <div className="min-w-0">
                    <p className="break-words text-left text-phx-md font-bold text-slate-900">
                      <bdi>{pharmacy.name}</bdi>
                    </p>
                    <p className="mt-0.5 break-words text-phx-sm font-semibold text-slate-600">
                      {[`${pharmacy.approximate ? "About " : ""}${formatDistance(pharmacy.metres)}`, ...codes].join(" · ")}
                      {" · "}
                      <span className={`font-bold ${pharmacy.validated ? "text-emerald-700" : "text-amber-700"}`}>{pharmacy.standing}</span>
                    </p>
                  </div>
                  {added ? (
                    <span className="inline-flex min-h-10 items-center gap-1.5 px-2 text-phx-sm font-bold text-emerald-700 sm:min-h-8">
                      <Check aria-hidden className="h-4 w-4 shrink-0" />
                      Added
                    </span>
                  ) : (
                    <button
                      aria-label={`Add ${pharmacy.name}`}
                      className="inline-flex min-h-10 items-center gap-1.5 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
                      onClick={() => onAdd(pharmacy)}
                      type="button"
                    >
                      <Plus aria-hidden className="h-4 w-4 shrink-0" />
                      Add
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {pharmacies.length > shown.length ? (
            <button
              className="min-h-10 w-full border-t border-slate-200 bg-white px-3 py-2 text-phx-sm font-bold text-orange-700 hover:bg-orange-50"
              onClick={() => setShowAll(true)}
              type="button"
            >
              Show all {pharmacies.length}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
