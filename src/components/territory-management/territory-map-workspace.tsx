"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";

import { Card } from "@/components/ui/card";
import { brickCorrectionHref } from "@/lib/sales/normalizer/brick-area";
import { BrickBordersStrip } from "@/components/territory-management/brick-borders-strip";
import { BuildingGrowthCard } from "@/components/territory-management/building-growth-card";
import { FairShareCard } from "@/components/territory-management/fair-share-card";
import { TerritoryPreviewLinksPanel } from "@/components/territory-management/preview-links-panel";
import {
  importGoogleLibrary,
  type GoogleLatLngBoundsHandle,
  type GoogleMapHandle,
  type GoogleMapsApi,
  type GoogleMarkerHandle,
  type GooglePolylineHandle,
  type MapHexLayerHandle,
} from "@/lib/google-maps/browser";
import { bidiIsolate } from "@/emails/bidi";
import { onGoogleMapsAuthFailure } from "@/lib/google-maps/google-map-loader";
import { loadTerritoryMapEngine } from "@/lib/maps/territory-map-engine";
import {
  MY_MAP_LAYERS,
  myMapPerListText,
} from "@/lib/phoenix-crm/my-map-rules";
import {
  EMPTY_HEXAGON_STROKE,
  GROWTH_HEXAGON_MIN,
  HEXAGON_COLOUR,
  HEXAGON_COLOUR_BY_LABEL,
  HEXAGON_OPEN_DATA_LEGEND,
  HEXAGON_OPEN_DATA_SOURCE,
  type HexagonColourBy,
  hexagonCustomerWord,
  hexagonFrame,
  hexagonLegend,
  hexagonMax,
  hexagonOpenChoices,
  hexagonPaint,
  hexagonsDrawn,
  hexagonValue,
  territoryHexagonPopupHtml,
  type TerritoryHexagonView,
} from "@/lib/territory-management/hexagon-rules";
import type {
  BrickSearchHit,
  ScopeOverviewLine,
  TerritoryArea,
  TerritoryFilters,
  TerritoryMap,
} from "@/lib/territory-management/service";
import {
  phxFieldClassName,
  phxSelectClassName,
} from "@/components/ui/form-tokens";
import { LoadingLine } from "@/components/ui/loading-line";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";

// One colour per selected area. Chosen to stay distinguishable against Google's roadmap and the street map's tiles.
const AREA_COLOURS = [
  "#ef4444", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7",
  "#ec4899", "#14b8a6", "#f97316", "#6366f1", "#84cc16",
];

type Props = {
  /**
   * Google's browser key, read on the server by getBrowserKey() and handed down — never imported into a
   * client component. This screen draws on Google Maps (owner, 17 Dec 2026, "Google on this screen
   * only"); with no key, or a key Google refuses, it draws on the free map instead of a blank box.
   */
  browserKey: string | null;
  /** Seeing and drawing brick borders: the Super Admin on the admin screen, and its route refuses anyone else. */
  canDrawBorders?: boolean;
  /** Pin editing is Super-Admin only — the server enforces it too, this just hides the affordance. */
  canEditPins: boolean;
  /** Whether this viewer can open the Database Mapping page a finding links to. Computed on the server. */
  canReviewBricks?: boolean;
  /**
   * The hexagon view (owner, 15 Dec 2026: "H3 hexagons … Admin only") — drawn only on the admin page; the
   * route refuses a portal-shell caller as well, so this only decides whether the switch is drawn.
   */
  canSeeHexagons?: boolean;
  /** Offer the fair-share suggestion: the Super Admin on the admin screen, and its route refuses anyone else. */
  canSuggestFairShare?: boolean;
  /** Publishing a passwordless preview link is Super-Admin only. Enforced server-side as well. */
  canPublishPreview: boolean;
  /**
   * Which shell this is rendered in, and therefore who owns the page title.
   *
   * `admin` — `app/(admin)/sales/territory-management/page.tsx` renders this workspace BARE, with no
   * shell around it, so the `<h1>` in the header below is the page's only title and must stay.
   *
   * `portal` — `app/employee-portals/territory-management/page.tsx` wraps it in
   * `EmployeePortalPageShell`, which already paints the navy command header carrying the title
   * `Territory Management` and the module sentence, so drawing the header here printed the same words
   * twice under two type scales (owner, 2026-09-30: "fix the duplicated header on territory
   * management too"). Same vocabulary as `KpisBoardView` and `FieldActivityView`, which solved this
   * before it.
   */
  chrome?: "admin" | "portal";
  filters: TerritoryFilters;
  initialError: string | null;
  /** Configured public origin, used to build a shareable link the recipient can actually open. */
  productionUrl: string;
};

/** How many findings show before the rest fold behind "Show the other N". */
const FINDINGS_SHOWN = 5;

/** A finding list that never drops an item: the first few open, every one of the rest one click away. */
function FindingList({ items }: { items: Array<{ href?: string; key: string; text: string }> }) {
  const shown = items.slice(0, FINDINGS_SHOWN);
  const folded = items.slice(FINDINGS_SHOWN);
  const row = (item: { href?: string; key: string; text: string }) => (
    <li key={item.key}>
      {item.text}
      {item.href ? (
        <>
          {" "}
          <Link className="font-bold text-phx-accent-press underline" href={item.href}>Review</Link>
        </>
      ) : null}
    </li>
  );
  return (
    <>
      <ul className="text-muted-foreground list-disc pl-5">
        {shown.map(row)}
      </ul>
      {folded.length > 0 ? (
        <details className="text-muted-foreground mt-1">
          <summary className="cursor-pointer text-xs">Show the other {folded.length}</summary>
          <ul className="mt-1 list-disc pl-5">
            {folded.map(row)}
          </ul>
        </details>
      ) : null}
    </>
  );
}

