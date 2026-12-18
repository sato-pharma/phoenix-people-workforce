"use client";

import { MapPinned } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { TA_CAPS_CLASS, TaChip, TaCouldNotLoad, TaEmpty, TaPanel } from "@/components/hr/talent-acquisition/panel";
import type {
  GoogleInfoWindowHandle,
  GoogleLatLngBoundsHandle,
  GoogleMapHandle,
  GoogleMapsApi,
  GoogleMarkerHandle,
} from "@/lib/google-maps/browser";
import { onGoogleMapsAuthFailure } from "@/lib/google-maps/google-map-loader";
import { loadTerritoryMapEngine } from "@/lib/maps/territory-map-engine";
import type { HiringMapArea, HiringMapView } from "@/lib/territory-management/hiring-map";

/**
 * WHERE TO HIRE — Talent Acquisition's hiring map (owner, 17 Dec 2026: "make the territory management use
 * google maps and add it to the talent acquisition", answered "Both"). Every area with an empty seat is ONE
 * square marker on Google Maps carrying its count; a tap lists the seats. The same areas are written out
 * under the map, so nothing is only on the map and nothing waits for it: the page draws first and this
 * panel fetches its own data (the landing never waits for a card).
 *
 * The map is Territory Management's engine (`loadTerritoryMapEngine`): Google first, the free map if Google
 * cannot draw. An area none of whose bricks is pinned yet is listed and said in words, never drawn at a guess.
 */

const SQUARE_PIN = "M -11 -11 L 11 -11 L 11 11 L -11 11 z";
const PHOENIX_ORANGE = "#F05A1A";
const TERRITORY_HREF = "/hr/sales/territory-management";

