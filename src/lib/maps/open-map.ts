"use client";

/**
 * THE ONE MAP ENGINE FOR EVERY INTERACTIVE MAP IN PHOENIX — MapLibre GL drawing OpenFreeMap's free
 * vector tiles (owner, 14 Dec 2026: "MapLibre with OpenFreeMap. Free, unlimited map tiles that cut the
 * Google Maps bill").
 *
 * Until then every map on a screen was a paid Google "Dynamic Maps" load. The screens were written
 * against Google's own objects (Map, Marker, Polyline, InfoWindow, LatLngBounds), so this module hands
 * them the same small surface, built on MapLibre instead — `loadOpenMap()` resolves to an object with
 * the shape of `@/lib/google-maps/browser`'s `GoogleMapsApi`. Each screen's own rules (which pins, which
 * colours, what a stale position looks like, what a far visit draws) stay exactly where they were.
 *
 * WHAT STAYS ON GOOGLE: geocoding, Places, Routes and the printed trip-review picture are server-side
 * Google calls this file never touches — tiles cannot replace an address lookup or a driving route.
 *
 * NO KEY, NO QUOTA. OpenFreeMap needs no key, no account and no referrer list, so a map can no longer
 * fail for a missing or mis-restricted browser key. The © OpenStreetMap credit is kept on every map
 * (the compact attribution button): the tiles are free on that condition. A small picture of a map that
 * prints the credit in words under itself passes `creditPrintedBelow` and wears no button.
 *
 * Square edges: the house rule zeroes MapLibre's own rounded controls in `app/globals.css`.
 */

import "maplibre-gl/dist/maplibre-gl.css";

import { MAP_RTL_TEXT_PLUGIN_URL, warmArabicShaper } from "@/lib/maps/rtl-text-plugin";

import type {
  GoogleInfoWindowHandle,
  GoogleLatLngBoundsHandle,
  GoogleMapHandle,
  GoogleMapsApi,
  GoogleMarkerHandle,
  GooglePolylineHandle,
  MapCameraView,
  MapHexagonShape,
  MapAreaLayerHandle,
  MapAreaShape,
  MapHexLayerHandle,
  MapPointLayerHandle,
  MapPointShape,
} from "@/lib/google-maps/browser";
import { iconPathBox } from "@/lib/maps/icon-path";

type MapLibreModule = typeof import("maplibre-gl");
type NativeMap = import("maplibre-gl").Map;
type NativeMarker = import("maplibre-gl").Marker;
type NativePopup = import("maplibre-gl").Popup;
type LayerSpecification = import("maplibre-gl").LayerSpecification;
type GeoJSONSource = import("maplibre-gl").GeoJSONSource;
type MapLayerMouseEvent = import("maplibre-gl").MapLayerMouseEvent;
type GeoJsonData = Parameters<GeoJSONSource["setData"]>[0];

/** OpenFreeMap's "Liberty" style: streets, towns and buildings, the closest of its looks to a road map. */
export const OPEN_MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
/**
 * OpenFreeMap's "Positron": the same streets in pale grey. Only the tilted map (`threeD`) wears it, where the
 * columns carry the colour and a coloured road map under them would fight it.
 */
const OPEN_MAP_QUIET_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
/**
 * A rough outline of Egypt, for the names on the tilted map alone: it draws one country, so only that country's
 * towns are written, and only from the zoom where they no longer sit under the columns. It decides nothing else.
 */
const EGYPT_NAMES_OUTLINE: [number, number][] = [
  [24.6, 22], [36.95, 22], [34.9, 29.48], [34.2, 31.45], [29, 31.75], [25.1, 31.75], [24.6, 30], [24.6, 22],
];
const TOWN_NAMES_FROM_ZOOM = 6.6;

/** How far a tilted map may lean: past this the far half of the country is a thin line at the horizon. */
const MAX_TILT = 65;

/**
 * Google draws 256-pixel tiles and MapLibre 512-pixel ones, so the same view is one zoom level lower
 * here. Every zoom a screen sets or reads is in Google's numbers; the conversion lives only in this file.
 */
const ZOOM_OFFSET = 1;
/** A fitted view never comes closer than this (MapLibre's numbers) — a few pins in one building stay readable. */
const FIT_MAX_ZOOM = 16;
/** Egypt, where a map with nothing to show opens. */
const EGYPT_CENTER = { lat: 26.8, lng: 30.8 };
/** A map tap this soon after a pin was pressed belongs to the pin, never to the map behind it. */
const PIN_PRESS_WINDOW_MS = 400;

type LatLngLiteral = { lat: number; lng: number };
type LatLngLike = LatLngLiteral | { lat(): number; lng(): number };
type LatLngObject = { lat(): number; lng(): number };
type ListenerHandle = { remove(): void };

/** Google's `SymbolPath.CIRCLE`. Any other icon path is an SVG path string. */
const CIRCLE = 0;

