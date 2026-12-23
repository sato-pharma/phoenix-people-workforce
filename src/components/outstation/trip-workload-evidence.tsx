"use client";

import { AlertTriangle, ChevronRight, Loader2, MapPin } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { FieldWorkforceRouteMap } from "@/components/field-workforce-compliance/field-workforce-route-map";
import { EvidenceTable } from "@/components/outstation/evidence-table";
import { Badge } from "@/components/ui/badge";
import {
  formatPharmacyFigure,
  pharmacyFigureText,
  pharmacyRecordingOf,
  pharmacyTileFigure,
  type VisitCountSplit,
} from "@/lib/crm/visit-count-buckets";
import { isWorkedTripDay } from "@/lib/crm/trip-day-meetings";
import { humanizeCode } from "@/lib/format/code-label";
import { readFailureMessage } from "@/lib/http/connection-words";
import { formatDateValue, formatNumberValue } from "@/lib/i18n/format";
import { type HiddenBorrowedCheckins, routeTripDay } from "@/lib/outstation/route-checkins";
import { resolveWorkloadFreshness } from "@/lib/outstation/workload-freshness";
import { cn } from "@/lib/utils";

export type WorkloadVisitDetail = {
  ampm: string | null;
  contact: string | null;
  customer: string | null;
  /** "campaign" is the payload's word for an UNPLANNED visit; the card prints "Unplanned" / "Planned". */
  kind: string;
  /** On a "meeting" row: "Meeting", "Training" or "Conference" (trip-day-meetings.ts). Optional so a payload
   * from a server built before it still renders "Meeting". */
  meetingLabel?: string | null;
  /** On a partner visit, the rep who logged it — resigned or not (visit-workload.ts). Optional so a
   * payload from a server built before it still renders the bare "double". */
  repName?: string | null;
  /** "agent" · "partner" (a double visit a rep logged) · "own" (a manager's single visit he logged himself). */
  role: string;
  submittedAt: string | null;
};

export type WorkloadCheckinDetail = {
  address: string | null;
  at: string | null;
  contact: string | null;
  contactCrmId?: number | null;
  lat: number | null;
  lon: number | null;
  /** The nearest Phoenix brick, its area and region, and how far (visit-workload.ts). */
  place?: { area: string | null; brick: string | null; km: number; region: string | null };
  /** Saved taps this one stop stands for — set by routeTripDay, absent on the raw payload. */
  taps?: number;
  via: string | null;
  /** A borrowed check-in at a place the person was not visited with (visit-workload.ts). */
  withoutPerson?: boolean;
};

export type WorkloadEvidenceDay = {
  am: number;
  campaign: number;
  checkins: WorkloadCheckinDetail[];
  date: string;
  /** Set by routeTripDay: the rep's check-ins that day at places the person was not visited with. */
  hiddenCheckins?: HiddenBorrowedCheckins[];
  /** The traveller's own recorded meetings that day — never a visit, but the day's work
   * (trip-day-meetings.ts). Optional so a payload from a server built before it still renders. */
  meetings?: number;
  other: number;
  /** Set by routeTripDay: own visits that day when none of them has a GPS check-in. */
  ownVisitsWithoutGps?: number;
  /** THE AM · PM · PHARMACIES GOLDEN RULE: never inside `am`/`pm`. Optional only so a payload from
   * a server built before the split still renders (it reads 0 there). */
  pharmacies?: number;
  /** Of the day's visits, how many are Phoenix CRM's own — it logs no pharmacy visit. */
  phoenix?: number;
  pm: number;
  regular: number;
  total: number;
  visits: WorkloadVisitDetail[];
};

/**
 * Live evidence as the golden-rule split (src/lib/crm/visit-count-buckets.ts): a trip or day logged in
 * Phoenix CRM, which records no pharmacy visit, reads "not recorded in Phoenix" — never 0. The declared
 * figure keeps its own wording ("not counted separately"); the freshness check reads the counts as before.
 */
function evidenceSplit(am: number, pm: number, pharmacies: number | undefined, phoenix: number | undefined): VisitCountSplit {
  return { am, pm, pharmacies: pharmacies ?? 0, ...(phoenix ? { phoenix } : {}) };
}

export type TripWorkloadEvidence = {
  amWorkload: number;
  /** The trip's UNPLANNED visits (the payload keeps the old key). */
  campaignVisits: number;
  dateBreakdown: WorkloadEvidenceDay[];
  idleDates: string[];
  matchStatus: string;
  matchedDates: string[];
  /** A manager's own single visits on the trip, inside every figure above. Absent when unread. */
  managerOwnVisits?: number;
  /** Trip days with a recorded meeting (trip-day-meetings.ts). */
  meetingDays?: number;
  otherVisits: number;
  pharmacyWorkload?: number;
  /** Of the trip's visits, how many are Phoenix CRM's own — display only, see evidenceSplit. */
  phoenixWorkload?: number;
  pmWorkload: number;
  regularVisits: number;
  sourceLabel: string;
};

// "unmapped" means the rep has no CRM identity mapping — no visit evidence exists either way,
// so it must read as a warning, never a neutral badge.
const statusTone: Record<string, "success" | "warning" | "danger" | "neutral"> = {
  matched: "success",
  no_activity: "danger",
  partial: "warning",
  unmapped: "warning",
};