type MapsNamespace = GoogleMapsApi & {
  InfoWindow: new () => GoogleInfoWindowHandle;
  LatLngBounds: new () => GoogleLatLngBoundsHandle;
  Map: new (element: HTMLDivElement, options: Record<string, unknown>) => GoogleMapHandle;
  Marker: new (options: Record<string, unknown>) => GoogleMarkerHandle;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

function seatLine(seat: HiringMapArea["seats"][number]): string {
  return [seat.lineName, seat.title].filter(Boolean).join(" · ");
}

function popupHtml(area: HiringMapArea): string {
  const seats = area.seats
    .map(
      (seat) =>
        `<li style="margin-top:4px">${escapeHtml(seatLine(seat))}${
          seat.managerName ? `<div style="color:#64748b;font-size:11px">Reports to ${escapeHtml(seat.managerName)}</div>` : ""
        }${seat.offerOut ? `<div style="color:#b45309;font-size:11px;font-weight:700">Offer out</div>` : ""}</li>`,
    )
    .join("");
  return `<div style="font-family:inherit;max-width:260px">
    <div style="font-weight:800;font-size:13px;color:#0f172a">${escapeHtml(area.areaName)}</div>
    <div style="font-size:11px;color:#64748b">${escapeHtml(area.regionName ?? "")}</div>
    <div style="margin-top:6px;font-weight:800;color:${PHOENIX_ORANGE};font-size:12px">${area.seats.length} open seat${area.seats.length === 1 ? "" : "s"}</div>
    <ul style="margin:2px 0 0;padding-left:16px;font-size:12px;color:#0f172a">${seats}</ul>
  </div>`;
}

export function TaHiringMap({ browserKey }: { browserKey: string | null }) {
  const [view, setView] = useState<HiringMapView | null>(null);
  const [failed, setFailed] = useState(false);
  const [maps, setMaps] = useState<MapsNamespace | null>(null);
  const [preferGoogle, setPreferGoogle] = useState(true);
  const [mapFailed, setMapFailed] = useState(false);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<GoogleMapHandle | null>(null);
  const markers = useRef<GoogleMarkerHandle[]>([]);
  const info = useRef<GoogleInfoWindowHandle | null>(null);

  // ── the seats ──
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/territory-management/hiring-map", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        return (await response.json()) as HiringMapView;
      })
      .then((next) => {
        if (!cancelled) setView(next);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── the map engine: Google first, the free map behind it ──
  useEffect(() => {
    if (maps) return;
    let cancelled = false;
    void loadTerritoryMapEngine(browserKey, { preferGoogle })
      .then(({ api }) => {
        if (cancelled) return;
        if (!api.Map || !api.Marker || !api.LatLngBounds || !api.InfoWindow) throw new Error("map surface missing");
        setMaps(api as MapsNamespace);
      })
      .catch(() => {
        if (!cancelled) setMapFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [browserKey, maps, preferGoogle]);

  // Google refused the key after drawing: let its map go and draw the free one in the same box.
  useEffect(
    () =>
      onGoogleMapsAuthFailure(() => {
        for (const marker of markers.current) marker.setMap?.(null);
        markers.current = [];
        info.current = null;
        mapInstance.current = null;
        mapRef.current?.replaceChildren();
        setPreferGoogle(false);
        setMaps(null);
      }),
    [],
  );

  // ── draw ──
  useEffect(() => {
    if (!maps || !mapRef.current || !view) return;
    if (!mapInstance.current) {
      mapInstance.current = new maps.Map(mapRef.current, {
        center: { lat: 26.8, lng: 30.8 },
        mapTypeControl: true,
        streetViewControl: false,
        zoom: 6,
      });
    }
    const map = mapInstance.current;
    for (const marker of markers.current) marker.setMap?.(null);
    markers.current = [];
    info.current ??= new maps.InfoWindow();
    const popup = info.current;

    const bounds = new maps.LatLngBounds();
    let drawn = 0;
    for (const area of view.areas) {
      if (!area.centre) continue;
      const marker = new maps.Marker({
        icon: {
          fillColor: PHOENIX_ORANGE,
          fillOpacity: 1,
          path: SQUARE_PIN,
          scale: 1,
          strokeColor: "#ffffff",
          strokeWeight: 2,
        },
        label: { color: "#ffffff", fontSize: "12px", fontWeight: "800", text: String(area.seats.length) },
        map,
        position: area.centre,
        title: `${area.areaName} · ${area.seats.length} open seat${area.seats.length === 1 ? "" : "s"}`,
        zIndex: area.seats.length,
      });
      marker.addListener?.("click", () => {
        popup.setContent(popupHtml(area));
        popup.open({ anchor: marker, map });
      });
      markers.current.push(marker);
      bounds.extend(area.centre);
      drawn += 1;
    }
    if (drawn > 0) map.fitBounds(bounds, 48);
  }, [maps, view]);

  // Let go of the map when the page goes: a browser keeps only so many drawings at once.
  useEffect(() => {
    return () => {
      for (const marker of markers.current) marker.setMap?.(null);
      mapInstance.current?.release?.();
    };
  }, []);

  return (
    <div className="px-5 pb-6 pt-5">
      <TaPanel
        count={view ? view.openSeats : null}
        href={TERRITORY_HREF}
        hrefLabel="Territory Management"
        icon={MapPinned}
        id="ta-hiring-map"
        title="Where to hire"
      >
        {failed ? (
          <TaCouldNotLoad what="the open seats" />
        ) : view && view.openSeats === 0 ? (
          <TaEmpty icon={MapPinned} line="Every seat on the organogram is filled." title="No open seats" />
        ) : (
          <>
            {/* Tall on a wide screen (owner, 2026-12-17): Google fits the markers at a whole zoom step, and Alexandria to
                Luxor needs about 600px of height to open one step closer, on the Delta, instead of the whole region. */}
            <div className="relative h-[420px] w-full border-b border-slate-200/70 sm:h-[520px] lg:h-[min(640px,72vh)]">
              <div className="h-full w-full" ref={mapRef} />
              {mapFailed ? (
                <p className="absolute inset-0 flex items-center justify-center bg-white px-4 text-center text-[12px] font-semibold text-slate-500">
                  The map could not be drawn. The open seats are listed below.
                </p>
              ) : null}
            </div>
            {view ? (
              <div className="divide-y divide-slate-100">
                {view.areas.map((area) => (
                  <div className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4" key={area.areaCode}>
                    <div className="min-w-0">
                      <p className="break-words text-[13px] font-bold text-slate-900">{area.areaName}</p>
                      <p className="break-words text-[11px] font-semibold text-slate-500">
                        {[area.regionName, area.centre ? null : "No pinned brick yet, so not on the map"].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <ul className="min-w-0 space-y-1">
                      {area.seats.map((seat) => (
                        <li className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-slate-700" key={seat.seatId}>
                          <span className="break-words font-semibold text-slate-900">{seatLine(seat)}</span>
                          {seat.managerName ? <span className="break-words text-slate-500">Reports to {seat.managerName}</span> : null}
                          {seat.offerOut ? <TaChip tone="amber">Offer out</TaChip> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {view.seatsWithoutArea > 0 ? (
                  <p className={`px-4 py-3 ${TA_CAPS_CLASS} text-slate-500`}>
                    {view.seatsWithoutArea} more open seat{view.seatsWithoutArea === 1 ? "" : "s"} belong to no area (regional, national and Head Office) and are in the Vacancies Report
                  </p>
                ) : null}
              </div>
            ) : (
              <p className={`px-4 py-3 ${TA_CAPS_CLASS} text-slate-400`}>Reading the open seats</p>
            )}
          </>
        )}
      </TaPanel>
    </div>
  );
}