function readLatLng(value: unknown): LatLngLiteral | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { lat?: unknown; lng?: unknown };
  const lat = typeof candidate.lat === "function" ? (candidate.lat as () => number)() : candidate.lat;
  const lng = typeof candidate.lng === "function" ? (candidate.lng as () => number)() : candidate.lng;
  if (typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function latLngObject(lat: number, lng: number): LatLngObject {
  return { lat: () => lat, lng: () => lng };
}

function toLngLat(point: LatLngLiteral): [number, number] {
  return [point.lng, point.lat];
}

/** MapLibre's own class on a map box: it holds `overflow: hidden`, which keeps the pins inside the map. */
const MAP_EDGE_CLASS = "maplibregl-map";
/**
 * The tiles are light in the portal's dark theme too, so everything drawn on them stays light. Without it the theme
 * repainted the pins (blue to brown, orange to cream) while the legend beside them kept its colours (25 Dec 2026).
 */
const MAP_LIGHT_CLASS = "phx-light-island";

/** The border of a marked area: near-black, so it is no pin's colour. */
const AREA_INK = "#0f172a";

/**
 * Where an area's name may stand: its middle, then up to four lines above or below it and a letter or two aside, the
 * nearest first (in letters, right and down). It stays centred over its area: a name hung on one side ran off the edge
 * of a phone's map.
 */
const NAME_SIDES = [
  ...["center", [0, 0]],
  ...[1, 1.75, 2.5, 3.25, 4].flatMap((off) => [0, -2, 2].flatMap((aside) => ["bottom", [aside, -off], "top", [aside, off]])),
];

/** Where an area's name is written: the middle of its largest piece. */
function middleOf(polygons: MapAreaShape["polygons"]): [number, number] {
  let best = { size: -1, x: 0, y: 0 };
  for (const [border] of polygons) {
    let twice = 0;
    let x = 0;
    let y = 0;
    for (let at = 0; at < border.length - 1; at += 1) {
      const [x1, y1] = border[at];
      const [x2, y2] = border[at + 1];
      const cross = x1 * y2 - x2 * y1;
      twice += cross;
      x += (x1 + x2) * cross;
      y += (y1 + y2) * cross;
    }
    if (Math.abs(twice) > best.size && twice !== 0) best = { size: Math.abs(twice), x: x / (3 * twice), y: y / (3 * twice) };
  }
  return [best.x, best.y];
}

let modulePromise: Promise<MapLibreModule> | null = null;

/** Downloads the shaper to the end, so the browser keeps it for the map worker's own import. */
async function readWholeFile(url: string): Promise<boolean> {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) return false;
  await response.arrayBuffer();
  return true;
}