function fmt(value: number) {
  return formatNumberValue(Number.isFinite(value) ? value : 0);
}

// CRM timestamps are already Africa/Cairo — extract HH:MM from the raw string with NO tz shift.
export function formatClock(value: string | null) {
  const match = /[T ](\d{2}:\d{2})/.exec(String(value ?? ""));
  return match ? match[1] : "—";
}

/**
 * How a trip day is laid out on Expense Approvals (owner, 2026-11-07: "another view … same concept
 * as field activity but the data up and the map down, so I have 2 views"). "map-first" is the day
 * map with its visits and check-ins under it; "data-first" is the Field Activity order — the day's
 * facts, then its visits and check-ins, the map at the foot.
 */
export type DayOrder = "data-first" | "map-first";

/** Google Maps at a GPS point, in a new tab. */
export function mapsHref(lat: number, lon: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lon}`)}`;
}

function hasPoint(lat: number | null | undefined, lon: number | null | undefined): lat is number {
  return typeof lat === "number" && typeof lon === "number" && Number.isFinite(lat) && Number.isFinite(lon);
}

/**
 * A doctor's or a place's name that opens its GPS point on Google Maps (owner, 2026-11-07: "make the
 * dr name clickable to location"); plain words when it has no position, so nothing pretends to a pin.
 */
export function PlaceLink({ children, lat, lon }: { children: ReactNode; lat: number | null | undefined; lon: number | null | undefined }) {
  if (!hasPoint(lat, lon)) return <bdi className="font-semibold text-slate-900">{children}</bdi>;
  return (
    <a
      className="font-semibold text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-orange-700 hover:decoration-orange-500"
      data-place-link
      href={mapsHref(lat, lon as number)}
      rel="noreferrer"
      target="_blank"
      title="Open this place on Google Maps"
    >
      <bdi>{children}</bdi>
      <MapPin aria-hidden className="ml-0.5 inline h-3 w-3 align-[-2px] text-orange-500" />
    </a>
  );
}

/** "29.31036, 30.85894" on its own line, opening the point on Google Maps. */
export function CoordinatesLink({ lat, lon }: { lat: number; lon: number }) {
  return (
    <a
      className="block w-fit tabular-nums text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-orange-700 hover:decoration-orange-500"
      href={mapsHref(lat, lon)}
      rel="noreferrer"
      target="_blank"
      title="Open this point on Google Maps"
    >
      {lat.toFixed(5)}, {lon.toFixed(5)}
    </a>
  );
}

/**
 * "BRICK إطسا · AREA Fayoum · REGION Giza" — the nearest Phoenix brick to the GPS point (owner,
 * 2026-11-07: "show me brick area and region"). An area that only repeats its region is said once,
 * and a brick more than 10 km away says so, never passing as the place itself.
 */
export function BrickLine({ place }: { place: WorkloadCheckinDetail["place"] }) {
  if (!place) return null;
  const parts = [
    ["Brick", place.brick],
    ["Area", place.area !== place.region ? place.area : null],
    ["Region", place.region],
  ].filter((part): part is [string, string] => Boolean(part[1]));
  if (parts.length === 0) return null;
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-phx-sm" data-brick-line>
      {parts.map(([label, value]) => (
        <span key={label}>
          <span className="font-black uppercase tracking-[0.12em] text-slate-400">{label}</span>{" "}
          <bdi className="font-semibold text-slate-700" dir="auto">
            {value}
          </bdi>
        </span>
      ))}
      {place.km > 10 ? <span className="font-semibold text-amber-700">nearest brick {fmt(place.km)} km away</span> : null}
    </span>
  );
}

/** A name as the visit and the check-in both spell it, to pair a visit with its check-in. */
function placeKey(value: string | null | undefined): string | null {
  const key = String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return key || null;
}

/**
 * A day's visits and check-ins, every one printed: the visit's kind, who was visited, the partner
 * on a double, AM or PM and the time the rep SAVED it; the check-in's number (the same number its
 * pin wears on the map), who or where, how it was logged and the time of the check-in itself.
 * Shared by the folded row and the always-open block below, so the two cannot drift.
 */
