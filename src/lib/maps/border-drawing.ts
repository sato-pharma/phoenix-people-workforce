"use client";

import type { GoogleMapHandle } from "@/lib/google-maps/browser";
import type { BorderRing, BrickBorder } from "@/lib/territory-management/brick-border-rules";

/**
 * DRAWING A BORDER ON THE MAP — the one door to Terra Draw (item 319 of the free integrations, 26 Dec 2026).
 *
 * Terra Draw puts corners on a shape and lets a person drag them, on whichever map is under it. Territory
 * Management draws on Google with the free map behind it (`territory-map-engine.ts`), so both of Terra Draw's
 * adapters are here, and the map handed in says which one it is: the free engine's map carries its own MapLibre
 * map as `native`, Google's does not.
 *
 * 🔴 THE LIBRARY LOADS ONLY WHEN A BORDER IS EDITED, through `import()`, the way `loadH3Cells()` loads H3.
 */

export type BorderDrawing = {
  /** Start drawing one more piece: every tap is a corner, and a tap on the first corner closes it. */
  addPiece(): void;
  /** Throw away everything on the map and start the border again from nothing. */
  startAgain(): void;
  /** The outer ring of every finished piece now on the map, [lng, lat]. */
  pieces(): BorderRing[];
  /** Take the drawing off the map. */
  stop(): void;
};

const COLOUR = "#111827";
const PAPER = "#ffffff";
/** Google asks for an id on the map's box; one is given only when the box has none. */
const MAP_BOX_ID = "phx-territory-map-box";

type NativeMapHolder = { native?: unknown };
type GoogleMapBox = { getDiv(): HTMLElement };

/** The outer ring with its last corner on its first, which is how the tool reads a finished shape. */
function outerRings(border: BrickBorder | null): BorderRing[] {
  return (border ?? []).map(([outer]) => outer.map(([lng, lat]) => [lng, lat] as [number, number])).filter((ring) => ring.length >= 4);
}

async function adapterFor(map: GoogleMapHandle) {
  const native = (map as NativeMapHolder).native;
  if (native) {
    const { TerraDrawMapLibreGLAdapter } = await import("terra-draw-maplibre-gl-adapter");
    return new TerraDrawMapLibreGLAdapter({ map: native as import("maplibre-gl").Map });
  }
  const lib = (window as unknown as { google?: { maps?: unknown } }).google?.maps;
  if (!lib) throw new Error("The map is not ready to be drawn on.");
  const box = (map as unknown as GoogleMapBox).getDiv();
  if (!box.id) box.id = MAP_BOX_ID;
  const { TerraDrawGoogleMapsAdapter } = await import("terra-draw-google-maps-adapter");
  type Config = ConstructorParameters<typeof TerraDrawGoogleMapsAdapter>[0];
  // Its own data layer, so the border never mixes with the hexagons the same map may be showing.
  return new TerraDrawGoogleMapsAdapter({ isolatedData: true, lib: lib as Config["lib"], map: map as unknown as Config["map"] });
}

/** Put a border on the map ready to be changed, or an empty drawing when the brick has none. */
export async function startBorderDrawing(options: {
  border: BrickBorder | null;
  map: GoogleMapHandle;
  /** Called when a piece is finished or changed, and when the drawing goes back to moving corners. */
  onChange: (state: { drawing: boolean; pieces: number }) => void;
}): Promise<BorderDrawing> {
  const { border, map, onChange } = options;
  const [{ TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode }, adapter] = await Promise.all([import("terra-draw"), adapterFor(map)]);

  const draw = new TerraDraw({
    adapter,
    modes: [
      new TerraDrawPolygonMode({
        styles: { fillColor: COLOUR, fillOpacity: 0.12, outlineColor: COLOUR, outlineWidth: 3, closingPointColor: COLOUR, closingPointOutlineColor: PAPER, closingPointOutlineWidth: 2, closingPointWidth: 7 },
      }),
      new TerraDrawSelectMode({
        flags: { polygon: { feature: { coordinates: { deletable: true, draggable: true, midpoints: true }, draggable: false } } },
        styles: {
          midPointColor: PAPER,
          midPointOutlineColor: COLOUR,
          midPointOutlineWidth: 2,
          midPointWidth: 4,
          selectedPolygonColor: COLOUR,
          selectedPolygonFillOpacity: 0.12,
          selectedPolygonOutlineColor: COLOUR,
          selectedPolygonOutlineWidth: 3,
          selectionPointColor: COLOUR,
          selectionPointOutlineColor: PAPER,
          selectionPointOutlineWidth: 2,
          selectionPointWidth: 7,
        },
      }),
    ],
  });

  const pieces = (): BorderRing[] =>
    draw
      .getSnapshot()
      .filter((feature) => feature.geometry.type === "Polygon" && feature.properties.currentlyDrawing !== true)
      .map((feature) => (feature.geometry.coordinates as number[][][])[0].map(([lng, lat]) => [lng, lat] as [number, number]))
      .filter((ring) => ring.length >= 4);

  let drawing = false;
  const report = () => onChange({ drawing, pieces: pieces().length });

  const moveCorners = (id?: string | number) => {
    drawing = false;
    draw.setMode("select");
    if (id !== undefined && draw.hasFeature(id)) draw.selectFeature(id);
    report();
  };
  const addPiece = () => {
    drawing = true;
    draw.setMode("polygon");
    report();
  };

  // Google's adapter can take a drawing only after its overlay is on the map, so it is told when to begin.
  await new Promise<void>((resolve) => {
    draw.on("ready", () => resolve());
    draw.start();
  });

  draw.on("finish", (id, context) => {
    if (context.mode === "polygon") moveCorners(id);
    else report();
  });

  // A piece taken off with the Delete key changes how many are left.
  draw.on("change", (_ids, type) => {
    if (type === "delete" && !drawing) report();
  });

  const rings = outerRings(border);
  if (rings.length === 0) addPiece();
  else {
    draw.addFeatures(rings.map((ring) => ({ geometry: { coordinates: [ring], type: "Polygon" as const }, properties: { mode: "polygon" }, type: "Feature" as const })));
    const largest = draw
      .getSnapshot()
      .filter((feature) => feature.geometry.type === "Polygon")
      .sort((a, b) => (b.geometry.coordinates as number[][][])[0].length - (a.geometry.coordinates as number[][][])[0].length)[0];
    moveCorners(largest?.id);
  }

  return {
    addPiece,
    pieces,
    startAgain: () => {
      draw.clear();
      addPiece();
    },
    stop: () => {
      if (draw.enabled) draw.stop();
    },
  };
}
