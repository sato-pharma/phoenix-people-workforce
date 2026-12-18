"use client";

import type {
  GoogleMapHandle,
  GoogleMapsApi,
  MapHexagonShape,
  MapHexLayerHandle,
} from "@/lib/google-maps/browser";
import { loadGoogleMaps } from "@/lib/google-maps/google-map-loader";
import { loadOpenMap } from "@/lib/maps/open-map";

/**
 * THE TERRITORY MAP'S ENGINE — Google Maps, with the free map behind it (owner, 17 Dec 2026: "make the
 * territory management use google maps", chosen as "Google on this screen only").
 *
 * Territory Management and Talent Acquisition's hiring map draw on Google's own Maps JavaScript API.
 * Every other interactive map keeps `loadOpenMap()` (his 14 Dec ruling, which cut the Google bill), and
 * the public territory link keeps it too: a link anyone can open would be a Google load nobody inside
 * the company chose to spend.
 *
 * Google is tried FIRST, and the free map is the fallback, never a blank box: no browser key, a script
 * that fails to load, or a key Google refuses all land on `loadOpenMap()`, which hands the screens the
 * same Google-shaped objects. A refusal Google reports only after the map has drawn arrives through
 * `onGoogleMapsAuthFailure`, and the screen calls this again with `preferGoogle: false`.
 *
 * Google has no hexagon layer, so one is built here on `google.maps.Data` with the open engine's
 * `HexLayer` contract: ONE layer for every cell, the screen's own escaped html in the popup a tap opens.
 */

export type TerritoryMapEngineName = "google" | "open";

export type TerritoryMapEngine = { api: GoogleMapsApi; engine: TerritoryMapEngineName };

type LatLngEvent = { latLng?: unknown };

type GoogleDataFeature = { getId(): string | number | undefined };

type GoogleDataLayer = {
  addGeoJson(geoJson: unknown): unknown;
  addListener(eventName: string, handler: (event: LatLngEvent & { feature: GoogleDataFeature }) => void): unknown;
  forEach(callback: (feature: GoogleDataFeature) => void): void;
  remove(feature: GoogleDataFeature): void;
  setMap(map: GoogleMapHandle | null): void;
  setStyle(style: (feature: GoogleDataFeature) => Record<string, unknown>): void;
};

type GoogleInfoWindow = {
  close(): void;
  open(options: { map: GoogleMapHandle }): void;
  setContent(content: string): void;
  setPosition(position: unknown): void;
};

type GoogleHexApi = GoogleMapsApi & {
  Data?: new () => GoogleDataLayer;
};

/** Google's hexagon layer: every cell in one `google.maps.Data`, painted per cell, a popup on tap. */
export function googleHexLayerClass(api: GoogleHexApi): GoogleMapsApi["HexLayer"] {
  const MaybeDataLayer = api.Data;
  const InfoWindow = api.InfoWindow as unknown as (new () => GoogleInfoWindow) | undefined;
  if (!MaybeDataLayer) return undefined;
  // Re-bound after the check: a narrowing does not carry into the class body below.
  const DataLayer = MaybeDataLayer;

  return class GoogleHexLayer implements MapHexLayerHandle {
    private readonly data: GoogleDataLayer;
    private readonly shapes = new Map<string, MapHexagonShape>();
    private info: GoogleInfoWindow | null = null;
    private map: GoogleMapHandle | null = null;

    constructor(options: { hexagons?: MapHexagonShape[]; map?: GoogleMapHandle | null }) {
      this.data = new DataLayer();
      this.data.setStyle((feature) => {
        const shape = this.shapes.get(String(feature.getId()));
        return {
          clickable: true,
          fillColor: shape?.fill ?? "#94a3b8",
          fillOpacity: shape?.fillOpacity ?? 0,
          strokeColor: shape?.stroke ?? "#94a3b8",
          strokeOpacity: 0.6,
          strokeWeight: 1,
          zIndex: 0,
        };
      });
      this.data.addListener("click", (event) => {
        const shape = this.shapes.get(String(event.feature.getId()));
        if (!shape || !this.map || !InfoWindow) return;
        this.info ??= new InfoWindow();
        this.info.setContent(shape.html);
        this.info.setPosition(event.latLng);
        this.info.open({ map: this.map });
      });
      this.setData(options.hexagons ?? []);
      this.setMap(options.map ?? null);
    }

    setData(hexagons: MapHexagonShape[]): void {
      const old: GoogleDataFeature[] = [];
      this.data.forEach((feature) => old.push(feature));
      for (const feature of old) this.data.remove(feature);
      this.shapes.clear();
      for (const hexagon of hexagons) this.shapes.set(hexagon.id, hexagon);
      this.data.addGeoJson({
        features: hexagons.map((hexagon) => ({
          geometry: { coordinates: [hexagon.boundary], type: "Polygon" },
          id: hexagon.id,
          properties: {},
          type: "Feature",
        })),
        type: "FeatureCollection",
      });
    }

    setMap(map: GoogleMapHandle | null): void {
      this.map = map;
      if (!map) this.info?.close();
      this.data.setMap(map);
    }
  };
}

export async function loadTerritoryMapEngine(
  browserKey: string | null,
  options: { preferGoogle?: boolean } = {},
): Promise<TerritoryMapEngine> {
  const key = browserKey?.trim() ?? "";
  if (key && options.preferGoogle !== false) {
    try {
      const api = (await loadGoogleMaps(key)) as GoogleHexApi;
      return { api: { ...api, HexLayer: googleHexLayerClass(api) }, engine: "google" };
    } catch {
      // Google could not draw here; the free map below always can.
    }
  }
  return { api: await loadOpenMap(), engine: "open" };
}