type MapsNamespace = GoogleMapsApi & {
  Map: new (element: HTMLDivElement, options: Record<string, unknown>) => GoogleMapHandle;
  LatLngBounds: new () => GoogleLatLngBoundsHandle;
  Marker: new (options: Record<string, unknown>) => GoogleMarkerHandle;
  Polyline: new (options: Record<string, unknown>) => GooglePolylineHandle;
};

export function TerritoryMapWorkspace({
  browserKey,
  canDrawBorders = false,
  canEditPins,
  canPublishPreview,
  canReviewBricks = false,
  canSeeHexagons = false,
  canSuggestFairShare = false,
  chrome = "admin",
  filters,
  initialError,
  productionUrl,
}: Props) {
  // ── in-map search + pin editing ───────────────────────────────────────────
  const [searchTerm, setSearchTerm] = useState("");
  const [searchHits, setSearchHits] = useState<BrickSearchHit[]>([]);
  const [editing, setEditing] = useState<BrickSearchHit | null>(null);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const editMarker = useRef<GoogleMarkerHandle | null>(null);
  const [lineCode, setLineCode] = useState<string>(filters.lines[0]?.lineCode ?? "");
  const [lineFilters, setLineFilters] = useState<TerritoryFilters>(filters);
  const [regionCode, setRegionCode] = useState<string>("");
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [data, setData] = useState<TerritoryMap | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  // Loading is DERIVED from "has the loaded selection caught up with the chosen one" rather than
  // set inside the effect. Avoids a synchronous setState in an effect and, more usefully, stops
  // the previous selection's map lingering while the next one loads.
  const [loadedKey, setLoadedKey] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [scopeOverview, setScopeOverview] = useState<ScopeOverviewLine[] | null>(null);
  const [scopeOpen, setScopeOpen] = useState(true);

  const mapRef = useRef<HTMLDivElement | null>(null);
  const mapInstance = useRef<GoogleMapHandle | null>(null);
  const overlays = useRef<{ markers: GoogleMarkerHandle[]; lines: GooglePolylineHandle[] }>({
    lines: [],
    markers: [],
  });
  const [maps, setMaps] = useState<MapsNamespace | null>(null);
  // Google first; false once Google has refused the key, and the free map is drawn instead.
  const [preferGoogle, setPreferGoogle] = useState(true);

  const [bordersOn, setBordersOn] = useState(false);
  const mapOnScreen = useCallback(() => mapInstance.current, []);

  // ── hexagons: off until pressed; coloured by ONE list at a time, the three counts never added ──
  const [hexagonsOn, setHexagonsOn] = useState(false);
  // One figure at a time: a customer list, or one open-data fact (population, pharmacies on the open map).
  const [hexagonList, setHexagonList] = useState<HexagonColourBy>("AM");
  const [hexagonView, setHexagonView] = useState<TerritoryHexagonView | null>(null);
  const [hexagonKey, setHexagonKey] = useState("");
  const hexLayer = useRef<MapHexLayerHandle | null>(null);

  // ── scope overview: "this is your patch" the moment the module opens ────────
  useEffect(() => {
    let cancelled = false;
    void fetch("/api/territory-management/scope")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Failed to load scope."))))
      .then((body: { lines: ScopeOverviewLine[] }) => {
        if (!cancelled) setScopeOverview(body.lines ?? []);
      })
      .catch(() => {
        if (!cancelled) setScopeOverview([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ── filters ───────────────────────────────────────────────────────────────
  // Selection resets live in the change handlers, not here — resetting state inside an effect
  // triggers an extra render pass (react-hooks/set-state-in-effect).
  useEffect(() => {
    if (!lineCode) return;
    let cancelled = false;
    void fetch(`/api/territory-management/filters?lineCode=${encodeURIComponent(lineCode)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Failed to load filters."))))
      .then((next: TerritoryFilters) => {
        if (!cancelled) setLineFilters(next);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(readFailureMessage(cause, "Failed to load filters."));
      });
    return () => {
      cancelled = true;
    };
  }, [lineCode]);

  // Areas are constrained to one region at a time — comparing bricks across regions is not a
  // meaningful allocation question, and it makes the map unreadable.
  const areasInRegion = useMemo<TerritoryArea[]>(
    () => lineFilters.areas.filter((area) => !regionCode || area.regionCode === regionCode),
    [lineFilters.areas, regionCode],
  );

  const colourFor = useCallback(
    (areaCode: string) => AREA_COLOURS[Math.max(0, selectedAreas.indexOf(areaCode)) % AREA_COLOURS.length],
    [selectedAreas],
  );

  // ── map data ──────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!lineCode || selectedAreas.length === 0) return;
    let cancelled = false;
    const key = `${lineCode}|${selectedAreas.join(",")}`;
    const query = `lineCode=${encodeURIComponent(lineCode)}&areaCodes=${encodeURIComponent(selectedAreas.join(","))}`;
    void fetch(`/api/territory-management/map?${query}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Failed to load territory map."))))
      .then((next: TerritoryMap) => {
        if (cancelled) return;
        setData(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(readFailureMessage(cause, "Failed to load territory map."));
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [lineCode, selectedAreas]);

  // ── hexagons: read only while the switch is on, for the same line and areas as the map ──────
  useEffect(() => {
    if (!canSeeHexagons || !hexagonsOn || !lineCode || selectedAreas.length === 0) return;
    let cancelled = false;
    const key = `${lineCode}|${selectedAreas.join(",")}`;
    const query = `lineCode=${encodeURIComponent(lineCode)}&areaCodes=${encodeURIComponent(selectedAreas.join(","))}`;
    void fetch(`/api/territory-management/hexagons?${query}`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as (TerritoryHexagonView & { error?: string }) | null;
        if (!response.ok || !body || !Array.isArray(body.hexagons)) {
          throw new Error(replyMessage(body, "The hexagons could not be loaded."));
        }
        return body;
      })
      .then((next) => {
        if (!cancelled) setHexagonView(next);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        // Said in words, never drawn as an empty map.
        setHexagonView({
          growthAround: [],
          hexagons: [],
          note: readFailureMessage(cause, "The hexagons could not be loaded."),
          resolution: 0,
          territories: 0,
          unavailable: true,
          withoutPin: { AM: 0, PM: 0, Pharmacy: 0 },
          openData: false,
          buildings: false,
        });
      })
      .finally(() => {
        if (!cancelled) setHexagonKey(key);
      });
    return () => {
      cancelled = true;
    };
  }, [canSeeHexagons, hexagonsOn, lineCode, selectedAreas]);

  // ── brick search (debounced) ──────────────────────────────────────────────
  useEffect(() => {
    const term = searchTerm.trim();
    if (term.length < 2 || !lineCode) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      // The line travels with the query: a brick's region is a per-line fact, so the same brick
      // reads a different region on Anti Infective than on Pedia.
      void fetch(`/api/territory-management/search?q=${encodeURIComponent(term)}&lineCode=${encodeURIComponent(lineCode)}`)
        .then((response) => (response.ok ? response.json() : Promise.reject(new Error("Search failed."))))
        .then((body: { results: BrickSearchHit[] }) => {
          if (!cancelled) setSearchHits(body.results ?? []);
        })
        .catch(() => {
          if (!cancelled) setSearchHits([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lineCode, searchTerm]);

  const beginEditing = (hit: BrickSearchHit) => {
    setEditing(hit);
    setSearchHits([]);
    setSearchTerm(hit.brickName);
    setSaveState("idle");
    setDraftPin(hit.lat != null && hit.lng != null ? { lat: hit.lat, lng: hit.lng } : null);
    const map = mapInstance.current;
    if (map && hit.lat != null && hit.lng != null) {
      map.setCenter?.({ lat: hit.lat, lng: hit.lng });
      map.setZoom?.(15);
    }
  };

  const savePin = async () => {
    if (!editing || !draftPin) return;
    setSaveState("saving");
    try {
      const response = await fetch("/api/territory-management/pin", {
        body: JSON.stringify({ brickId: editing.brickId, lat: draftPin.lat, lng: draftPin.lng }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(replyMessage(body, "Failed to save pin."));
      }
      setSaveState("saved");
      setError(null);
      // Re-pull the current selection so the moved brick redraws in place.
      setLoadedKey("");
    } catch (cause) {
      setSaveState("idle");
      setError(saveFailureMessage(cause, "Failed to save pin."));
    }
  };

  // ── map engine bootstrap ──────────────────────────────────────────────────
  useEffect(() => {
    if (maps) return;
    let cancelled = false;
    void loadTerritoryMapEngine(browserKey, { preferGoogle })
      .then(async ({ api }) => {
        if (cancelled) return;
        const core = await importGoogleLibrary(api, "core", { LatLngBounds: api.LatLngBounds });
        const mapsLib = await importGoogleLibrary(api, "maps", { Map: api.Map, Polyline: api.Polyline });
        const markerLib = await importGoogleLibrary(api, "marker", { Marker: api.Marker });
        if (cancelled) return;
        setMaps({
          ...api,
          LatLngBounds: (core?.LatLngBounds ?? api.LatLngBounds) as MapsNamespace["LatLngBounds"],
          Map: (mapsLib?.Map ?? api.Map) as MapsNamespace["Map"],
          Marker: (markerLib?.Marker ?? api.Marker) as MapsNamespace["Marker"],
          Polyline: (mapsLib?.Polyline ?? api.Polyline) as MapsNamespace["Polyline"],
        });
      })
      .catch(() => setError("The map could not be loaded. Refresh and try again."));
    return () => {
      cancelled = true;
    };
  }, [browserKey, maps, preferGoogle]);

  // Google can refuse the key AFTER the map has drawn (a referrer it does not allow, billing off) and
  // then paints its grey "Oops" over the box. Let go of the Google map and draw the free one in its place.
  useEffect(
    () =>
      onGoogleMapsAuthFailure(() => {
        hexLayer.current?.setMap(null);
        hexLayer.current = null;
        editMarker.current?.setMap?.(null);
        editMarker.current = null;
        overlays.current = { lines: [], markers: [] };
        mapInstance.current = null;
        mapRef.current?.replaceChildren();
        setPreferGoogle(false);
        setMaps(null);
      }),
    [],
  );

  // ── draw ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!maps || !mapRef.current) return;
    if (!mapInstance.current) {
      mapInstance.current = new maps.Map(mapRef.current, {
        center: { lat: 26.8, lng: 30.8 }, // Egypt
        mapTypeControl: true,
        streetViewControl: false,
        zoom: 6,
      });
    }
    const map = mapInstance.current;

    for (const marker of overlays.current.markers) marker.setMap?.(null);
    for (const line of overlays.current.lines) line.setMap(null);
    overlays.current = { lines: [], markers: [] };
    if (!data) return;

    const bounds = new maps.LatLngBounds();

    for (const area of data.areas) {
      const colour = colourFor(area.areaCode);
      const byId = new Map(data.bricks.filter((b) => b.areaCode === area.areaCode).map((b) => [b.brickId, b]));

      // Shaded hull, drawn as a closed polyline (Polygon is not in the shared Maps surface).
      if (area.hull.length >= 3) {
        overlays.current.lines.push(
          new maps.Polyline({
            map,
            path: [...area.hull, area.hull[0]],
            strokeColor: colour,
            strokeOpacity: 0.55,
            strokeWeight: 2,
          }),
        );
      }

      // Minimum spanning tree — the real "cost to cover this area", not an N² spaghetti mesh.
      for (const edge of area.mstEdges) {
        const from = byId.get(edge.fromBrickId);
        const to = byId.get(edge.toBrickId);
        if (!from || !to) continue;
        overlays.current.lines.push(
          new maps.Polyline({
            map,
            path: [
              { lat: from.lat, lng: from.lng },
              { lat: to.lat, lng: to.lng },
            ],
            strokeColor: colour,
            strokeOpacity: 0.9,
            strokeWeight: 2.5,
          }),
        );
      }
    }

    for (const brick of data.bricks) {
      const colour = colourFor(brick.areaCode);
      const marker = new maps.Marker({
        icon: {
          fillColor: colour,
          fillOpacity: 0.95,
          path: maps.SymbolPath?.CIRCLE,
          scale: 6,
          strokeColor: "#ffffff",
          strokeWeight: 1.5,
        },
        map,
        position: { lat: brick.lat, lng: brick.lng },
        title: `${bidiIsolate(brick.brickName)} · ${bidiIsolate(brick.areaName)} · block ${brick.blockCode}\n${brick.confidence.percent}% — ${brick.confidence.label}`,
      });
      overlays.current.markers.push(marker);
      bounds.extend({ lat: brick.lat, lng: brick.lng });
    }

    if (data.bricks.length > 0) map.fitBounds(bounds, 48);
  }, [colourFor, data, maps]);

  const hexagonsCurrent = hexagonKey === `${lineCode}|${selectedAreas.join(",")}`;
  // An open-data choice falls back to AM when those figures could not be read.
  const hexagonOpenList = hexagonView ? hexagonOpenChoices(hexagonView) : [];
  const hexagonColourBy: HexagonColourBy =
    hexagonView && ![...MY_MAP_LAYERS, ...hexagonOpenList].includes(hexagonList) ? "AM" : hexagonList;
  const hexagonOpenChoice =
    hexagonColourBy === "AM" || hexagonColourBy === "PM" || hexagonColourBy === "Pharmacy" ? null : hexagonColourBy;
  const hexagonScaleMax = useMemo(
    () => (hexagonView ? hexagonMax(hexagonsDrawn(hexagonView, hexagonColourBy), hexagonColourBy) : 0),
    [hexagonColourBy, hexagonView],
  );

  // ── draw the hexagons: one layer for every cell, under the area outlines and the brick pins ──
  useEffect(() => {
    const map = mapInstance.current;
    if (!maps || !map) return;
    if (!canSeeHexagons || !hexagonsOn || !hexagonsCurrent || !hexagonView || hexagonView.unavailable || !maps.HexLayer) {
      hexLayer.current?.setMap(null);
      return;
    }
    const shapes = hexagonsDrawn(hexagonView, hexagonColourBy).map((hexagon) => ({
      ...hexagonPaint(hexagonValue(hexagon, hexagonColourBy), hexagonScaleMax, hexagonColourBy),
      boundary: hexagon.boundary,
      html: territoryHexagonPopupHtml(hexagon, hexagonColourBy, hexagonView.openData, hexagonView.buildings),
      id: hexagon.cell,
    }));
    if (hexLayer.current) {
      hexLayer.current.setData(shapes);
      hexLayer.current.setMap(map);
    } else {
      hexLayer.current = new maps.HexLayer({ hexagons: shapes, map });
    }
  }, [canSeeHexagons, hexagonColourBy, hexagonScaleMax, hexagonView, hexagonsCurrent, hexagonsOn, maps]);

  // A colour that draws past the outline opens the map out to hold all of it. This runs when the colour or the
  // areas change (after the pins' own frame above), never while the reader is zooming or placing a pin.
  useEffect(() => {
    const map = mapInstance.current;
    if (!maps || !map || !data || !canSeeHexagons || !hexagonsOn || !hexagonsCurrent || !hexagonView) return;
    const frame = hexagonFrame(hexagonView, hexagonColourBy);
    if (frame.length === 0) return;
    const bounds = new maps.LatLngBounds();
    for (const corner of frame) bounds.extend(corner);
    for (const brick of data.bricks) bounds.extend({ lat: brick.lat, lng: brick.lng });
    map.fitBounds(bounds, 48);
  }, [canSeeHexagons, data, hexagonColourBy, hexagonView, hexagonsCurrent, hexagonsOn, maps]);

  // Let go of the hexagons when the screen goes.
  useEffect(() => {
    return () => {
      hexLayer.current?.setMap(null);
    };
  }, []);

  // ── pin editing: click the map to place, marker shows the draft position ──
  useEffect(() => {
    const map = mapInstance.current;
    if (!maps || !map || !canEditPins) return;
    // GoogleMapHandle is a narrow shared type; the click listener is not on it.
    const clickable = map as unknown as {
      addListener?: (event: string, handler: (e: { latLng?: { lat(): number; lng(): number } }) => void) => { remove?: () => void };
    };
    const listener = clickable.addListener?.("click", (event) => {
      const lat = event.latLng?.lat();
      const lng = event.latLng?.lng();
      if (!editing || lat == null || lng == null) return;
      setDraftPin({ lat, lng });
      setSaveState("idle");
    });
    return () => listener?.remove?.();
  }, [canEditPins, editing, maps]);

  // The editable pin is DRAGGABLE — grab it and move it, exactly like dropping a pin in a map app.
  // Keyed on the brick only, never on draftPin: rebuilding the marker mid-gesture would
  // cancel the drag and the map would pan instead, which is what a fixed marker did before.
  useEffect(() => {
    if (!maps || !mapInstance.current) return;
    editMarker.current?.setMap?.(null);
    editMarker.current = null;
    if (!editing) return;

    const start =
      editing.lat != null && editing.lng != null
        ? { lat: editing.lat, lng: editing.lng }
        : { lat: 26.8, lng: 30.8 };

    const marker = new maps.Marker({
      cursor: "grab",
      draggable: canEditPins,
      icon: {
        fillColor: "#111827",
        fillOpacity: 1,
        path: maps.SymbolPath?.CIRCLE,
        scale: 10,
        strokeColor: "#ffffff",
        strokeWeight: 3,
      },
      map: mapInstance.current,
      position: start,
      title: `${bidiIsolate(editing.brickName)} — drag me`,
      zIndex: 9999,
    });

    const draggable = marker as unknown as {
      addListener?: (event: string, handler: (e: { latLng?: { lat(): number; lng(): number } }) => void) => void;
    };
    draggable.addListener?.("dragend", (event) => {
      const lat = event.latLng?.lat();
      const lng = event.latLng?.lng();
      if (lat == null || lng == null) return;
      setDraftPin({ lat, lng });
      setSaveState("idle");
    });

    editMarker.current = marker;
    return () => marker.setMap?.(null);
  }, [canEditPins, editing, maps]);

  // A map tap moves the same marker, so tapping and dragging stay in sync.
  useEffect(() => {
    if (!draftPin || !editMarker.current) return;
    (editMarker.current as unknown as { setPosition?: (p: { lat: number; lng: number }) => void })
      .setPosition?.(draftPin);
  }, [draftPin]);

  const toggleArea = (areaCode: string) => {
    setSelectedAreas((current) =>
      current.includes(areaCode) ? current.filter((code) => code !== areaCode) : [...current, areaCode],
    );
  };

  const totalOrphans = data?.areas.reduce((sum, area) => sum + area.orphans.length, 0) ?? 0;
  const totalOverlaps = data?.areas.reduce((sum, area) => sum + area.overlaps.length, 0) ?? 0;

  return (
    <div className="space-y-4 p-4">
      {/* The title and the how-to-read-it sentence are the SHELL'S in the portal — see `chrome` in
          Props above. The admin route renders this workspace bare, so there the header IS the page. */}
      {chrome === "admin" ? (
        <header className="space-y-1">
          <h1 className="text-2xl font-semibold">Territory Management</h1>
          <p className="text-muted-foreground text-sm">
            Pick a line, a region, then one or more areas. Bricks are plotted and linked along the shortest
            path that covers the area — so you can see whether allocation is tight or scattered.
          </p>
        </header>
      ) : null}

      {/* Own row rather than tucked into the header: collapsed it is one button, but open it is a
          full Card, and squeezing that into a header flex would shrink it to a column. */}
      {canPublishPreview ? <TerritoryPreviewLinksPanel productionUrl={productionUrl} /> : null}

      {error ? (
        <Card className="border-destructive/40 bg-destructive/5 p-3 text-sm">{error}</Card>
      ) : null}

      {/* Your scope, as a hierarchy, the moment the module opens — before picking anything. */}
      <Card className="p-4">
        <button
          aria-expanded={scopeOpen}
          className="flex w-full items-center justify-between gap-3 text-left"
          onClick={() => setScopeOpen((current) => !current)}
          type="button"
        >
          <div>
            <h2 className="font-semibold">Your scope</h2>
            <p className="text-muted-foreground text-sm">
              Every line, region and area you can see here, and how many bricks each area carries.
            </p>
          </div>
          <span className="text-muted-foreground shrink-0 text-sm font-semibold">{scopeOpen ? "Hide" : "Show"}</span>
        </button>

        {scopeOpen ? (
          scopeOverview == null ? (
            <LoadingLine className="text-muted-foreground mt-3 text-sm">Loading your scope…</LoadingLine>
          ) : scopeOverview.length === 0 ? (
            <p className="text-muted-foreground mt-3 text-sm">
              No sales territory is assigned to you yet — contact HR/your admin.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {scopeOverview.map((line) => (
                <div key={line.lineCode}>
                  <p className="font-medium">{line.lineName}</p>
                  <ul className="mt-1 border-l pl-3">
                    {line.regions.map((region) => (
                      <li className="mt-2 border-l pl-3" key={region.regionCode}>
                        <p className="text-sm font-medium">{region.regionName}</p>
                        <ul className="mt-1 grid gap-x-4 gap-y-1 border-l pl-3 sm:grid-cols-2 lg:grid-cols-3">
                          {region.areas.map((area) => (
                            <li className="text-muted-foreground text-sm" key={area.areaCode}>
                              <bdi>{area.areaName}</bdi> <span className="text-xs">({area.brickCount} bricks)</span>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )
        ) : null}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Line</span>
            <select
              className={`${phxSelectClassName} min-w-44`}
              onChange={(event) => {
                setLineCode(event.target.value);
                setRegionCode("");
                setSelectedAreas([]);
                setData(null);
              }}
              value={lineCode}
            >
              {lineFilters.lines.map((line) => (
                <option key={line.lineCode} value={line.lineCode}>
                  {line.lineName}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Region</span>
            <select
              className={`${phxSelectClassName} min-w-44`}
              onChange={(event) => {
                setRegionCode(event.target.value);
                setSelectedAreas([]);
                setData(null);
              }}
              value={regionCode}
            >
              <option value="">Select a region…</option>
              {lineFilters.regions.map((region) => (
                <option key={region.regionCode} value={region.regionCode}>
                  <bdi>{region.regionName}</bdi> ({region.areaCount} areas)
                </option>
              ))}
            </select>
          </label>
        </div>

        {regionCode ? (
          <div className="space-y-2">
            <span className="text-sm font-medium">Areas — pick one or more (same region)</span>
            <div className="flex flex-wrap gap-2">
              {areasInRegion.map((area) => {
                const active = selectedAreas.includes(area.areaCode);
                return (
                  <button
                    className="rounded-full border px-3 py-1 text-sm transition"
                    key={area.areaCode}
                    onClick={() => toggleArea(area.areaCode)}
                    style={
                      active
                        ? { backgroundColor: colourFor(area.areaCode), borderColor: colourFor(area.areaCode), color: "#fff" }
                        : undefined
                    }
                    type="button"
                  >
                    {area.areaName}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </Card>

      {data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-3">
            <p className="text-muted-foreground text-xs uppercase">Bricks mapped</p>
            <p className="text-xl font-semibold">
              {data.coverage.located} <span className="text-muted-foreground text-sm">of {data.coverage.total}</span>
            </p>
          </Card>
          <Card className="p-3">
            <p className="text-muted-foreground text-xs uppercase">No location</p>
            <p className="text-xl font-semibold">
              {data.coverage.missing + data.coverage.sharedFallback + data.coverage.wrongRegion}
            </p>
          </Card>
          <Card className="p-3">
            <p className="text-muted-foreground text-xs uppercase">Far-out bricks</p>
            <p className="text-xl font-semibold">{totalOrphans}</p>
          </Card>
          <Card className="p-3">
            <p className="text-muted-foreground text-xs uppercase">Closer to another area</p>
            <p className="text-xl font-semibold">{totalOverlaps}</p>
          </Card>
        </div>
      ) : null}

      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-medium">
            {selectedAreas.length > 0 && loadedKey !== `${lineCode}|${selectedAreas.join(",")}`
              ? "Loading territory…"
              : "Map"}
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {canDrawBorders ? (
              <button
                aria-pressed={bordersOn}
                className={`border px-3 py-1 text-sm ${bordersOn ? "bg-primary text-primary-foreground border-transparent" : ""}`}
                onClick={() => setBordersOn((current) => !current)}
                type="button"
              >
                Brick borders
              </button>
            ) : null}
            {canSeeHexagons ? (
              <button
                aria-pressed={hexagonsOn}
                className={`border px-3 py-1 text-sm ${hexagonsOn ? "bg-primary text-primary-foreground border-transparent" : ""}`}
                onClick={() => setHexagonsOn((current) => !current)}
                type="button"
              >
                Hexagons
              </button>
            ) : null}
            <button
              className="rounded-md border px-3 py-1 text-sm"
              onClick={() => setFullscreen((current) => !current)}
              type="button"
            >
              {fullscreen ? "Exit full screen" : "Full screen"}
            </button>
          </div>
        </div>
        {canDrawBorders && bordersOn ? (
          <div className="border-b px-3 py-2 text-sm">
            {selectedAreas.length === 0 ? (
              <p className="text-muted-foreground">Pick one or more areas to see where their bricks end.</p>
            ) : maps && loadedKey === `${lineCode}|${selectedAreas.join(",")}` ? (
              <BrickBordersStrip
                areaCodes={selectedAreas}
                colourFor={colourFor}
                getMap={mapOnScreen}
                key={`borders-${lineCode}-${selectedAreas.join(",")}`}
                lineCode={lineCode}
                maps={maps}
              />
            ) : (
              <LoadingLine className="text-muted-foreground">Loading brick borders</LoadingLine>
            )}
          </div>
        ) : null}
        {canSeeHexagons && hexagonsOn ? (
          <div className="space-y-2 border-b px-3 py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Colour by</span>
              {[...MY_MAP_LAYERS, ...hexagonOpenList].map((by) => {
                const active = hexagonColourBy === by;
                return (
                  <button
                    aria-pressed={active}
                    className="border px-3 py-1 text-sm transition"
                    key={by}
                    onClick={() => setHexagonList(by)}
                    style={active ? { backgroundColor: HEXAGON_COLOUR[by], borderColor: HEXAGON_COLOUR[by], color: "#fff" } : undefined}
                    type="button"
                  >
                    {HEXAGON_COLOUR_BY_LABEL[by]}
                  </button>
                );
              })}
            </div>
            {selectedAreas.length === 0 ? (
              <p className="text-muted-foreground">Pick one or more areas to see their hexagons.</p>
            ) : !hexagonsCurrent ? (
              <LoadingLine className="text-muted-foreground">Loading hexagons…</LoadingLine>
            ) : hexagonView?.unavailable ? (
              <p className="text-destructive">{hexagonView.note ?? "The hexagons could not be loaded."}</p>
            ) : hexagonView ? (
              <>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-muted-foreground">
                    {hexagonColourBy === "AM" || hexagonColourBy === "PM" || hexagonColourBy === "Pharmacy"
                      ? `${hexagonCustomerWord(hexagonColourBy)} customers in a hexagon:`
                      : HEXAGON_OPEN_DATA_LEGEND[hexagonColourBy]}
                  </span>
                  <span className="flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className="inline-block size-3 border"
                      style={{ borderColor: EMPTY_HEXAGON_STROKE }}
                    />
                    {hexagonColourBy === "NewBuildings" ? "0 or fewer" : "0"}
                  </span>
                  {hexagonLegend(hexagonScaleMax).map((step) => (
                    <span className="flex items-center gap-1" key={step.label}>
                      <span
                        aria-hidden="true"
                        className="phx-light-island inline-block size-3"
                        style={{ backgroundColor: HEXAGON_COLOUR[hexagonColourBy], opacity: step.opacity }}
                      />
                      {step.label}
                    </span>
                  ))}
                </div>
                <p className="text-muted-foreground">
                  Each hexagon is about 5 km². Tap one for its AM, PM and pharmacy counts side by side
                  {hexagonOpenList.length > 0 ? ", with the open-data figures on a line of their own." : "."}
                  {hexagonOpenChoice ? ` ${HEXAGON_OPEN_DATA_SOURCE[hexagonOpenChoice]}` : ""}
                  {hexagonOpenChoice === "NewBuildings" && hexagonView.growthAround.length > 0
                    ? ` Past the outline, a hexagon is drawn where ${GROWTH_HEXAGON_MIN} buildings or more went up nearest to a brick of these areas.`
                    : ""}
                  {myMapPerListText(hexagonView.withoutPin) !== "None"
                    ? ` Not on the map, with no pin yet: ${myMapPerListText(hexagonView.withoutPin)}.`
                    : ""}
                  {hexagonView.note ? ` ${hexagonView.note}` : ""}
                </p>
              </>
            ) : null}
          </div>
        ) : null}
        {/* `isolate` keeps the search box's layer inside the map: it slid over the top bar when the page scrolled. */}
        <div className={fullscreen ? "fixed inset-0 z-50" : "relative isolate"}>
          {/* Search sits ON the map, like the search box of a phone map app. */}
          <div className="absolute top-3 left-1/2 z-30 w-[min(92%,30rem)] -translate-x-1/2 space-y-2">
            <input
              aria-label="Search bricks"
              className={phxFieldClassName}
              onChange={(event) => {
                setSearchTerm(event.target.value);
                setSaveState("idle");
              }}
              placeholder="Search a brick by name"
              value={searchTerm}
            />

            {searchHits.length > 0 ? (
              <ul className="bg-background max-h-72 overflow-auto rounded-xl border shadow-lg">
                {searchHits.map((hit) => (
                  <li key={hit.brickId}>
                    <button
                      className="hover:bg-muted flex w-full flex-col items-start gap-0.5 px-4 py-2 text-left text-sm"
                      onClick={() => beginEditing(hit)}
                      type="button"
                    >
                      <bdi className="font-medium">{hit.brickName}</bdi>
                      <span className="text-muted-foreground text-xs">
                        <bdi>{hit.areaName}</bdi> · <bdi>{hit.regionName}</bdi> · block {hit.blockCode}
                        {hit.lat == null ? " · no pin yet" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {editing ? (
              <div className="bg-background space-y-2 rounded-xl border p-3 shadow-lg">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium"><bdi>{editing.brickName}</bdi></p>
                    <p className="text-muted-foreground text-xs">
                      <bdi>{editing.areaName}</bdi> · block {editing.blockCode}
                    </p>
                  </div>
                  <button
                    className="text-muted-foreground text-xs underline"
                    onClick={() => {
                      setEditing(null);
                      setDraftPin(null);
                      setSearchTerm("");
                      setSaveState("idle");
                    }}
                    type="button"
                  >
                    Close
                  </button>
                </div>

                {saveState === "saved" ? (
                  <p className="text-sm font-medium text-green-600">
                    ✓ Confirmed — this is now the brick&apos;s actual location (100%). It will not be
                    overwritten by geocoding.
                  </p>
                ) : canEditPins ? (
                  <>
                    <p className="text-muted-foreground text-xs">
                      Drag the black pin to the right spot, or tap the map to jump it there
                      {draftPin ? ` — ${draftPin.lat.toFixed(5)}, ${draftPin.lng.toFixed(5)}` : "."}
                    </p>
                    <button
                      className="bg-primary text-primary-foreground w-full rounded-md px-3 py-2 text-sm disabled:opacity-50"
                      disabled={!draftPin || saveState === "saving"}
                      onClick={() => void savePin()}
                      type="button"
                    >
                      {saveState === "saving" ? "Saving…" : "Confirm this location"}
                    </button>
                  </>
                ) : (
                  <p className="text-muted-foreground text-xs">
                    Only a Super Admin can move a brick pin.
                  </p>
                )}
              </div>
            ) : null}
          </div>

          <div className={fullscreen ? "h-full w-full" : "h-[560px] w-full"} ref={mapRef} />
        </div>
        {fullscreen ? (
          <button
            className="bg-background fixed top-4 right-4 z-[60] rounded-md border px-3 py-1 text-sm shadow"
            onClick={() => setFullscreen(false)}
            type="button"
          >
            Exit full screen
          </button>
        ) : null}
      </Card>

      {/* Open data, on the hexagons' own terms: the admin screen alone, and its route refuses anyone else. */}
      {canSeeHexagons && lineCode ? (
        <BuildingGrowthCard areaCodes={selectedAreas} key={lineCode} lineCode={lineCode} regionCode={regionCode} />
      ) : null}

      {canSuggestFairShare && lineCode ? (
        <FairShareCard
          areaCodes={selectedAreas.length > 0 ? selectedAreas : lineFilters.areas.filter((area) => !regionCode || area.regionCode === regionCode).map((area) => area.areaCode)}
          key={`fair-${lineCode}-${regionCode}-${selectedAreas.join(",")}`}
          lineCode={lineCode}
        />
      ) : null}

      {data?.areas.map((area) => (
        <Card className="space-y-2 p-4" key={area.areaCode}>
          <div className="flex items-center gap-2">
            <span className="phx-light-island inline-block size-3 rounded-full" style={{ backgroundColor: colourFor(area.areaCode) }} />
            <h2 className="font-semibold">{area.areaName}</h2>
            <span className="text-muted-foreground text-sm">
              {area.locatedCount} of {area.totalCount} bricks mapped
            </span>
          </div>
          <div className="text-muted-foreground grid gap-2 text-sm sm:grid-cols-3">
            <span>Route to cover: <strong>{area.mstKm ?? "—"} km</strong></span>
            <span>Widest span: <strong>{area.spreadKm ?? "—"} km</strong></span>
            <span>Average gap: <strong>{area.meanPairKm ?? "—"} km</strong></span>
          </div>

          {/* Every finding is listed: the first five open, the rest one click away. Cutting the list
              at five silently dropped the rest, and a dropped brick reads as a clean one. */}
          {area.overlaps.length > 0 ? (
            <div className="text-sm">
              <p className="font-medium">
                Closer to another area — likely mis-assigned ({area.overlaps.length})
              </p>
              <FindingList
                items={area.overlaps.map((overlap) => ({
                  // "Review", not "Fix": the finding rests on pins, and a pin can be a guess.
                  href: canReviewBricks ? brickCorrectionHref(overlap.brickId) : undefined,
                  key: overlap.brickId,
                  text: `${bidiIsolate(overlap.brickName)} — ${overlap.kmToOwnCentre} km from ${bidiIsolate(area.areaName)}, but ${overlap.kmToOtherCentre} km from ${bidiIsolate(overlap.nearerAreaName)}`,
                }))}
              />
            </div>
          ) : null}

          {area.orphans.length > 0 ? (
            <div className="text-sm">
              <p className="font-medium">
                Far from the rest of the area ({area.orphans.length})
                {area.medianKmFromCentre != null ? (
                  <span className="text-muted-foreground font-normal">
                    {" "}— half the area sits within {area.medianKmFromCentre} km of its centre
                  </span>
                ) : null}
              </p>
              <FindingList
                items={area.orphans.map((orphan) => ({
                  key: orphan.brickId,
                  text: `${bidiIsolate(orphan.brickName)} — ${orphan.kmFromCentre} km from the area centre`,
                }))}
              />
            </div>
          ) : null}

          {(() => {
            const rec = data?.residence.find((r) => r.areaCode === area.areaCode);
            if (!rec) return null;
            const [best, ...runnersUp] = rec.options;
            return (
              <div className="border-t pt-2 text-sm">
                <p className="font-medium">Best residence for a Medical Rep hired here: <bdi>{best.brickName}</bdi></p>
                <ul className="text-muted-foreground list-disc pl-5">
                  {best.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                {runnersUp.length > 0 ? (
                  <details className="text-muted-foreground mt-1">
                    <summary className="cursor-pointer text-xs">Runner-up options</summary>
                    <ul className="mt-1 list-disc pl-5">
                      {runnersUp.map((option) => (
                        <li key={option.brickId}>
                          <bdi className="font-medium">{option.brickName}</bdi>:{" "}
                          {option.reasons.join(" ")}
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {rec.warning ? <p className="text-xs italic">{rec.warning}</p> : null}
              </div>
            );
          })()}
        </Card>
      ))}

      {data && data.unlocated.length > 0 ? (
        <Card className="space-y-2 p-4">
          <h2 className="font-semibold">Bricks with no location ({data.unlocated.length})</h2>
          <p className="text-muted-foreground text-sm">
            These are listed rather than hidden. On a map an unplotted brick looks identical to one nobody
            covers, which would invent gaps that are not real.
          </p>
          <ul className="text-muted-foreground grid gap-1 text-sm sm:grid-cols-2">
            {data.unlocated.map((brick) => (
              <li key={brick.brickId}>
                <bdi>{brick.brickName}</bdi> — <bdi>{brick.areaName}</bdi>{" "}
                <span className="text-xs">
                  (
                  {brick.reason === "shared-fallback"
                    ? "geocoder returned a shared city-centre pin"
                    : brick.reason === "wrong-region"
                      ? "geocoded into the wrong governorate"
                      : "never geocoded"}
                  )
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