function DayDetail({
  checkins,
  firstCheckinNumber,
  hiddenCheckins = [],
  ownVisitsWithoutGps = 0,
  visits,
}: {
  /** The day's ROUTE (routeTripDay): repeat taps folded, borrowed stops only where shared. */
  checkins: WorkloadCheckinDetail[];
  /** Trip-wide numbering when the whole trip is on one map; 1 for a day on its own. */
  firstCheckinNumber: number;
  hiddenCheckins?: HiddenBorrowedCheckins[];
  /** Said only where the caller passes it — an approver's screen, which reads every source of GPS. */
  ownVisitsWithoutGps?: number;
  visits: WorkloadVisitDetail[];
}) {
  // A visit carries no GPS of its own; its check-in at the same place does, so the visit's name opens
  // that point and prints its brick — the first positioned check-in under the same name that day.
  const checkinByPlace = new Map<string, WorkloadCheckinDetail>();
  for (const checkin of checkins) {
    const key = placeKey(checkin.contact);
    if (key && hasPoint(checkin.lat, checkin.lon) && !checkinByPlace.has(key)) checkinByPlace.set(key, checkin);
  }
  return (
    // `[&>*]:min-w-0`: below `md` this is one column, and a grid item defaults to
    // `min-width: auto`, so the longest visit line would size the column (measured 283 vs 436).
    // Each list is a zebra table (owner, 2026-11-07: "tidy this part by putting in a zebra table,
    // premium polish"): the time is a column of its own, read down, and its header names the clock,
    // so no row repeats "Saved visit time" or "Check-in time".
    <div className="grid gap-3 md:grid-cols-2 [&>*]:min-w-0" data-day-detail>
      <div>
        {visits.length === 0 ? (
          <>
            <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Visits</p>
            <p className="mt-1 text-xs text-slate-400">No visits saved</p>
          </>
        ) : (
          <EvidenceTable
            columns={[
              { label: "Type", role: "badge", width: "5.5rem" },
              { label: "Visited", role: "body", width: null },
              // Each timing says what it IS: when the rep SAVED the CRM record is a different clock
              // from the check-in on site.
              { hint: "When the visit was saved in the CRM, not the check-in on site", label: "Saved", role: "time", width: "4.25rem" },
            ]}
            rows={visits.map((visit, index) => {
              const atPlace = checkinByPlace.get(placeKey(visit.contact) ?? "") ?? null;
              return {
                badge: (
                  <span
                    className={cn(
                      "inline-block px-1 py-0.5 text-phx-xs font-bold uppercase",
                      visit.kind === "campaign"
                        ? "bg-violet-100 text-violet-700"
                        : visit.kind === "meeting"
                          ? "bg-slate-200 text-slate-700"
                          : "bg-sky-100 text-sky-700",
                    )}
                  >
                    {visit.kind === "campaign" ? "Unplanned" : visit.kind === "meeting" ? (visit.meetingLabel ?? "Meeting") : "Planned"}
                  </span>
                ),
                body: (
                  <>
                    <PlaceLink lat={atPlace?.lat} lon={atPlace?.lon}>
                      {visit.contact || visit.customer || "—"}
                    </PlaceLink>
                    {visit.contact && visit.customer && visit.customer !== visit.contact ? (
                      <span className="text-slate-400">
                        {" · "}
                        <bdi>{visit.customer}</bdi>
                      </span>
                    ) : null}
                    {/* The CUSTOMER's list (AM = pharmacy, hospital, contract; PM = doctors), never the
                        clock: "13:42 · AM" read as a morning visit at 13:42 (owner, 2026-11-07). */}
                    {visit.ampm ? (
                      <span className="ml-1.5 inline-block border border-slate-300 px-1 text-phx-xs font-bold uppercase text-slate-500">
                        {visitListLabel(visit.ampm)}
                      </span>
                    ) : null}
                    <span className="text-slate-500">
                      {visit.role === "partner" ? (
                        visit.repName ? (
                          <>
                            {" · double with "}
                            <span className="font-semibold text-slate-900">{visit.repName}</span>
                          </>
                        ) : (
                          " · double"
                        )
                      ) : visit.role === "own" ? (
                        " · own visit"
                      ) : null}
                    </span>
                    <BrickLine place={atPlace?.place} />
                  </>
                ),
                key: String(index),
                time: <span title={visit.kind === "meeting" ? "Saved meeting time" : "Saved visit time"}>{formatClock(visit.submittedAt)}</span>,
              };
            })}
            title={
              <>
                Visits <span className="tabular-nums text-slate-400">· {fmt(visits.length)}</span>
              </>
            }
          />
        )}
      </div>
      <div>
        {checkins.length === 0 ? (
          <>
            <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Check-ins</p>
            <p className="mt-1 text-xs text-slate-400">No GPS check-ins</p>
          </>
        ) : (
          <EvidenceTable
            columns={[
              { hint: "The number its pin wears on the map", label: "Pin", role: "badge", width: "2.75rem" },
              { label: "Place", role: "body", width: null },
              { hint: "The time of the GPS check-in itself", label: "Check-in", role: "time", width: "5.25rem" },
            ]}
            rows={checkins.map((checkin, index) => ({
              badge: (
                <span className="inline-flex h-4 min-w-4 items-center justify-center bg-orange-500 px-1 tabular-nums text-phx-xs font-black text-white">
                  {firstCheckinNumber + index}
                </span>
              ),
              body: (
                <>
                  <PlaceLink lat={checkin.lat} lon={checkin.lon}>
                    {checkin.contact ||
                      checkin.address ||
                      (checkin.lat != null && checkin.lon != null
                        ? `${checkin.lat.toFixed(4)}, ${checkin.lon.toFixed(4)}`
                        : "—")}
                  </PlaceLink>
                  {checkin.contact && checkin.address ? (
                    <span className="block text-slate-500">
                      <bdi>{checkin.address}</bdi>
                    </span>
                  ) : null}
                  <BrickLine place={checkin.place} />
                  {checkin.via || (checkin.taps ?? 1) > 1 ? (
                    <span className="block text-slate-400">
                      {checkin.via ? <>via {checkin.via}</> : null}
                      {checkin.via && (checkin.taps ?? 1) > 1 ? " · " : null}
                      {(checkin.taps ?? 1) > 1 ? <>×{fmt(checkin.taps ?? 1)} taps</> : null}
                    </span>
                  ) : null}
                </>
              ),
              key: String(index),
              time: <span>{formatClock(checkin.at)}</span>,
            }))}
            title={
              <>
                Check-ins <span className="tabular-nums text-slate-400">· {fmt(checkins.length)}</span>
              </>
            }
          />
        )}
        {ownVisitsWithoutGps > 0 ? (
          <p className="mt-1.5 text-xs text-slate-500">
            {fmt(ownVisitsWithoutGps)} of the employee&apos;s own {ownVisitsWithoutGps === 1 ? "visit has" : "visits have"} no GPS check-in
          </p>
        ) : null}
        {hiddenCheckins.map((hidden) => (
          <p className="mt-1.5 text-xs text-slate-500" key={hidden.via}>
            {fmt(hidden.count)} more {hidden.count === 1 ? "check-in" : "check-ins"} by {hidden.via} that day{" "}
            {hidden.count === 1 ? "was on a visit" : "were on visits"} without this employee, so{" "}
            {hidden.count === 1 ? "it is" : "they are"} not part of this trip&apos;s route
          </p>
        ))}
      </div>
    </div>
  );
}

