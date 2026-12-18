"use client";

/**
 * Egypt Live's drawing: deck.gl columns and trails over the one map engine (`@/lib/maps/open-map`).
 *
 * 🔴 THIS FILE IS THE ONLY DOOR TO deck.gl, AND IT IS REACHED ONLY THROUGH `import("./egypt-live-scene")`.
 * The library is several hundred kilobytes, so nothing may import it statically: a person who never opens
 * Egypt Live never downloads it.
 *
 * Flat colour throughout — a matte material with no shine. Heights are counted in PIXELS and turned into metres
 * at the zoom of the moment, so a column keeps its height on the screen as the map comes closer.
 */

import type { Layer, PickingInfo } from "@deck.gl/core";
import { ColumnLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";

import {
  metresPerPixel,
  namesThatFit,
  peopleShare,
  peopleStep,
  trailAt,
  visitFreshness,
  type EgyptLiveCell,
  type EgyptLivePeople,
  type EgyptLiveStop,
} from "@/lib/egypt-live/rules";
import { MY_MAP_LAYER_COLOUR } from "@/lib/phoenix-crm/my-map-rules";

type Rgba = [number, number, number, number];

/** One area as the scene draws it. `share` is its height, 0 to 1 of the tallest. */
export type SceneColumn = { id: string; name: string; at: [number, number]; share: number; colour: string; tip: string };

export type ScenePick = { kind: "area"; id: string } | { kind: "person"; person: number } | null;

export type SceneState = {
  zoom: number;
  /** The tallest column, in pixels. */
  tallest: number;
  /** `key` names the set: another line is another set, whose columns rise afresh; another month moves the same ones. */
  sales: { key: string; columns: SceneColumn[]; picked: string | null } | null;
  visits: { minute: number; byPerson: ReadonlyMap<number, EgyptLiveStop[]>; stops: EgyptLiveStop[]; picked: number | null } | null;
  /** `flat`: a pale ground under the other two views; otherwise standing hexagons. */
  people: { data: EgyptLivePeople; peak: number; flat: boolean } | null;
};

export type EgyptScene = { overlay: unknown; draw(state: SceneState): void };

const MATTE = { ambient: 0.62, diffuse: 0.5, shininess: 1, specularColor: [0, 0, 0] as [number, number, number] };
const INK: Rgba = [15, 23, 42, 255];
const ORANGE: Rgba = [234, 88, 12, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const FONT = '"Segoe UI", Arial, sans-serif';

function rgba(hex: string, alpha = 255): Rgba {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255, alpha];
}

const LIST_RGBA = { AM: rgba(MY_MAP_LAYER_COLOUR.AM), PM: rgba(MY_MAP_LAYER_COLOUR.PM), Pharmacy: rgba(MY_MAP_LAYER_COLOUR.Pharmacy) };

/** A column's half-width in pixels: slim over the whole country, wider as the areas move apart. */
function columnRadius(zoom: number): number {
  return Math.max(6, Math.min(20, 6 + (zoom - 6) * 2.4));
}

function salesLayers(sales: NonNullable<SceneState["sales"]>, zoom: number, tallest: number): Layer[] {
  const metres = metresPerPixel(zoom);
  const named = namesThatFit(
    [...sales.columns].filter((column) => column.share > 0).sort((a, b) => Number(b.id === sales.picked) - Number(a.id === sales.picked) || b.share - a.share),
    zoom,
    (column) => column.share * tallest,
  );
  return [
    new ColumnLayer<SceneColumn>({
      // A square column, its sides along the streets' own grid: the square-edge rule holds in 3D too.
      angle: 45,
      data: sales.columns,
      diskResolution: 4,
      elevationScale: metres * tallest,
      extruded: true,
      getElevation: (column) => column.share,
      getFillColor: (column) => rgba(column.colour, sales.picked && sales.picked !== column.id ? 90 : 245),
      getPosition: (column) => column.at,
      id: `egypt-sales-${sales.key}`,
      material: MATTE,
      pickable: true,
      radius: columnRadius(zoom),
      radiusUnits: "pixels",
      transitions: { getElevation: { duration: 700, enter: () => [0] }, getFillColor: 500 },
      updateTriggers: { getFillColor: [sales.picked, sales.columns], getElevation: [sales.columns] },
    }),
    new TextLayer<SceneColumn>({
      background: true,
      backgroundPadding: [5, 2, 5, 3],
      characterSet: "auto",
      data: named,
      fontFamily: FONT,
      fontWeight: 700,
      getAlignmentBaseline: "bottom",
      getBackgroundColor: (column) => (column.id === sales.picked ? INK : [255, 255, 255, 235]),
      getColor: (column) => (column.id === sales.picked ? WHITE : INK),
      getPixelOffset: [0, -8],
      getPosition: (column) => [column.at[0], column.at[1], column.share * tallest * metres],
      getSize: 12,
      getText: (column) => column.name,
      id: "egypt-sales-names",
      // A name is read before anything else, so no column in front of it may cover it.
      parameters: { depthCompare: "always" },
      updateTriggers: { getBackgroundColor: sales.picked, getColor: sales.picked, getPosition: [zoom, tallest] },
    }),
  ];
}

/** What a visit keeps of its height once its first minutes are over, so the finished day still stands. */
const VISIT_STANDS = 0.32;

type Trail = { person: number; path: Array<[number, number]>; at: [number, number] };

function visitLayers(visits: NonNullable<SceneState["visits"]>, zoom: number, tallest: number): Layer[] {
  const { byPerson, minute, picked, stops } = visits;
  const trails: Trail[] = [];
  for (const [person, own] of byPerson) {
    const trail = trailAt(person, own, minute);
    if (trail) trails.push(trail);
  }
  const made = stops.filter((stop) => stop.minute <= minute);
  const quiet = (person: number) => picked !== null && picked !== person;
  return [
    new PathLayer<Trail>({
      capRounded: false,
      data: trails.filter((trail) => trail.path.length > 1),
      getColor: (trail) => (trail.person === picked ? ORANGE : [51, 65, 85, quiet(trail.person) ? 26 : 105]),
      getPath: (trail) => trail.path,
      getWidth: (trail) => (trail.person === picked ? 3.5 : 1.6),
      id: "egypt-trails",
      pickable: true,
      widthUnits: "pixels",
    }),
    new ScatterplotLayer<EgyptLiveStop>({
      billboard: true,
      data: made,
      getFillColor: (stop) => {
        const [r, g, b] = LIST_RGBA[stop.list];
        return [r, g, b, quiet(stop.person) ? 40 : 235];
      },
      getPosition: (stop) => stop.at,
      getRadius: (stop) => (stop.person === picked ? 6 : 3.6),
      id: "egypt-stops",
      pickable: true,
      radiusUnits: "pixels",
    }),
    // A visit stands up the moment it is made, then settles to a third of that: every visit the same height.
    new ColumnLayer<EgyptLiveStop>({
      angle: 45,
      data: made,
      diskResolution: 4,
      elevationScale: metresPerPixel(zoom) * tallest * 0.45,
      extruded: true,
      getElevation: (stop) => VISIT_STANDS + (1 - VISIT_STANDS) * visitFreshness(stop.minute, minute),
      getFillColor: (stop) => {
        const [r, g, b] = LIST_RGBA[stop.list];
        return [r, g, b, quiet(stop.person) ? 60 : 245];
      },
      getPosition: (stop) => stop.at,
      id: "egypt-fresh-visits",
      material: MATTE,
      pickable: true,
      radius: 4,
      radiusUnits: "pixels",
    }),
    new ScatterplotLayer<Trail>({
      billboard: true,
      data: trails,
      getFillColor: (trail) => (trail.person === picked ? ORANGE : [15, 23, 42, quiet(trail.person) ? 50 : 255]),
      getLineColor: WHITE,
      getLineWidth: 1.5,
      getPosition: (trail) => trail.at,
      getRadius: (trail) => (trail.person === picked ? 7 : 4.5),
      id: "egypt-people-moving",
      lineWidthUnits: "pixels",
      pickable: true,
      radiusUnits: "pixels",
      stroked: true,
    }),
  ];
}

function peopleLayer(people: NonNullable<SceneState["people"]>, zoom: number, tallest: number): Layer {
  const { data, flat, peak } = people;
  return new ColumnLayer<EgyptLiveCell>({
    angle: data.angle,
    coverage: 0.94,
    data: data.cells,
    diskResolution: 6,
    elevationScale: metresPerPixel(zoom) * tallest,
    extruded: !flat,
    getElevation: (cell) => peopleShare(cell[2], peak),
    getFillColor: (cell) => rgba(peopleStep(cell[2]).colour, flat ? 110 : 245),
    getPosition: (cell) => [cell[0], cell[1]],
    id: flat ? "egypt-population-ground" : "egypt-population",
    material: MATTE,
    pickable: !flat,
    radius: data.radiusMeters,
    stroked: false,
  });
}

const TIP_STYLE = {
  backgroundColor: "#ffffff",
  border: "1px solid #cbd5e1",
  borderRadius: "0",
  color: "#0f172a",
  fontFamily: FONT,
  fontSize: "12px",
  lineHeight: "1.5",
  maxWidth: "260px",
  padding: "8px 10px",
  whiteSpace: "pre-line",
};

/**
 * `words` turns what is under the pointer into the tooltip's lines. They are written as TEXT, never as html, so
 * a customer's own name can never be read as markup.
 */
export function createEgyptScene(options: {
  onPick: (pick: ScenePick) => void;
  stopWords: (stop: EgyptLiveStop) => string;
  personWords: (person: number) => string;
  cellWords: (cell: EgyptLiveCell) => string;
}): EgyptScene {
  const read = (info: PickingInfo): { tip: string; pick: ScenePick } | null => {
    const id = info.layer?.id ?? "";
    if (!info.object) return null;
    if (id.startsWith("egypt-sales-")) {
      const column = info.object as SceneColumn;
      return { pick: { id: column.id, kind: "area" }, tip: column.tip };
    }
    if (id === "egypt-stops" || id === "egypt-fresh-visits") {
      const stop = info.object as EgyptLiveStop;
      return { pick: { kind: "person", person: stop.person }, tip: options.stopWords(stop) };
    }
    if (id === "egypt-trails" || id === "egypt-people-moving") {
      const trail = info.object as Trail;
      return { pick: { kind: "person", person: trail.person }, tip: options.personWords(trail.person) };
    }
    if (id === "egypt-population") return { pick: null, tip: options.cellWords(info.object as EgyptLiveCell) };
    return null;
  };

  const overlay = new MapboxOverlay({
    getCursor: ({ isDragging, isHovering }) => (isDragging ? "grabbing" : isHovering ? "pointer" : "grab"),
    getTooltip: (info) => {
      const found = read(info);
      return found ? { style: TIP_STYLE, text: found.tip } : null;
    },
    interleaved: false,
    layers: [],
    onClick: (info) => options.onPick(read(info)?.pick ?? null),
    // A finger is wider than a pointer: a tap this near a thin column or dot still finds it.
    pickingRadius: 8,
  });

  return {
    draw(state) {
      const layers: Layer[] = [];
      if (state.people) layers.push(peopleLayer(state.people, state.zoom, state.tallest));
      if (state.sales) layers.push(...salesLayers(state.sales, state.zoom, state.tallest));
      if (state.visits) layers.push(...visitLayers(state.visits, state.zoom, state.tallest));
      overlay.setProps({ layers });
    },
    overlay,
  };
}