function pauseFor(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Loads the Arabic shaper once. The page downloads it first, with one retry on a failed attempt
 * (warmArabicShaper), because MapLibre's worker gives up for good after its own single try; then MapLibre
 * is handed the address, lazily, and finds the file in the browser's cache.
 */
function loadArabicShaping(maplibre: MapLibreModule): void {
  try {
    if (maplibre.getRTLTextPluginStatus() !== "unavailable") return;
    void warmArabicShaper(readWholeFile, pauseFor)
      .then(() => maplibre.setRTLTextPlugin(MAP_RTL_TEXT_PLUGIN_URL, true))
      .catch(() => undefined);
  } catch {
    // A map with reversed Arabic labels is still a working map; never let the shaper stop it drawing.
  }
}

function loadMapLibre(): Promise<MapLibreModule> {
  modulePromise ??= import("maplibre-gl").then((loaded) => {
    const withDefault = loaded as MapLibreModule & { default?: MapLibreModule };
    const maplibre = withDefault.default ?? withDefault;
    loadArabicShaping(maplibre);
    return maplibre;
  });
  return modulePromise;
}

function canDrawWebGl(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

type IconOptions = {
  fillColor?: string;
  fillOpacity?: number;
  path?: string | number;
  scale?: number;
  strokeColor?: string;
  strokeOpacity?: number;
  strokeWeight?: number;
};

type LabelOptions = string | { color?: string; fontSize?: string; fontWeight?: string; text?: string };

const SVG_NS = "http://www.w3.org/2000/svg";

/** The drawing of one icon, sized in pixels, and how far its own origin sits from its centre. */
function drawIcon(icon: IconOptions): { element: SVGSVGElement; width: number; height: number; offset: [number, number] } {
  const scale = typeof icon.scale === "number" && icon.scale > 0 ? icon.scale : 1;
  const strokeWeight = typeof icon.strokeWeight === "number" ? Math.max(0, icon.strokeWeight) : 1;
  const svg = document.createElementNS(SVG_NS, "svg");
  const paint = (shape: SVGElement) => {
    // Google's symbol defaults: no fill unless asked, a solid black outline.
    shape.setAttribute("fill", icon.fillColor ?? "#000000");
    shape.setAttribute("fill-opacity", String(icon.fillOpacity ?? 0));
    shape.setAttribute("stroke", icon.strokeColor ?? "#000000");
    shape.setAttribute("stroke-opacity", String(icon.strokeOpacity ?? 1));
    shape.setAttribute("stroke-width", String(strokeWeight));
    shape.setAttribute("vector-effect", "non-scaling-stroke");
  };

  if (typeof icon.path !== "string") {
    // A circle whose radius is the scale, in pixels — Google's CIRCLE.
    const size = 2 * (scale + strokeWeight);
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", String(size / 2));
    circle.setAttribute("cy", String(size / 2));
    circle.setAttribute("r", String(scale));
    paint(circle);
    svg.appendChild(circle);
    return { element: svg, width: size, height: size, offset: [0, 0] };
  }

  const box = iconPathBox(icon.path);
  const pad = strokeWeight / 2 / scale;
  const viewWidth = box.maxX - box.minX + 2 * pad;
  const viewHeight = box.maxY - box.minY + 2 * pad;
  const width = viewWidth * scale;
  const height = viewHeight * scale;
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("viewBox", `${box.minX - pad} ${box.minY - pad} ${viewWidth} ${viewHeight}`);
  const shape = document.createElementNS(SVG_NS, "path");
  shape.setAttribute("d", icon.path);
  paint(shape);
  svg.appendChild(shape);
  // Google anchors a symbol at its path's (0, 0); a path drawn around the origin stays centred.
  const offset: [number, number] = [-((box.minX + box.maxX) / 2) * scale, -((box.minY + box.maxY) / 2) * scale];
  return { element: svg, width, height, offset };
}

/** Google's plain pin, drawn square to the house rule: a red block the label sits on. */
function drawDefaultPin(): { element: SVGSVGElement; width: number; height: number; offset: [number, number] } {
  return drawIcon({
    fillColor: "#dc2626",
    fillOpacity: 1,
    path: "M -9 -9 L 9 -9 L 9 9 L -9 9 z",
    scale: 1,
    strokeColor: "#ffffff",
    strokeWeight: 1.5,
  });
}

function labelParts(label: LabelOptions | undefined): { text: string; color?: string; fontSize?: string; fontWeight?: string } | null {
  if (label === undefined || label === null) return null;
  if (typeof label === "string") return label ? { text: label } : null;
  return label.text ? { text: label.text, color: label.color, fontSize: label.fontSize, fontWeight: label.fontWeight } : null;
}

/** A pin's picture is drawn once at this many dots a pixel, so it stays sharp on a phone. */
const PIN_PIXEL_RATIO = 2;
/** Past this many pictures the ones no pin wears any more are let go of. */
const MOST_PIN_PICTURES = 400;

/** The name of a pin's picture: everything that changes how it looks, and nothing else. */
function pinPictureKey(point: MapPointShape): string {
  return ["phoenix-pin", point.side, point.fill, point.stroke, point.strokeWeight, point.label?.text ?? "", point.label?.color ?? ""].join("|");
}

/** One square pin as a picture: the same square, outline and centred words `OpenMarker` draws as a page element. */
function drawPinPicture(point: MapPointShape, fontFamily: string): ImageData | null {
  const size = Math.ceil(point.side + point.strokeWeight) + 2;
  const canvas = document.createElement("canvas");
  canvas.width = size * PIN_PIXEL_RATIO;
  canvas.height = size * PIN_PIXEL_RATIO;
  const paint = canvas.getContext("2d");
  if (!paint) return null;
  paint.scale(PIN_PIXEL_RATIO, PIN_PIXEL_RATIO);
  const from = (size - point.side) / 2;
  paint.fillStyle = point.fill;
  paint.fillRect(from, from, point.side, point.side);
  if (point.strokeWeight > 0) {
    paint.strokeStyle = point.stroke;
    paint.lineWidth = point.strokeWeight;
    paint.strokeRect(from, from, point.side, point.side);
  }
  if (point.label) {
    paint.fillStyle = point.label.color;
    paint.font = `900 11px ${fontFamily || "sans-serif"}`;
    paint.textAlign = "center";
    paint.textBaseline = "middle";
    paint.fillText(point.label.text, size / 2, size / 2 + 0.5);
  }
  return paint.getImageData(0, 0, canvas.width, canvas.height);
}

// ── The engine itself ───────────────────────────────────────────────────────────────────────────────

let lastPinPress = 0;

function buildApi(maplibre: MapLibreModule): GoogleMapsApi {
  /** Every map still drawn, so one whose box has left the page is let go of (a browser keeps only so many). */
  const live = new Set<OpenMap>();
  const byElement = new WeakMap<HTMLElement, OpenMap>();

  class OpenBounds implements GoogleLatLngBoundsHandle {
    north = -Infinity;
    south = Infinity;
    east = -Infinity;
    west = Infinity;

    extend(position: LatLngLike | unknown): void {
      const point = readLatLng(position);
      if (!point) return;
      this.north = Math.max(this.north, point.lat);
      this.south = Math.min(this.south, point.lat);
      this.east = Math.max(this.east, point.lng);
      this.west = Math.min(this.west, point.lng);
    }

    isEmpty(): boolean {
      return !(this.north >= this.south && this.east >= this.west);
    }
  }

  type LineEntry = { id: string; z: number; added: boolean; removed: boolean };

  class OpenMap implements GoogleMapHandle {
    readonly native: NativeMap;
    removed = false;
    /** The map has loaded once, and from then on a layer can always be added. See `whenStyled`. */
    private loaded = false;
    private readonly lines: LineEntry[] = [];
    private sequence = 0;
    private readonly keepEdge: MutationObserver | null;

    constructor(element: HTMLDivElement, options: Record<string, unknown> = {}) {
      // A screen that redraws makes a new map on the same box; the old one is let go of first.
      byElement.get(element)?.release();
      for (const other of live) if (!other.native.getContainer().isConnected) other.release();

      const center = readLatLng(options.center) ?? EGYPT_CENTER;
      const zoom = typeof options.zoom === "number" ? options.zoom - ZOOM_OFFSET : 5;
      const interactive = options.gestureHandling !== "none";
      // A map stands upright and flat unless its screen asks to tilt and turn (Egypt Live, 16 Dec 2026).
      const threeD = options.threeD === true;
      this.native = new maplibre.Map({
        attributionControl: options.creditPrintedBelow === true ? false : { compact: true },
        bearing: threeD && typeof options.heading === "number" ? options.heading : 0,
        center: toLngLat(center),
        container: element,
        dragRotate: threeD,
        interactive,
        keyboard: options.keyboardShortcuts !== false,
        maxPitch: MAX_TILT,
        pitch: threeD && typeof options.tilt === "number" ? Math.min(options.tilt, MAX_TILT) : 0,
        pitchWithRotate: threeD,
        style: threeD ? OPEN_MAP_QUIET_STYLE_URL : OPEN_MAP_STYLE_URL,
        touchPitch: threeD,
        zoom,
      });
      if (!threeD) this.native.touchZoomRotate?.disableRotation?.();
      this.native.once("load", () => {
        this.loaded = true;
      });
      // A tile that fails to arrive is the map's business, not an error for the page's log.
      this.native.on("error", () => undefined);
      // The zoom buttons sit bottom-right, where Google kept them: the top edge is where a screen floats
      // its own search box, and Territory Management's brick search covered them at phone width (15 Dec 2026).
      if (interactive && options.disableDefaultUI !== true && !threeD) {
        this.native.addControl(new maplibre.NavigationControl({ showCompass: false }), "bottom-right");
      }
      // A map that turns needs the way back to north: the compass stands the map up again in one press.
      // Bottom-left, not bottom-right: on a phone the portal's floating "+" stands over this map's lower corner (16 Dec 2026).
      if (interactive && threeD) {
        this.native.addControl(new maplibre.NavigationControl({ showCompass: true, visualizePitch: true }), "bottom-left");
      }
      if (options.fullscreenControl === true) this.native.addControl(new maplibre.FullscreenControl(), "top-right");
      // On a phone-width map the © OpenStreetMap credit starts folded behind its "i" button. MapLibre opens
      // the compact credit in full and folds it only on the first drag, so on a phone it covered about 40px
      // at the foot of every map (15 Dec 2026). A tap on the "i" still shows it whole; 640px is MapLibre's
      // own line for a narrow map.
      const foldCreditOnPhones = () => {
        if (this.removed || element.offsetWidth > 640) return;
        element.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
      };
      this.native.once("load", foldCreditOnPhones);
      this.native.once("idle", foldCreditOnPhones);
      if (typeof options.draggableCursor === "string") this.native.getCanvas().style.cursor = options.draggableCursor;
      if (threeD) this.whenStyled(() => this.nameEgyptOnly());
      if (hidesPlaces(options.styles)) {
        this.whenStyled(() => {
          for (const layer of this.native.getStyle().layers ?? []) {
            if (/poi/i.test(layer.id)) this.native.setLayoutProperty(layer.id, "visibility", "none");
          }
        });
      }
      // The box keeps MapLibre's own `maplibregl-map` class, which is what clips the map: its pins, popups and
      // drawings are cut at the box's edge. React owns the box's className, and a screen that changes it
      // (Territory Management's Full screen swaps "h-[560px] w-full" for "h-full w-full") writes the whole
      // attribute again and wipes MapLibre's class. The pins then spilled out of the map over the legend above
      // it (production, 15 Dec 2026). The class is put back the moment it goes; adding it changes nothing else.
      // The light class is kept the same way.
      element.classList.add(MAP_LIGHT_CLASS);
      this.keepEdge = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
        if (this.removed) return;
        if (!element.classList.contains(MAP_EDGE_CLASS)) element.classList.add(MAP_EDGE_CLASS);
        if (!element.classList.contains(MAP_LIGHT_CLASS)) element.classList.add(MAP_LIGHT_CLASS);
      });
      this.keepEdge?.observe(element, { attributeFilter: ["class"], attributes: true });
      byElement.set(element, this);
      live.add(this);
    }

    private nameEgyptOnly(): void {
      for (const layer of this.native.getStyle().layers ?? []) {
        if (layer.type !== "symbol" || layer["source-layer"] !== "place") continue;
        if (/country|state/.test(layer.id)) {
          this.native.setLayoutProperty(layer.id, "visibility", "none");
          continue;
        }
        const inEgypt = ["within", { coordinates: [EGYPT_NAMES_OUTLINE], type: "Polygon" }];
        this.native.setFilter(layer.id, (layer.filter ? ["all", layer.filter, inEgypt] : inEgypt) as NonNullable<typeof layer.filter>);
        // Paler than the names the screen itself writes over them.
        this.native.setPaintProperty(layer.id, "text-color", "#94a3b8");
        this.native.setLayerZoomRange(layer.id, Math.max(layer.minzoom ?? 0, TOWN_NAMES_FROM_ZOOM), layer.maxzoom ?? 24);
      }
    }

    release(): void {
      if (this.removed) return;
      this.removed = true;
      live.delete(this);
      this.keepEdge?.disconnect();
      this.native.remove();
    }

    /**
     * Run now, or when the map has loaded. `isStyleLoaded()` alone is not the question: it answers false again for a
     * moment after every layer that is added, and "load" comes once, so on a map already loaded the first line of
     * several was drawn and every other one waited for ever (found 26 Dec 2026: 1 of 20 brick borders on the map).
     */
    whenStyled(run: () => void): void {
      if (this.removed) return;
      if (this.loaded || this.native.isStyleLoaded()) run();
      else this.native.once("load", () => !this.removed && run());
    }

    fitBounds(bounds: GoogleLatLngBoundsHandle, padding = 40): void {
      if (!(bounds instanceof OpenBounds) || bounds.isEmpty() || this.removed) return;
      if (bounds.north === bounds.south && bounds.east === bounds.west) {
        this.native.jumpTo({ center: [bounds.east, bounds.north], zoom: 15 - ZOOM_OFFSET });
        return;
      }
      const container = this.native.getContainer();
      // Padding wider than the box leaves no room to fit, and MapLibre then refuses to move at all.
      const room = Math.max(0, Math.min(container.clientWidth, container.clientHeight) / 2 - 8);
      this.native.fitBounds(
        [
          [bounds.west, bounds.south],
          [bounds.east, bounds.north],
        ],
        { duration: 0, maxZoom: FIT_MAX_ZOOM, padding: Math.min(padding, room) },
      );
    }

    setCenter(latLng: LatLngLiteral): void {
      const point = readLatLng(latLng);
      if (point && !this.removed) this.native.jumpTo({ center: toLngLat(point) });
    }

    setZoom(zoom: number): void {
      if (Number.isFinite(zoom) && !this.removed) this.native.jumpTo({ zoom: zoom - ZOOM_OFFSET });
    }

    getZoom(): number {
      return this.native.getZoom() + ZOOM_OFFSET;
    }

    flyTo(view: MapCameraView): void {
      const center = readLatLng(view.center);
      if (!center || !Number.isFinite(view.zoom) || this.removed) return;
      // MapLibre itself jumps instead of flying for a reader who asked their device for less motion.
      this.native.flyTo({
        bearing: view.bearing ?? this.native.getBearing(),
        center: toLngLat(center),
        duration: 1400,
        pitch: Math.min(view.pitch ?? this.native.getPitch(), MAX_TILT),
        zoom: view.zoom - ZOOM_OFFSET,
      });
    }

    addOverlay(overlay: unknown): { remove(): void } {
      const control = overlay as import("maplibre-gl").IControl;
      if (!this.removed) this.native.addControl(control);
      return {
        remove: () => {
          if (!this.removed && this.native.hasControl(control)) this.native.removeControl(control);
        },
      };
    }

    getBounds() {
      const bounds = this.native.getBounds();
      return {
        getNorthEast: () => latLngObject(bounds.getNorth(), bounds.getEast()),
        getSouthWest: () => latLngObject(bounds.getSouth(), bounds.getWest()),
      };
    }

    addListener(eventName: string, handler: (event?: { latLng?: LatLngObject }) => void): ListenerHandle {
      const native = this.native;
      if (eventName === "click") {
        const onClick = (event: { lngLat: { lat: number; lng: number } }) => {
          if (Date.now() - lastPinPress < PIN_PRESS_WINDOW_MS) return;
          handler({ latLng: latLngObject(event.lngLat.lat, event.lngLat.lng) });
        };
        native.on("click", onClick);
        return { remove: () => native.off("click", onClick) };
      }
      if (eventName === "idle") {
        // Google's "idle" follows the first drawing and every pan or zoom once it settles.
        const onIdle = () => handler();
        native.once("load", onIdle);
        native.on("moveend", onIdle);
        return {
          remove: () => {
            native.off("load", onIdle);
            native.off("moveend", onIdle);
          },
        };
      }
      if (eventName === "tilesloaded") {
        const onTiles = () => handler();
        native.on("idle", onTiles);
        return { remove: () => native.off("idle", onTiles) };
      }
      const other = () => handler();
      native.on(eventName as "load", other);
      return { remove: () => native.off(eventName as "load", other) };
    }

    /** Lines are drawn above the map's own labels, in the order of their zIndex, like Google's. */
    addLine(path: LatLngLiteral[], paint: Record<string, unknown>, z: number): LineEntry {
      this.sequence += 1;
      const entry: LineEntry = { id: `phoenix-line-${this.sequence}`, z, added: false, removed: false };
      this.lines.push(entry);
      this.whenStyled(() => {
        if (entry.removed || this.removed) return;
        const before = this.lines.find((other) => other.added && !other.removed && other.z > z);
        this.native.addSource(entry.id, {
          data: { geometry: { coordinates: path.map(toLngLat), type: "LineString" }, properties: {}, type: "Feature" },
          type: "geojson",
        });
        // The paint is built from Google-shaped options at run time, so it is typed loosely until here.
        const layer = { id: entry.id, layout: { "line-cap": "round", "line-join": "round" }, paint, source: entry.id, type: "line" };
        this.native.addLayer(layer as unknown as LayerSpecification, before?.id);
        entry.added = true;
      });
      return entry;
    }

    removeLine(entry: LineEntry): void {
      entry.removed = true;
      const index = this.lines.indexOf(entry);
      if (index >= 0) this.lines.splice(index, 1);
      if (!entry.added || this.removed) return;
      if (this.native.getLayer(entry.id)) this.native.removeLayer(entry.id);
      if (this.native.getSource(entry.id)) this.native.removeSource(entry.id);
    }
  }

  function hidesPlaces(styles: unknown): boolean {
    if (!Array.isArray(styles)) return false;
    return styles.some((style: { featureType?: string; stylers?: Array<{ visibility?: string }> }) =>
      style?.featureType === "poi" && (style.stylers ?? []).some((styler) => styler.visibility === "off"),
    );
  }

  class OpenMarker implements GoogleMarkerHandle {
    readonly native: NativeMarker;
    private attached: OpenMap | null = null;

    constructor(options: Record<string, unknown> = {}) {
      const element = document.createElement("div");
      const icon = options.icon && typeof options.icon === "object" ? (options.icon as IconOptions) : null;
      const drawing = icon ? drawIcon(icon) : drawDefaultPin();
      // Never set `position` on this element: it IS the element MapLibre places, and its own stylesheet
      // makes it `position: absolute` at the map's top-left corner before moving it by `transform`. An
      // inline `relative` here put every pin back in the page flow, so each one slid down by the height of
      // every pin before it: on 15 Dec 2026 the Expense Center's 349 spend dots sat over Jordan and Saudi
      // Arabia. `absolute` already anchors the label span below.
      element.style.width = `${drawing.width}px`;
      element.style.height = `${drawing.height}px`;
      element.style.lineHeight = "0";
      drawing.element.style.display = "block";
      element.appendChild(drawing.element);

      const label = labelParts(options.label as LabelOptions | undefined);
      if (label) {
        const text = document.createElement("span");
        text.textContent = label.text;
        text.style.cssText =
          "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;line-height:1;white-space:nowrap;pointer-events:none;font-family:inherit";
        text.style.color = label.color ?? (icon ? "#000000" : "#ffffff");
        text.style.fontSize = label.fontSize ?? "12px";
        text.style.fontWeight = label.fontWeight ?? "700";
        element.appendChild(text);
      }

      if (typeof options.title === "string") element.title = options.title;
      if (typeof options.zIndex === "number") element.style.zIndex = String(Math.round(options.zIndex));
      const clickable = options.clickable !== false;
      element.style.cursor = typeof options.cursor === "string" ? options.cursor : clickable ? "pointer" : "";
      if (!clickable) element.style.pointerEvents = "none";
      element.addEventListener("pointerdown", () => {
        lastPinPress = Date.now();
      });

      this.native = new maplibre.Marker({
        anchor: "center",
        draggable: options.draggable === true,
        element,
        offset: drawing.offset,
        opacity: typeof options.opacity === "number" ? String(options.opacity) : undefined,
      });
      const position = readLatLng(options.position);
      if (position) this.native.setLngLat(toLngLat(position));
      if (options.map instanceof OpenMap) this.setMap(options.map);
    }

    get map(): OpenMap | null {
      return this.attached;
    }

    set map(next: GoogleMapHandle | null | undefined) {
      this.setMap(next ?? null);
    }

    setMap(map: GoogleMapHandle | null): void {
      if (map instanceof OpenMap && !map.removed) {
        this.attached = map;
        this.native.addTo(map.native);
      } else {
        this.attached = null;
        this.native.remove();
      }
    }

    setPosition(position: LatLngLike): void {
      const point = readLatLng(position);
      if (point) this.native.setLngLat(toLngLat(point));
    }

    addListener(eventName: string, handler: (event?: { latLng?: LatLngObject }) => void): ListenerHandle {
      if (eventName === "click") {
        const element = this.native.getElement();
        const onClick = (event: MouseEvent) => {
          event.stopPropagation();
          lastPinPress = Date.now();
          handler();
        };
        element.addEventListener("click", onClick);
        return { remove: () => element.removeEventListener("click", onClick) };
      }
      const onMarkerEvent = () => {
        const at = this.native.getLngLat();
        handler({ latLng: latLngObject(at.lat, at.lng) });
      };
      this.native.on(eventName as "dragend", onMarkerEvent);
      return { remove: () => this.native.off(eventName as "dragend", onMarkerEvent) };
    }
  }

  class OpenPolyline implements GooglePolylineHandle {
    private readonly path: LatLngLiteral[];
    private readonly paint: Record<string, unknown>;
    private readonly z: number;
    private attached: { map: OpenMap; entry: LineEntry } | null = null;

    constructor(options: Record<string, unknown> = {}) {
      this.path = (Array.isArray(options.path) ? options.path : []).map(readLatLng).filter((point): point is LatLngLiteral => point !== null);
      this.z = typeof options.zIndex === "number" ? options.zIndex : 0;
      const icons = Array.isArray(options.icons) ? (options.icons as Array<{ icon?: IconOptions }>) : [];
      const dash = icons[0]?.icon;
      if (dash && options.strokeOpacity === 0) {
        // Google draws a dashed line as a repeated dash symbol over an invisible stroke.
        this.paint = {
          "line-color": dash.strokeColor ?? (options.strokeColor as string | undefined) ?? "#000000",
          "line-dasharray": [3, 2],
          "line-opacity": dash.strokeOpacity ?? 1,
          "line-width": 2,
        };
      } else {
        this.paint = {
          "line-color": (options.strokeColor as string | undefined) ?? "#000000",
          "line-opacity": typeof options.strokeOpacity === "number" ? options.strokeOpacity : 1,
          "line-width": typeof options.strokeWeight === "number" ? options.strokeWeight : 3,
        };
      }
      if (options.map instanceof OpenMap) this.setMap(options.map);
    }

    setMap(map: GoogleMapHandle | null): void {
      if (this.attached) {
        this.attached.map.removeLine(this.attached.entry);
        this.attached = null;
      }
      if (map instanceof OpenMap && !map.removed && this.path.length > 1) {
        this.attached = { map, entry: map.addLine(this.path, this.paint, this.z) };
      }
    }
  }

  class OpenInfoWindow implements GoogleInfoWindowHandle {
    private readonly popup: NativePopup = new maplibre.Popup({ closeButton: true, closeOnClick: true, maxWidth: "280px", offset: 12 });
    private html = "";

    setContent(content: string): void {
      this.html = content;
    }

    open(options: { anchor: GoogleMarkerHandle; map: GoogleMapHandle }): void {
      if (!(options.anchor instanceof OpenMarker) || !(options.map instanceof OpenMap) || options.map.removed) return;
      // The content is the screen's own escaped HTML, the same string Google's InfoWindow was handed.
      this.popup.setLngLat(options.anchor.native.getLngLat()).setHTML(this.html).addTo(options.map.native);
    }

    close(): void {
      this.popup.remove();
    }
  }

  class OpenLatLng {
    constructor(
      private readonly latitude: number,
      private readonly longitude: number,
    ) {}

    lat(): number {
      return this.latitude;
    }

    lng(): number {
      return this.longitude;
    }
  }

  /**
   * HEXAGONS (owner, 15 Dec 2026: "H3 hexagons"). Every hexagon a screen hands over is ONE feature of ONE
   * GeoJSON source, drawn by one `fill` layer and one `line` layer — never a source or a layer per hexagon,
   * which is what keeps a few thousand cells as cheap as one. Each feature carries its own paint, so a
   * screen's colour scale stays the screen's. A tap opens the hexagon's own escaped html in a popup.
   * The layers sit BELOW the screen's own lines (an area's outline stays readable over its cells); pins are
   * drawn above every layer anyway.
   */
  let hexSequence = 0;

  class OpenHexLayer implements MapHexLayerHandle {
    private readonly id: string;
    private hexagons: MapHexagonShape[];
    private attached: OpenMap | null = null;
    private drawn = false;
    private readonly popup: NativePopup = new maplibre.Popup({ closeButton: true, closeOnClick: true, maxWidth: "280px" });

    private readonly onClick = (event: MapLayerMouseEvent) => {
      const map = this.attached;
      const index = Number(event.features?.[0]?.properties?.index);
      const hexagon = Number.isInteger(index) ? this.hexagons[index] : undefined;
      if (!map || map.removed || !hexagon) return;
      // The pin-press window keeps a screen's own map tap (e.g. "tap to place a pin") from also firing.
      lastPinPress = Date.now();
      this.popup.setLngLat(event.lngLat).setHTML(hexagon.html).addTo(map.native);
    };

    private readonly onEnter = () => {
      if (this.attached && !this.attached.removed) this.attached.native.getCanvas().style.cursor = "pointer";
    };

    private readonly onLeave = () => {
      if (this.attached && !this.attached.removed) this.attached.native.getCanvas().style.cursor = "";
    };

    constructor(options: { hexagons?: MapHexagonShape[]; map?: GoogleMapHandle | null } = {}) {
      hexSequence += 1;
      this.id = `phoenix-hex-${hexSequence}`;
      this.hexagons = Array.isArray(options.hexagons) ? options.hexagons : [];
      if (options.map instanceof OpenMap) this.setMap(options.map);
    }

    private get fillId(): string {
      return `${this.id}-fill`;
    }

    private get lineId(): string {
      return `${this.id}-line`;
    }

    /** All the hexagons as one collection; a feature's `index` points back at the hexagon it draws. */
    private collection() {
      return {
        features: this.hexagons.map((hexagon, index) => {
          const ring = hexagon.boundary.map(([lng, lat]) => [lng, lat] as [number, number]);
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (first && last && (first[0] !== last[0] || first[1] !== last[1])) ring.push([first[0], first[1]]);
          return {
            geometry: { coordinates: [ring], type: "Polygon" as const },
            properties: { fill: hexagon.fill, fillOpacity: hexagon.fillOpacity, index, stroke: hexagon.stroke },
            type: "Feature" as const,
          };
        }),
        type: "FeatureCollection" as const,
      };
    }

    setData(hexagons: MapHexagonShape[]): void {
      this.hexagons = Array.isArray(hexagons) ? hexagons : [];
      this.popup.remove();
      const map = this.attached;
      if (!map || map.removed || !this.drawn) return;
      const source = map.native.getSource(this.id) as GeoJSONSource | undefined;
      source?.setData(this.collection() as unknown as GeoJsonData);
    }

    setMap(map: GoogleMapHandle | null): void {
      const next = map instanceof OpenMap && !map.removed ? map : null;
      if (next === this.attached) return;
      this.detach();
      if (!next) return;
      this.attached = next;
      next.whenStyled(() => {
        if (this.attached !== next || this.drawn || next.removed) return;
        const native = next.native;
        native.addSource(this.id, { data: this.collection() as unknown as GeoJsonData, type: "geojson" });
        const before = (native.getStyle().layers ?? []).find((layer) => layer.id.startsWith("phoenix-line-"))?.id;
        const fill = {
          id: this.fillId,
          paint: { "fill-color": ["get", "fill"], "fill-opacity": ["get", "fillOpacity"] },
          source: this.id,
          type: "fill",
        };
        const line = {
          id: this.lineId,
          paint: { "line-color": ["get", "stroke"], "line-opacity": 0.9, "line-width": 1 },
          source: this.id,
          type: "line",
        };
        native.addLayer(fill as unknown as LayerSpecification, before);
        native.addLayer(line as unknown as LayerSpecification, before);
        native.on("click", this.fillId, this.onClick);
        native.on("mouseenter", this.fillId, this.onEnter);
        native.on("mouseleave", this.fillId, this.onLeave);
        this.drawn = true;
      });
    }

    private detach(): void {
      const map = this.attached;
      this.attached = null;
      this.popup.remove();
      if (!map || !this.drawn) {
        this.drawn = false;
        return;
      }
      this.drawn = false;
      if (map.removed) return;
      const native = map.native;
      native.off("click", this.fillId, this.onClick);
      native.off("mouseenter", this.fillId, this.onEnter);
      native.off("mouseleave", this.fillId, this.onLeave);
      native.getCanvas().style.cursor = "";
      if (native.getLayer(this.lineId)) native.removeLayer(this.lineId);
      if (native.getLayer(this.fillId)) native.removeLayer(this.fillId);
      if (native.getSource(this.id)) native.removeSource(this.id);
    }
  }

  let areaSequence = 0;

  /**
   * THE AREAS A SCREEN MARKS (25 Dec 2026): a border and a light tint, all from one source. The tint lies under the
   * map's own words, and the borders and names under the pins, so no pin is ever hidden. A name steps aside for the pins
   * and for the other names, and with no free side it waits for a closer look: a word is never half covered.
   */
  class OpenAreaLayer implements MapAreaLayerHandle {
    private readonly id: string;
    private areas: ReadonlyArray<MapAreaShape> = [];
    private attached: OpenMap | null = null;
    private drawn = false;

    constructor(options: { map?: GoogleMapHandle | null } = {}) {
      areaSequence += 1;
      this.id = `phoenix-areas-${areaSequence}`;
      if (options.map instanceof OpenMap) this.setMap(options.map);
    }

    private collection() {
      return {
        features: this.areas.flatMap((area) => {
          if (area.polygons.length === 0) return [];
          const shape = {
            geometry: { coordinates: area.polygons, type: "MultiPolygon" as const },
            properties: { edge: area.edge },
            type: "Feature" as const,
          };
          if (!area.name) return [shape];
          return [shape, { geometry: { coordinates: middleOf(area.polygons), type: "Point" as const }, properties: { name: area.name }, type: "Feature" as const }];
        }),
        type: "FeatureCollection" as const,
      };
    }

    private layers(): Array<{ id: string } & Record<string, unknown>> {
      const line = (edge: MapAreaShape["edge"], paint: Record<string, unknown>) => ({
        filter: ["==", ["get", "edge"], edge],
        id: `${this.id}-${edge}`,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": AREA_INK, ...paint },
        source: this.id,
        type: "line",
      });
      return [
        { filter: ["==", ["get", "edge"], "outer"], id: `${this.id}-tint`, paint: { "fill-color": AREA_INK, "fill-opacity": 0.06 }, source: this.id, type: "fill" },
        line("inner", { "line-opacity": 0.75, "line-width": 1.5 }),
        line("outer", { "line-width": 3 }),
        {
          filter: ["has", "name"],
          id: `${this.id}-names`,
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Bold"],
            "text-max-width": 9,
            "text-size": 13,
            "text-variable-anchor-offset": NAME_SIDES,
          },
          paint: { "text-color": AREA_INK, "text-halo-color": "#ffffff", "text-halo-width": 2 },
          source: this.id,
          type: "symbol",
        },
      ];
    }

    setData(areas: ReadonlyArray<MapAreaShape>): void {
      this.areas = areas;
      const map = this.attached;
      if (!map || map.removed || !this.drawn) return;
      (map.native.getSource(this.id) as GeoJSONSource | undefined)?.setData(this.collection() as unknown as GeoJsonData);
    }

    setMap(map: GoogleMapHandle | null): void {
      const next = map instanceof OpenMap && !map.removed ? map : null;
      if (next === this.attached) return;
      this.detach();
      if (!next) return;
      this.attached = next;
      next.whenStyled(() => {
        if (this.attached !== next || this.drawn || next.removed) return;
        const native = next.native;
        const styled = native.getStyle().layers ?? [];
        const words = styled.find((layer) => layer.type === "symbol")?.id;
        const pins = styled.find((layer) => layer.id.startsWith("phoenix-points-"))?.id;
        native.addSource(this.id, { data: this.collection() as unknown as GeoJsonData, type: "geojson" });
        for (const layer of this.layers()) {
          native.addLayer(layer as unknown as LayerSpecification, layer.type === "fill" ? words : pins);
        }
        // Pins take no notice of words by themselves; here they hold their ground, so a name moves off them.
        if (pins) native.setLayoutProperty(pins, "icon-ignore-placement", false);
        this.drawn = true;
      });
    }

    private detach(): void {
      const map = this.attached;
      this.attached = null;
      const wasDrawn = this.drawn;
      this.drawn = false;
      if (!map || !wasDrawn || map.removed) return;
      const native = map.native;
      for (const { id } of this.layers()) if (native.getLayer(id)) native.removeLayer(id);
      if (native.getSource(this.id)) native.removeSource(this.id);
    }
  }

  let pointSequence = 0;

  /**
   * THOUSANDS OF PINS AS ONE LAYER (25 Dec 2026). A pin used to be a page element of its own, and every one of them
   * was moved by the browser on every frame of a pan: over a busy part of Cairo that is up to a thousand. Here the
   * graphics chip draws them all from one source, and each look (colour, size, count) is one small picture.
   */
  class OpenPointLayer implements MapPointLayerHandle {
    private readonly id: string;
    private readonly onPress: (id: string) => void;
    private points: ReadonlyArray<MapPointShape> = [];
    private attached: OpenMap | null = null;
    private drawn = false;
    private readonly pictures = new Set<string>();

    private readonly onDown = () => {
      // The press belongs to the pin, never to the map behind it.
      lastPinPress = Date.now();
    };

    private readonly onClick = (event: MapLayerMouseEvent) => {
      const point = this.pointOf(event);
      if (!point) return;
      lastPinPress = Date.now();
      this.onPress(point.id);
    };

    private readonly onMove = (event: MapLayerMouseEvent) => {
      const point = this.pointOf(event);
      if (!this.attached || this.attached.removed) return;
      const canvas = this.attached.native.getCanvas();
      canvas.style.cursor = point ? "pointer" : "";
      canvas.title = point?.title ?? "";
    };

    private readonly onLeave = () => {
      if (!this.attached || this.attached.removed) return;
      const canvas = this.attached.native.getCanvas();
      canvas.style.cursor = "";
      canvas.title = "";
    };

    constructor(options: { map?: GoogleMapHandle | null; onPress: (id: string) => void }) {
      pointSequence += 1;
      this.id = `phoenix-points-${pointSequence}`;
      this.onPress = options.onPress;
      if (options.map instanceof OpenMap) this.setMap(options.map);
    }

    /** The pin on top under the pointer: the layer answers its features topmost first. */
    private pointOf(event: MapLayerMouseEvent): MapPointShape | null {
      const index = Number(event.features?.[0]?.properties?.index);
      return Number.isInteger(index) ? (this.points[index] ?? null) : null;
    }

    private collection() {
      return {
        features: this.points.map((point, index) => ({
          geometry: { coordinates: [point.lng, point.lat], type: "Point" as const },
          properties: { index, order: point.zIndex, picture: pinPictureKey(point) },
          type: "Feature" as const,
        })),
        type: "FeatureCollection" as const,
      };
    }

    /** Draws the pictures these pins need and lets go of old ones once there are many. */
    private preparePictures(native: NativeMap): void {
      const wanted = new Set<string>();
      const fontFamily = getComputedStyle(native.getContainer()).fontFamily;
      for (const point of this.points) {
        const key = pinPictureKey(point);
        if (wanted.has(key)) continue;
        wanted.add(key);
        if (this.pictures.has(key)) continue;
        const picture = drawPinPicture(point, fontFamily);
        if (!picture) continue;
        if (!native.hasImage(key)) native.addImage(key, picture, { pixelRatio: PIN_PIXEL_RATIO });
        this.pictures.add(key);
      }
      if (this.pictures.size <= MOST_PIN_PICTURES) return;
      for (const key of this.pictures) {
        if (wanted.has(key)) continue;
        if (native.hasImage(key)) native.removeImage(key);
        this.pictures.delete(key);
      }
    }

    setData(points: ReadonlyArray<MapPointShape>): void {
      this.points = points;
      const map = this.attached;
      if (!map || map.removed || !this.drawn) return;
      this.preparePictures(map.native);
      (map.native.getSource(this.id) as GeoJSONSource | undefined)?.setData(this.collection() as unknown as GeoJsonData);
    }

    setMap(map: GoogleMapHandle | null): void {
      const next = map instanceof OpenMap && !map.removed ? map : null;
      if (next === this.attached) return;
      this.detach();
      if (!next) return;
      this.attached = next;
      next.whenStyled(() => {
        if (this.attached !== next || this.drawn || next.removed) return;
        const native = next.native;
        this.preparePictures(native);
        // A pin is a place, not a road: it is never simplified away, whatever the zoom.
        native.addSource(this.id, { data: this.collection() as unknown as GeoJsonData, tolerance: 0, type: "geojson" });
        const layer = {
          id: this.id,
          layout: {
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
            "icon-image": ["get", "picture"],
            "symbol-sort-key": ["get", "order"],
          },
          source: this.id,
          type: "symbol",
        };
        native.addLayer(layer as unknown as LayerSpecification);
        native.on("mousedown", this.id, this.onDown);
        native.on("touchstart", this.id, this.onDown);
        native.on("click", this.id, this.onClick);
        native.on("mousemove", this.id, this.onMove);
        native.on("mouseleave", this.id, this.onLeave);
        this.drawn = true;
      });
    }

    private detach(): void {
      const map = this.attached;
      this.attached = null;
      if (!map || !this.drawn) {
        this.drawn = false;
        return;
      }
      this.drawn = false;
      if (map.removed) return;
      const native = map.native;
      native.off("mousedown", this.id, this.onDown);
      native.off("touchstart", this.id, this.onDown);
      native.off("click", this.id, this.onClick);
      native.off("mousemove", this.id, this.onMove);
      native.off("mouseleave", this.id, this.onLeave);
      native.getCanvas().style.cursor = "";
      native.getCanvas().title = "";
      if (native.getLayer(this.id)) native.removeLayer(this.id);
      if (native.getSource(this.id)) native.removeSource(this.id);
      for (const key of this.pictures) if (native.hasImage(key)) native.removeImage(key);
      this.pictures.clear();
    }
  }

  return {
    AreaLayer: OpenAreaLayer,
    HexLayer: OpenHexLayer,
    InfoWindow: OpenInfoWindow,
    LatLng: OpenLatLng,
    LatLngBounds: OpenBounds,
    Map: OpenMap,
    Marker: OpenMarker,
    PointLayer: OpenPointLayer,
    Polyline: OpenPolyline,
    SymbolPath: { CIRCLE },
  };
}

let apiPromise: Promise<GoogleMapsApi> | null = null;

/**
 * The map engine, loaded once per page. It rejects with a sentence a person can read when this browser
 * cannot draw a map at all (WebGL switched off), so every screen keeps its own "the map could not load".
 */
export function loadOpenMap(): Promise<GoogleMapsApi> {
  apiPromise ??= (async () => {
    if (!canDrawWebGl()) throw new Error("This browser cannot draw the map (its graphics support, WebGL, is switched off).");
    return buildApi(await loadMapLibre());
  })().catch((error) => {
    apiPromise = null;
    throw error;
  });
  return apiPromise;
}