/** A visit's AM/PM tag is the customer's LIST in the old CRM, so it is printed as one. */
function visitListLabel(ampm: string) {
  const value = ampm.trim();
  if (/^am$/i.test(value)) return "AM list";
  if (/^pm$/i.test(value)) return "PM list";
  return `${value} list`;
}

// Memoize the mapped check-ins so FieldWorkforceRouteMap gets a stable `checkins` reference. Passing
// a fresh array every render churned its map-creation effect and left the Google Map at its bare
// wrapper (blank tiles). `day.checkins` is stable workload state, so this settles the map.
function TripDayRouteMap({ checkins }: { checkins: WorkloadCheckinDetail[] }) {
  const mapped = useMemo(
    () =>
      checkins.map((checkin, index) => ({
        address: checkin.address,
        checkDate: checkin.at ?? "",
        contactName: checkin.via ? `${checkin.contact ?? "Check-in"} (via ${checkin.via})` : checkin.contact,
        id: index,
        lat: checkin.lat,
        lon: checkin.lon,
      })),
    [checkins],
  );
  return <FieldWorkforceRouteMap checkins={mapped} route={null} />;
}

/**
 * One trip day: its figures and verdict on the row, its visits, check-ins and route map behind a
 * click. The map mounts only once the day is opened — a Google map per day, all drawn at once, was
 * most of what made a long trip unreadable.
 */
