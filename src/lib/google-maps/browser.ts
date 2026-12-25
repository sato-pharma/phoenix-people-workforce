"use client";

/**
 * The map surface every interactive Phoenix map is written against — Google-shaped names, because the
 * screens were first written for Google Maps. Since 14 Dec 2026 nothing here talks to Google: the
 * objects are built by `@/lib/maps/open-map` (MapLibre drawing OpenFreeMap's free tiles), loaded with
 * `loadOpenMap()`. Geocoding, Places and Routes are server-side and live in `./server.ts`.
 */

type GoogleLatLngLiteral = { lat: number; lng: number };

export type GoogleMapHandle = {
  fitBounds(bounds: GoogleLatLngBoundsHandle, padding?: number): void;
  setCenter?(latLng: GoogleLatLngLiteral): void;
  setZoom?(zoom: number): void;
  /** Moves the camera smoothly, tilt and turn included. Zoom is in Google's numbers, like everywhere here. */
  flyTo?(view: MapCameraView): void;
  /** Puts a drawing of the screen's own (Egypt Live's deck.gl columns) over the map; `remove` takes it off. */
  addOverlay?(overlay: unknown): { remove(): void };
  /** Lets go of the map when its screen closes: a browser keeps only so many drawings at once. */
  release?(): void;
};

/** Where a tilted map looks from. */
export type MapCameraView = { center: GoogleLatLngLiteral; zoom: number; pitch?: number; bearing?: number };

export type GoogleLatLngBoundsHandle = {
  extend(position: GoogleLatLngLiteral | unknown): void;
};

export type GoogleMarkerHandle = {
  addListener?(eventName: string, handler: () => void): void;
  map?: GoogleMapHandle | null;
  setMap?(map: GoogleMapHandle | null): void;
};

export type GoogleInfoWindowHandle = {
  open(options: { anchor: GoogleMarkerHandle; map: GoogleMapHandle }): void;
  setContent(content: string): void;
};

export type GooglePolylineHandle = {
  setMap(map: GoogleMapHandle | null): void;
};

/**
 * One hexagon a screen hands the map: its closed ring as [lng, lat] pairs, its paint, and the screen's own
 * ESCAPED html for the popup a tap opens.
 */
export type MapHexagonShape = {
  id: string;
  boundary: Array<[number, number]>;
  fill: string;
  fillOpacity: number;
  stroke: string;
  html: string;
};

/** Every hexagon of a screen, drawn as ONE layer (never one per hexagon). */
export type MapHexLayerHandle = {
  setData(hexagons: MapHexagonShape[]): void;
  setMap(map: GoogleMapHandle | null): void;
};

/** One square pin of a `PointLayer`: where it stands, how it looks, and what the pointer reads over it. */
export type MapPointShape = {
  /** Handed back when the pin is pressed. */
  id: string;
  lat: number;
  lng: number;
  /** The square's side, in pixels, before its outline. */
  side: number;
  fill: string;
  stroke: string;
  strokeWeight: number;
  /** A count or a tick written in the middle. */
  label?: { color: string; text: string };
  title: string;
  /** Higher is drawn on top. */
  zIndex: number;
};

/** Every pin of a screen, drawn as ONE layer by the graphics chip (never one page element per pin). */
export type MapPointLayerHandle = {
  setData(points: ReadonlyArray<MapPointShape>): void;
  setMap(map: GoogleMapHandle | null): void;
};

/** One area marked on the map: its border, a light tint inside it, and its name where one is given. */
export type MapAreaShape = {
  /** "outer" is the thick border, "inner" a thin one inside it. */
  edge: "inner" | "outer";
  name: string | null;
  /** Each piece: its closed border as [lng, lat] pairs, then any hole in it. */
  polygons: Array<Array<Array<[number, number]>>>;
};

/** Every area of a screen, drawn under its pins. It takes no press: the pins and the map keep theirs. */
export type MapAreaLayerHandle = {
  setData(areas: ReadonlyArray<MapAreaShape>): void;
  setMap(map: GoogleMapHandle | null): void;
};

type GoogleHeatmapLayerHandle = {
  setMap(map: GoogleMapHandle | null): void;
  setData(data: unknown): void;
  set(key: string, value: unknown): void;
};

type GoogleGeocoderResult = {
  results: Array<{ geometry: { location: unknown } }>;
};

export type GoogleMapsApi = {
  /** The open map engine's layer for the areas a screen marks. Google never had one, so it is optional. */
  AreaLayer?: new (options: { map?: GoogleMapHandle | null }) => MapAreaLayerHandle;
  Geocoder?: new () => { geocode(input: { address: string }): Promise<GoogleGeocoderResult> };
  /** The open map engine's hexagon layer (H3 cells). Google never had one, so it is optional. */
  HexLayer?: new (options: { hexagons?: MapHexagonShape[]; map?: GoogleMapHandle | null }) => MapHexLayerHandle;
  InfoWindow?: new () => GoogleInfoWindowHandle;
  LatLngBounds?: new () => GoogleLatLngBoundsHandle;
  Map?: new (element: HTMLDivElement, options: Record<string, unknown>) => GoogleMapHandle;
  Marker?: new (options: Record<string, unknown>) => GoogleMarkerHandle;
  /** The open map engine's layer for thousands of pins. Google never had one, so it is optional. */
  PointLayer?: new (options: { map?: GoogleMapHandle | null; onPress: (id: string) => void }) => MapPointLayerHandle;
  Polyline?: new (options: Record<string, unknown>) => GooglePolylineHandle;
  SymbolPath?: { CIRCLE: unknown };
  /** Core LatLng constructor (used as HeatmapLayer point locations). */
  LatLng?: new (lat: number, lng: number) => unknown;
  importLibrary?: (library: string) => Promise<Record<string, unknown>>;
  marker?: {
    AdvancedMarkerElement?: new (options: Record<string, unknown>) => GoogleMarkerHandle;
  };
  /** Visualization library — part of core Maps JS (NOT Places). May be absent if blocked. */
  visualization?: {
    HeatmapLayer?: new (options: Record<string, unknown>) => GoogleHeatmapLayerHandle;
  };
};

export async function importGoogleLibrary<T extends Record<string, unknown>>(
  googleMaps: GoogleMapsApi,
  library: string,
  fallback: T,
): Promise<T> {
  if (!googleMaps.importLibrary) return fallback;
  return (await googleMaps.importLibrary(library)) as T;
}
