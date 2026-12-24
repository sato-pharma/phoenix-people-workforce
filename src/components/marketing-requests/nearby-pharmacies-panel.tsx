"use client";

import { useEffect, useState } from "react";
import { Check, MapPin, Plus, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { LoadingSpinner } from "@/components/ui/loading-state";
import {
  nearbyPharmaciesNotice,
  type NearbyPharmaciesPayload,
  type NearbyPharmacy,
  PHARMACY_SEARCH_MIN,
  type PharmacySearchPayload,
  searchVenuesOnFile,
  type VenueOnFile,
} from "@/lib/marketing-requests/nearby-pharmacies";
import { formatDistance } from "@/lib/phoenix-crm/geo";

type Answer = NearbyPharmaciesPayload | "failed" | null;
type SearchAnswer = PharmacySearchPayload | "failed" | null;

/** He is still typing for this long after a key: one search a word, not one a letter. */
const TYPING_MS = 350;

async function readPharmacies<T extends { pharmacies: NearbyPharmacy[] }>(params: Record<string, string>, signal: AbortSignal): Promise<T | "failed"> {
  const response = await fetch(`/api/marketing-requests/nearby-pharmacies?${new URLSearchParams(params).toString()}`, { cache: "no-store", signal });
  const payload = await response.json();
  return response.ok && Array.isArray(payload?.pharmacies) ? (payload as T) : "failed";
}

/**
 * Customer Validation: the pharmacies of the doctor just picked. The ones Customer potential holds for him (owner,
 * 24 Dec 2026) and the ones within 2,000 m (2026-12-15), and any other by its name or its code. One tap puts one on
 * the form. The caller gives it a `key` per doctor, so a new pick starts clean. A doctor typed by hand has no list to
 * show, only the search.
 */
export function NearbyPharmaciesPanel({
  areaSeatId,
  crmCustomerId,
  distributorName,
  isOnForm,
  mayAttach,
  onAdd,
  onFileIdOf,
  venuesOnFile,
}: {
  areaSeatId: string;
  /** Null for a doctor typed by hand. */
  crmCustomerId: string | null;
  distributorName: (distributorId: number) => string | null;
  isOnForm: (pharmacy: NearbyPharmacy) => boolean;
  /** False for a pharmacy on file the form's own list does not hold yet, so it could not show it. */
  mayAttach: (pharmacy: NearbyPharmacy) => boolean;
  onAdd: (pharmacy: NearbyPharmacy) => void;
  /** The record a pharmacy already has in Marketing, or "". */
  onFileIdOf: (pharmacy: NearbyPharmacy) => string;
  venuesOnFile: readonly VenueOnFile[];
}) {
  const [answer, setAnswer] = useState<Answer>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ answer: SearchAnswer; query: string }>({ answer: null, query: "" });

  useEffect(() => {
    if (!crmCustomerId) return;
    const controller = new AbortController();
    void readPharmacies<NearbyPharmaciesPayload>({ area: areaSeatId, doctor: crmCustomerId }, controller.signal)
      .catch((): "failed" => "failed")
      .then((next) => {
        if (!controller.signal.aborted) setAnswer(next);
      });
    return () => controller.abort();
  }, [areaSeatId, attempt, crmCustomerId]);

  const typed = query.trim();
  const isSearching = typed.length >= PHARMACY_SEARCH_MIN;

  useEffect(() => {
    if (!isSearching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void readPharmacies<PharmacySearchPayload>({ area: areaSeatId, q: typed, ...(crmCustomerId ? { doctor: crmCustomerId } : {}) }, controller.signal)
        .catch((): "failed" => "failed")
        .then((next) => {
          if (!controller.signal.aborted) setFound({ answer: next, query: typed });
        });
    }, TYPING_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [areaSeatId, attempt, crmCustomerId, isSearching, typed]);

  const searched = found.query === typed ? found.answer : null;
  const onFile = isSearching ? searchVenuesOnFile(venuesOnFile, typed) : [];
  const onFileIds = new Set(onFile.map((pharmacy) => pharmacy.id));
  const suggested = answer && answer !== "failed" ? answer.pharmacies.filter(mayAttach) : [];
  const pharmacies = isSearching
    ? [...onFile, ...(searched && searched !== "failed" ? searched.pharmacies.filter((pharmacy) => !onFileIds.has(onFileIdOf(pharmacy))) : [])]
    : suggested;
  const isLoading = isSearching ? searched === null : crmCustomerId !== null && answer === null;
  const notice = isSearching
    ? searched === "failed"
      ? { mayRetry: true, text: "The search did not answer. Try again, or add the pharmacy below." }
      : searched && pharmacies.length === 0
        ? { mayRetry: false, text: "No pharmacy found by that name or code. Check the spelling, or add it below." }
        : searched && searched.hasMore
          ? { mayRetry: false, text: "More pharmacies carry this name. Write more of it to see them." }
          : null
    : answer === "failed"
      ? { mayRetry: true, text: "The pharmacies of this doctor could not load. You can still search for one, or add it below." }
      : answer && nearbyPharmaciesNotice(answer, suggested.length);

  return (
    <section aria-busy={isLoading} className="min-w-0 border border-slate-200 bg-white" data-testid="nearby-pharmacies">
      <p className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-phx-md font-bold text-slate-800">
        <MapPin aria-hidden className="h-4 w-4 shrink-0 text-orange-600" />
        <span className="min-w-0 break-words">
          {crmCustomerId ? "Pharmacies for this doctor" : "Find a pharmacy"}
          {crmCustomerId && suggested.length > 0 ? ` (${suggested.length})` : ""}
        </span>
      </p>
      <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <Search aria-hidden className="h-4 w-4 shrink-0 text-slate-400" />
        <Input
          aria-label="Search by pharmacy name or code"
          autoComplete="off"
          className="min-w-0 flex-1 text-phx-md"
          dir="auto"
          maxLength={80}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by pharmacy name or code"
          type="search"
          value={query}
        />
      </div>
      {isLoading ? (
        <p className="flex items-center gap-2 px-3 py-3 text-phx-sm font-semibold text-slate-600" role="status">
          <LoadingSpinner />
          {isSearching ? "Searching" : "Reading this doctor's pharmacies"}
        </p>
      ) : null}
      {notice?.mayRetry ? (
        <div className="flex flex-col gap-2 border-b border-slate-200 px-3 py-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-phx-sm font-semibold text-amber-800">{notice.text}</p>
          <button
            className="min-h-10 shrink-0 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
            onClick={() => {
              if (isSearching) setFound({ answer: null, query: "" });
              else setAnswer(null);
              setAttempt((current) => current + 1);
            }}
            type="button"
          >
            Try again
          </button>
        </div>
      ) : null}
      {pharmacies.length > 0 ? (
        <ul className="max-h-[27rem] overflow-y-auto overscroll-contain">
          {pharmacies.map((pharmacy) => (
            <PharmacyRow
              distributorName={distributorName}
              isAdded={isOnForm(pharmacy)}
              isAround={!isSearching}
              key={`${pharmacy.source}:${pharmacy.id}`}
              onAdd={() => onAdd(pharmacy)}
              pharmacy={pharmacy}
            />
          ))}
        </ul>
      ) : null}
      {notice && !notice.mayRetry ? (
        <p className="border-t border-slate-200 px-3 py-3 text-phx-sm font-semibold text-slate-600 first:border-t-0">{notice.text}</p>
      ) : null}
    </section>
  );
}

function PharmacyRow({
  distributorName,
  isAdded,
  isAround,
  onAdd,
  pharmacy,
}: {
  distributorName: (distributorId: number) => string | null;
  isAdded: boolean;
  /** From the doctor's own list: one with no distance to tell is still near him. A search's may be anywhere. */
  isAround: boolean;
  onAdd: () => void;
  pharmacy: NearbyPharmacy;
}) {
  const facts = [
    pharmacy.isLinked ? "Already linked to this doctor" : null,
    pharmacy.metres === null ? (isAround ? "Nearby" : null) : formatDistance(pharmacy.metres),
    ...pharmacy.codes.map((line) => {
      const distributor = distributorName(line.distributorId);
      return distributor ? `${distributor} ${line.code}` : null;
    }),
  ].filter(Boolean);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <p className="break-words text-left text-phx-md font-bold text-slate-900">
          <bdi>{pharmacy.name}</bdi>
        </p>
        {pharmacy.address ? (
          <p className="mt-0.5 break-words text-left text-phx-sm font-medium text-slate-500">
            <bdi>{pharmacy.address}</bdi>
          </p>
        ) : null}
        <p className="mt-0.5 break-words text-phx-sm font-semibold text-slate-600">
          {facts.join(" · ")}
          {facts.length > 0 ? " · " : ""}
          <span className={`font-bold ${pharmacy.validated ? "text-emerald-700" : "text-amber-700"}`}>{pharmacy.standing}</span>
        </p>
      </div>
      {isAdded ? (
        <span className="inline-flex min-h-10 items-center gap-1.5 px-2 text-phx-sm font-bold text-emerald-700 sm:min-h-8">
          <Check aria-hidden className="h-4 w-4 shrink-0" />
          Added
        </span>
      ) : pharmacy.isTooFar ? null : (
        <button
          aria-label={`Add ${pharmacy.name}`}
          className="inline-flex min-h-10 items-center gap-1.5 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
          onClick={onAdd}
          type="button"
        >
          <Plus aria-hidden className="h-4 w-4 shrink-0" />
          Add
        </button>
      )}
    </li>
  );
}