function TripDayRow({
  day,
  dayCount,
  dayNumber,
  pharmacyText,
}: {
  day: WorkloadEvidenceDay;
  dayCount: number;
  dayNumber: number;
  pharmacyText: string;
}) {
  const [opened, setOpened] = useState(false);
  const visits = day.visits ?? [];
  const checkins = day.checkins ?? [];
  const hasDetail = visits.length > 0 || checkins.length > 0;
  // A day whose only entry is a recorded meeting is worked, never idle (owner, 2026-11-07).
  const idle = !isWorkedTripDay(day);
  const meetingOnly = !idle && day.total === 0;

  const figures = (
    <span className="grid grid-cols-3 gap-x-3 tabular-nums text-xs text-slate-700 sm:flex sm:flex-wrap sm:gap-x-4">
      <span>
        <span className="text-phx-sm font-black uppercase tracking-wide text-slate-400">AM </span>
        {fmt(day.am)}
      </span>
      <span>
        <span className="text-phx-sm font-black uppercase tracking-wide text-slate-400">PM </span>
        {fmt(day.pm)}
      </span>
      <span className="break-words">
        <span className="text-phx-sm font-black uppercase tracking-wide text-slate-400">Pharmacies </span>
        {pharmacyText}
      </span>
      <span className="text-sky-700">
        <span className="text-phx-sm font-black uppercase tracking-wide text-slate-400">Planned </span>
        {fmt(day.regular)}
      </span>
      <span className="text-violet-700">
        <span className="text-phx-sm font-black uppercase tracking-wide text-slate-400">Unplanned </span>
        {fmt(day.campaign)}
      </span>
    </span>
  );

  const head = (
    <span className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:items-center">
      <span className="min-w-0">
        {dayCount > 1 ? (
          <span className="block text-phx-sm font-black uppercase tracking-wide text-slate-400">
            Day {fmt(dayNumber)} of {fmt(dayCount)}
          </span>
        ) : null}
        <span className="block text-xs font-bold text-slate-900">
          {formatDateValue(day.date, null, { weekday: "short" })}
        </span>
      </span>
      <span className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">{figures}</span>
      <span className="flex items-center gap-2 justify-self-end">
        {idle ? (
          <span className="whitespace-nowrap text-xs font-black text-rose-600">No activity</span>
        ) : meetingOnly ? (
          <span className="whitespace-nowrap text-xs font-bold text-slate-700">Meeting recorded</span>
        ) : (
          <span className="whitespace-nowrap text-xs font-bold text-emerald-700">{fmt(day.total)} field visits</span>
        )}
        {hasDetail ? (
          <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
        ) : null}
      </span>
    </span>
  );

  if (!hasDetail) {
    return <li className={cn("px-3 py-2.5", idle ? "bg-rose-50" : undefined)}>{head}</li>;
  }

  return (
    <li className={idle ? "bg-rose-50" : undefined}>
      <details className="group" onToggle={(event) => setOpened(event.currentTarget.open)}>
        <summary className="cursor-pointer list-none px-3 py-2.5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
          {head}
        </summary>
        <div className="space-y-3 border-t border-slate-100 bg-slate-50 px-3 py-3">
          <DayDetail checkins={checkins} firstCheckinNumber={1} hiddenCheckins={day.hiddenCheckins} visits={visits} />
          {opened && checkins.length > 0 ? (
            <div className="min-w-0">
              <p className="mb-1 text-phx-sm font-black uppercase tracking-wide text-slate-500">Route map</p>
              {/* overflow-hidden is load-bearing: Google Maps draws absolutely-positioned internals
                  wider than their box (measured at 375px: 247 vs 486), which pushed the page sideways. */}
              <div className="min-w-0 overflow-hidden">
                <TripDayRouteMap checkins={checkins} />
              </div>
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

/**
 * One trip day with nothing behind a click (owner, 2026-11-07: "any information or data you have
 * for the trip must be shown"). The day's figures on the first line, then every visit and every
 * check-in. No map here: the page that asks for this draws the WHOLE trip on one map above.
 */
function TripDayOpen({
  day,
  dayCount,
  dayNumber,
  firstCheckinNumber,
  map,
  order = "map-first",
  pharmacyText,
}: {
  day: WorkloadEvidenceDay;
  dayCount: number;
  dayNumber: number;
  firstCheckinNumber: number;
  /** The day's own map, drawn by the caller (Expense Approvals: one map for each trip day). */
  map?: ReactNode;
  order?: DayOrder;
  pharmacyText: string;
}) {
  const visits = day.visits ?? [];
  const checkins = day.checkins ?? [];
  const idle = !isWorkedTripDay(day);
  const meetingOnly = !idle && day.total === 0;
  return (
    <li className="border border-slate-200 bg-white">
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-4 gap-y-1.5 border-l-[3px] px-3 py-2.5",
          idle ? "border-l-rose-500 bg-rose-50" : meetingOnly ? "border-l-slate-400 bg-slate-50" : "border-l-emerald-500 bg-slate-50",
        )}
      >
        <span className="min-w-0">
          {dayCount > 1 ? (
            <span className="mr-2 text-phx-sm font-black uppercase tracking-wide text-slate-500">
              Day {fmt(dayNumber)} of {fmt(dayCount)}
            </span>
          ) : null}
          <span className="text-sm font-bold text-slate-900">{formatDateValue(day.date, null, { weekday: "short" })}</span>
        </span>
        {idle ? (
          <span className="whitespace-nowrap text-xs font-black text-rose-600">No field activity</span>
        ) : meetingOnly ? (
          <span className="whitespace-nowrap text-xs font-bold text-slate-700">Meeting recorded · no field visits</span>
        ) : (
          <span className="whitespace-nowrap text-xs font-bold text-emerald-700">{fmt(day.total)} field visits</span>
        )}
        <span className="grid grid-cols-3 gap-x-3 tabular-nums text-xs text-slate-700 sm:ml-auto sm:flex sm:flex-wrap sm:gap-x-4">
          <span>
            <span className="text-phx-sm font-black uppercase tracking-wide text-slate-500">AM </span>
            {fmt(day.am)}
          </span>
          <span>
            <span className="text-phx-sm font-black uppercase tracking-wide text-slate-500">PM </span>
            {fmt(day.pm)}
          </span>
          <span className="break-words">
            <span className="text-phx-sm font-black uppercase tracking-wide text-slate-500">Pharmacies </span>
            {pharmacyText}
          </span>
          <span className="text-sky-700">
            <span className="text-phx-sm font-black uppercase tracking-wide text-slate-500">Planned </span>
            {fmt(day.regular)}
          </span>
          <span className="text-violet-700">
            <span className="text-phx-sm font-black uppercase tracking-wide text-slate-500">Unplanned </span>
            {fmt(day.campaign)}
          </span>
        </span>
      </div>
      {/* Map first: the map, the day's visits and check-ins listed UNDER it (owner, 2026-11-07: "and
          every day's visits is listed under the map"). Data first: the day's facts and tables, the
          map at the foot — the Field Activity order (owner, same day: "the data up and the map down"). */}
      {order === "data-first" ? (
        <>
          <DayFacts checkins={checkins} visits={visits} />
          {dayTables(visits, checkins, day, firstCheckinNumber)}
          {map}
        </>
      ) : (
        <>
          {map}
          {dayTables(visits, checkins, day, firstCheckinNumber)}
        </>
      )}
    </li>
  );
}

function dayTables(visits: WorkloadVisitDetail[], checkins: WorkloadCheckinDetail[], day: WorkloadEvidenceDay, firstCheckinNumber: number) {
  if (visits.length === 0 && checkins.length === 0) return null;
  return (
    <div className="border-t border-slate-200 px-3 py-3">
      <DayDetail
        checkins={checkins}
        firstCheckinNumber={firstCheckinNumber}
        hiddenCheckins={day.hiddenCheckins}
        ownVisitsWithoutGps={day.ownVisitsWithoutGps}
        visits={visits}
      />
    </div>
  );
}

/** The earliest and latest of a day's clock readings, as "09:12 to 14:40" (one reading: just it). */
export function clockWindow(values: ReadonlyArray<string | null | undefined>): string | null {
  const instants = values
    .map((value) => (value ? { ms: Date.parse(value), value } : null))
    .filter((entry): entry is { ms: number; value: string } => entry !== null && Number.isFinite(entry.ms))
    .sort((a, b) => a.ms - b.ms);
  if (instants.length === 0) return null;
  const first = formatClock(instants[0].value);
  const last = formatClock(instants[instants.length - 1].value);
  return first === last ? first : `${first} to ${last}`;
}

/**
 * The day's facts as Field Activity prints them — a ruled grid of labelled figures above the tables,
 * each one only when there is something to say.
 */
function DayFacts({ checkins, visits }: { checkins: WorkloadCheckinDetail[]; visits: WorkloadVisitDetail[] }) {
  const gpsWindow = clockWindow(checkins.map((checkin) => checkin.at));
  const savedWindow = clockWindow(visits.map((visit) => visit.submittedAt));
  const located = checkins.filter((checkin) => hasPoint(checkin.lat, checkin.lon)).length;
  const bricks = new Set(checkins.map((checkin) => checkin.place?.brick).filter((brick): brick is string => Boolean(brick)));
  const facts: Array<[string, ReactNode]> = [
    ["Visits", fmt(visits.length)],
    ["Check-ins", located === checkins.length ? fmt(checkins.length) : `${fmt(checkins.length)} · ${fmt(located)} on the map`],
    ...(gpsWindow ? [["GPS window", gpsWindow] as [string, ReactNode]] : []),
    ...(savedWindow ? [["Visits saved", savedWindow] as [string, ReactNode]] : []),
    ...(bricks.size > 0 ? [["Bricks", <bdi dir="auto" key="bricks">{[...bricks].join(" · ")}</bdi>] as [string, ReactNode]] : []),
  ];
  return (
    <div className="grid grid-cols-2 border-t border-slate-200 lg:grid-cols-5" data-day-facts>
      {facts.map(([label, value]) => (
        <div className="min-w-0 border-b border-r border-slate-200 px-3 py-2 even:bg-slate-50 lg:even:bg-transparent" key={label}>
          <p className="text-phx-xs font-black uppercase tracking-[0.12em] text-slate-400">{label}</p>
          <p className="break-words text-sm font-bold tabular-nums text-slate-900">{value}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * Actual field-visit workload for one trip, read from the admin/CRM mirror
 * (`/api/outstation/visit-workload`) — every field visit where the rep is the primary agent OR
 * the double-visit partner, planned AND unplanned, with no departed-agent exclusion. Auto-loads
 * for the given rep + trip window so a focused decision panel needs no extra click.
 */
export function TripWorkloadEvidencePanel({
  alwaysOpen = false,
  dayOrder = "map-first",
  declaredAm,
  declaredPharmacies = null,
  declaredPm,
  hrId,
  onLoaded,
  renderDayMap,
  storedMatchedAt = null,
  storedMatchStatus = null,
  tripEndDate,
  tripStartDate,
}: {
  /**
   * Every day printed in full, folding nothing (Expense Approvals, 2026-11-07). Default false:
   * the request drawer keeps its folding rows, each with its own map when opened.
   */
  alwaysOpen?: boolean;
  /** With `alwaysOpen`: the map above each day's tables, or under them (DayOrder). */
  dayOrder?: DayOrder;
  declaredAm: number;
  /** The stored third figure. NULL = not counted separately: a request stamped before the
   * 2026-09-21 split (its pharmacies sit inside AM/PM), a hand-typed workload, or an import. */
  declaredPharmacies?: number | null;
  declaredPm: number;
  hrId: string | null;
  /** The live read, once it lands (null on a failure) — so the caller can pin the check-ins on its
   * own map and word its verdict. The fetch is this panel's; nothing is read twice. */
  onLoaded?: (data: TripWorkloadEvidence | null) => void;
  /**
   * With `alwaysOpen`, the map drawn at the foot of EACH day block — the caller owns it so it can
   * pin that day's photos and stops beside the check-ins (owner, 2026-11-07: "in a multiple day
   * trip separate each day from the other; if 3 days then I should have 3 maps"). The check-ins
   * are numbered across the trip; `firstCheckinNumber` is this day's first.
   */
  renderDayMap?: (day: WorkloadEvidenceDay, firstCheckinNumber: number) => ReactNode;
  /**
   * The verdict STAMPED on the request at submission, and when. Optional, so a caller with no
   * stored verdict (an imported expense) simply gets no staleness notice.
   *
   * This panel is the only place both sides exist at once: the stored verdict arrives as a prop,
   * the live read is fetched below. The request drawer prints the stored verdict as a plain fact
   * twenty lines above this panel, so when the two disagree it is this panel — the one holding
   * the evidence — that has to say so. Measurement: `@/lib/outstation/workload-freshness`.
   */
  storedMatchedAt?: string | null;
  storedMatchStatus?: string | null;
  tripEndDate: string;
  tripStartDate: string;
}) {
  const [state, setState] = useState<{
    status: "idle" | "loading" | "done" | "error";
    data?: TripWorkloadEvidence;
    error?: string;
    sessionExpired?: boolean;
  }>({ status: "idle" });
  // Each day as its ROUTE (route-checkins.ts): repeat taps folded, a borrowed route cut to the stops
  // shared with this person. Memoised on the payload so every day map keeps a stable reference.
  const routedDays = useMemo(() => (state.data?.dateBreakdown ?? []).map((day) => routeTripDay(day)), [state.data]);
  // The latest callback, read when the fetch lands — a new function identity on every render of
  // the caller must not re-run the fetch.
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });

  useEffect(() => {
    let cancelled = false;
    async function run() {
      // Yield once so the reset/loading setState lands after an await, not synchronously in the
      // effect body (react-hooks/set-state-in-effect).
      await Promise.resolve();
      if (cancelled) return;
      if (!hrId || !tripStartDate) {
        setState({ status: "idle" });
        onLoadedRef.current?.(null);
        return;
      }
      setState({ status: "loading" });
      try {
        const params = new URLSearchParams({
          employeeHrId: hrId,
          tripEndDate: tripEndDate || tripStartDate,
          tripStartDate,
        });
        const response = await fetch(`/api/outstation/visit-workload?${params.toString()}`, {
          headers: { accept: "application/json" },
        });
        const payload = await response.json();
        if (!response.ok || !payload?.success) {
          const error = new Error(payload?.message || `Request failed (${response.status})`);
          // Carried through so the UI can offer a sign-in instead of implying a permissions
          // problem — an expired session used to surface here as "you do not have access".
          (error as Error & { sessionExpired?: boolean }).sessionExpired =
            response.status === 401 || payload?.error === "session_expired";
          throw error;
        }
        if (!cancelled) {
          setState({ data: payload.data as TripWorkloadEvidence, status: "done" });
          onLoadedRef.current?.(payload.data as TripWorkloadEvidence);
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            error: readFailureMessage(error, "Workload lookup failed."),
            sessionExpired: Boolean((error as { sessionExpired?: boolean })?.sessionExpired),
            status: "error",
          });
          onLoadedRef.current?.(null);
        }
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [hrId, tripStartDate, tripEndDate]);

  if (!hrId) {
    return (
      <p className="flex items-center gap-2 text-xs font-medium text-rose-600">
        <AlertTriangle className="h-4 w-4 shrink-0" /> This trip is not linked to an employee, so its visits can&apos;t be verified.
      </p>
    );
  }
  if (state.status === "loading" || state.status === "idle") {
    return (
      <p className="flex items-center gap-2 text-xs text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading verified workload…
      </p>
    );
  }
  if (state.status === "error" || !state.data) {
    // An expired session is not a permissions problem, so it must not read like one — say what
    // actually happened and offer the one action that fixes it.
    if (state.sessionExpired) {
      return (
        <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-amber-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Your session has expired, so the workload evidence could not be loaded.
          <a className="font-bold underline hover:text-amber-900" href="/login">
            Sign in again
          </a>
        </p>
      );
    }
    return <p className="text-xs font-medium text-rose-600">Couldn&apos;t load workload evidence: {state.error}</p>;
  }

  const data = state.data;
  const actualPharmacies = data.pharmacyWorkload ?? 0;
  // A Phoenix CRM day logs no pharmacy visit: "Not recorded", never 0, and a day with both systems
  // names its figure "(iReports360 only)" — the Actual line says why (visit-count-buckets.ts).
  const pharmacyCellText = (day: WorkloadEvidenceDay) => {
    const split = evidenceSplit(day.am, day.pm, day.pharmacies, day.phoenix);
    return pharmacyRecordingOf(split) === "not-recorded"
      ? pharmacyTileFigure(split).value
      : pharmacyFigureText(split, { formatNumber: fmt });
  };
  // Totals across all three figures: a pharmacy visit is field work (owner, 2026-09-21). A request
  // stamped before the split has NULL here with its pharmacies inside AM/PM, so its total still
  // compares like for like with the live AM + PM + Pharmacies.
  const declaredTotal = declaredAm + declaredPm + (declaredPharmacies ?? 0);
  const actualTotal = data.amWorkload + data.pmWorkload + actualPharmacies;
  const mismatch = declaredTotal !== actualTotal;
  const idleDayCount = data.dateBreakdown.filter((day) => !isWorkedTripDay(day)).length;
  const tone = statusTone[data.matchStatus] ?? "neutral";
  // Both sides are in hand here — the stamped verdict as a prop, the live read just fetched — so
  // this is where a stored "no activity" that the CRM has since contradicted gets named.
  const freshness = resolveWorkloadFreshness({
    liveAmWorkload: data.amWorkload,
    liveMatchStatus: data.matchStatus,
    liveMeetingDays: data.meetingDays ?? 0,
    livePharmacyWorkload: actualPharmacies,
    livePmWorkload: data.pmWorkload,
    storedAmWorkload: declaredAm,
    storedMatchedAt,
    storedMatchStatus,
    storedPharmacyWorkload: declaredPharmacies,
    storedPmWorkload: declaredPm,
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-phx-xs font-black uppercase tracking-[0.14em] text-slate-500">Verified workload</span>
        <Badge className="rounded-none" variant={tone}>{humanizeCode(data.matchStatus)}</Badge>
        <span className="text-phx-xs text-slate-500">{data.sourceLabel}</span>
        {/* The one line a long trip needs first: how many of its days carry no field work. Counted
            from the same rows listed below, so the two can never disagree. */}
        {idleDayCount > 0 ? (
          <span className="text-phx-xs font-black text-rose-600">
            {data.dateBreakdown.length > 1
              ? `${fmt(idleDayCount)} of ${fmt(data.dateBreakdown.length)} days with no field activity`
              : "No field activity on this day"}
          </span>
        ) : null}
      </div>
      {freshness.verdict === "stale" && freshness.headline ? (
        <div className="flex items-start gap-2 border border-amber-300 bg-amber-50 p-3">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0">
            <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-amber-700">
              Stored verdict is out of date
            </p>
            <p className="mt-1 text-xs font-semibold leading-relaxed text-amber-900">{freshness.headline}</p>
          </div>
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="border border-phx-line bg-white p-3">
          <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Declared (sheet)</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-slate-900">
            AM {fmt(declaredAm)} · PM {fmt(declaredPm)} · Pharmacies{" "}
            {declaredPharmacies === null ? "not counted separately" : fmt(declaredPharmacies)}
          </p>
        </div>
        <div className={cn("border p-3", mismatch ? "border-rose-300 bg-rose-50" : "border-emerald-200 bg-emerald-50")}>
          <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Actual (evidence)</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-slate-900">
            AM {fmt(data.amWorkload)} · PM {fmt(data.pmWorkload)} ·{" "}
            {formatPharmacyFigure(evidenceSplit(data.amWorkload, data.pmWorkload, actualPharmacies, data.phoenixWorkload), { formatNumber: fmt })}
          </p>
          {mismatch ? (
            <p className="mt-0.5 text-phx-sm font-bold text-rose-600">
              ≠ declared ({fmt(actualTotal)} actual vs {fmt(declaredTotal)} declared)
            </p>
          ) : null}
        </div>
        <div className="border border-phx-line bg-white p-3">
          <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Visit type</p>
          <p className="mt-1 tabular-nums text-sm font-bold text-slate-900">
            Planned {fmt(data.regularVisits)} · Unplanned {fmt(data.campaignVisits)}
          </p>
          {/* A manager's visits count to him both ways (owner, 6 Nov 2026): with a rep, and on his own. */}
          {data.managerOwnVisits ? (
            <p className="mt-0.5 tabular-nums text-phx-sm font-bold text-slate-600">
              With a rep {fmt(data.regularVisits + data.campaignVisits - data.managerOwnVisits)} · Own visits{" "}
              {fmt(data.managerOwnVisits)}
            </p>
          ) : null}
        </div>
      </div>
      {/* DAY BY DAY (owner, 2026-11-06: "so confusing … specially when the trip is more than 1 day").
          This used to be a seven-column table, then — further down — a second, always-open list of
          the same days with every visit and every check-in. Now each trip day is ONE block: its
          figures and verdict in the row itself. In the request drawer its visits, check-ins and
          route sit behind a click and the map is only drawn for a day that is opened; on Expense
          Approvals (`alwaysOpen`) every day is open and the caller draws ONE MAP PER DAY under it
          (owner, 2026-11-07: "if 3 days then I should have 3 maps"). A list, not a table, so a
          phone gets the same rows with nothing scrolling sideways. */}
      {alwaysOpen ? (
        <ol className="space-y-2">
          {data.dateBreakdown.length === 0 ? (
            <li className="border border-phx-line bg-white px-3 py-6 text-center text-xs font-semibold text-slate-500">
              No days in range.
            </li>
          ) : (
            routedDays.map((day, index) => {
              // The check-ins are numbered across the whole trip, matching their pins on the map.
              const firstCheckinNumber =
                1 + routedDays.slice(0, index).reduce((sum, earlier) => sum + earlier.checkins.length, 0);
              return (
                <TripDayOpen
                  day={day}
                  dayCount={data.dateBreakdown.length}
                  dayNumber={index + 1}
                  firstCheckinNumber={firstCheckinNumber}
                  key={day.date}
                  map={renderDayMap?.(day, firstCheckinNumber)}
                  order={dayOrder}
                  pharmacyText={pharmacyCellText(day)}
                />
              );
            })
          )}
        </ol>
      ) : (
        <ol className="divide-y divide-slate-200 border border-phx-line bg-white">
          {data.dateBreakdown.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs font-semibold text-slate-500">No days in range.</li>
          ) : (
            routedDays.map((day, index) => (
              <TripDayRow
                day={day}
                dayCount={data.dateBreakdown.length}
                dayNumber={index + 1}
                key={day.date}
                pharmacyText={pharmacyCellText(day)}
              />
            ))
          )}
        </ol>
      )}
    </div>
  );
}
