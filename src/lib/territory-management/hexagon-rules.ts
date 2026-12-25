/**
 * Territory Management — the hexagon view's rules, with no I/O (owner, 15 Dec 2026: "Egypt cut into equal
 * hexagons, each showing its AM, PM and pharmacy customers as three separate counts, so empty hexagons next to
 * busy ones show the gaps — and where a new rep should live. Admin only.").
 *
 * The server (`hexagons.ts`) reads the line's areas, their bricks and the Phoenix CRM pins of the territories
 * in those areas; this turns them into hexagons. The cell functions come in as arguments, so these rules are
 * tested without the H3 library.
 *
 * 🔒 AM · PM · PHARMACIES ARE THREE COUNTS APART (`.claude/rules/crm.md`). A hexagon carries `am`, `pm` and
 * `pharmacy` side by side and NO total: no field, no label, no colour scale adds them. The map is coloured by
 * ONE chosen list at a time, and the popup prints the three figures next to each other.
 *
 * 🔴 A CUSTOMER IS COUNTED ONCE PER HEXAGON AND LIST. Two places of one doctor in the same hexagon are one
 * doctor there; the list is the PIN's layer (`mapLayerOf`: the session the place is seated in, a pharmacy
 * always a pharmacy), decided once in `my-map-rules.ts` and never re-derived here.
 *
 * 🔴 ONLY COUNTS LEAVE THE SERVER. `TERRITORY_HEXAGON_KEYS` is a hexagon's whole allow-list: no customer's
 * name, id or point is in it.
 *
 * 🔴 TWO OPEN-DATA FACTS RIDE BESIDE THEM, NEVER INSIDE THEM (owner, 15 Dec 2026: "Kontur Population (H3) ·
 * Overture Maps Places"). `population` (Kontur, CC BY 4.0) and `openPharmacies` (the pharmacies the Overture
 * open map knows) are MARKET facts: the map may be coloured by one of them, and the popup prints them on their
 * own line, but nothing adds them to, or subtracts them from, AM, PM or Pharmacies. The open map knows only a
 * small share of Egypt's pharmacies, so the screen calls it "on the open map", never a market total.
 *
 * 🔴 NEW BUILDINGS ARE A THIRD MARKET FACT, HELD TO THE SAME RULE (owner, 24 Dec 2026). `newBuildings` is the
 * hexagon's rise from June 2016 to June 2023 on ground that was open or nearly open in 2016
 * (`building-growth-rules.ts`): a net figure, so it can be below zero. It is read apart from the two facts above and has its own flag, so one can fail without the other.
 *
 * 🔴 EMPTY HEXAGONS ARE THE POINT. Every cell whose centre lies inside a selected area's outline is returned,
 * nobody in it or not; a hexagon with a customer or a brick outside every outline is returned too, so nothing
 * counted is dropped.
 */

import { MY_MAP_LAYER_COLOUR, MY_MAP_LAYER_LABEL, type MyMapLayer, type PerList } from "@/lib/phoenix-crm/my-map-rules";
import { TERRITORY_TIER, type OrgSeat } from "@/lib/phoenix-crm/scope";
import {
  BUILDING_FIRST_YEAR,
  BUILDING_LAST_YEAR,
  BUILDING_SOURCE,
  type BuildingFigures,
  buildingGain,
  buildingGainText,
} from "@/lib/territory-management/building-growth-rules";

/** About 5 km² a hexagon — a few streets in a city, a village and its fields in the delta. */
export const TERRITORY_HEX_RESOLUTION = 7;

/** More empty cells than this is a selection too wide to draw cell by cell; only the occupied ones are drawn. */
export const TERRITORY_HEX_COVER_LIMIT = 20_000;

export type TerritoryHexagon = {
  cell: string;
  /** Closed ring of [lng, lat]. */
  boundary: Array<[number, number]>;
  am: number;
  pm: number;
  pharmacy: number;
  bricks: number;
  /** People living in the hexagon (Kontur Population, 2026-12-01). 0 when the open data could not be read. */
  population: number;
  /** Pharmacies the Overture open map knows in the hexagon (release 2026-11-18.0) — a market fact, never a customer count. */
  openPharmacies: number;
  /** Buildings gained from June 2016 to June 2023 on ground open or nearly open in 2016 (Google Open Buildings) — a market fact too. */
  newBuildings: number;
};

/** A hexagon's whole allow-list. Three customer counts, the bricks and the three open-data facts — no total of any of them. */
export const TERRITORY_HEXAGON_KEYS = ["cell", "boundary", "am", "pm", "pharmacy", "bricks", "population", "openPharmacies", "newBuildings"] as const;

/** What the map can be coloured by: one customer list, or one of the three open-data facts — always ONE. */
export type HexagonColourBy = MyMapLayer | HexagonOpenFact;
export type HexagonOpenFact = "Population" | "OpenPharmacies" | "NewBuildings";

export const HEXAGON_OPEN_DATA: readonly ("Population" | "OpenPharmacies")[] = ["Population", "OpenPharmacies"];

export const HEXAGON_COLOUR_BY_LABEL: Record<HexagonColourBy, string> = {
  ...MY_MAP_LAYER_LABEL,
  Population: "Population",
  OpenPharmacies: "Pharmacies on the open map",
  NewBuildings: "New buildings",
};

/** Flat colours: the three lists keep My map's own; the three open-data facts get their own, unlike any list's. */
export const HEXAGON_COLOUR: Record<HexagonColourBy, string> = {
  ...MY_MAP_LAYER_COLOUR,
  Population: "#9f1239",
  OpenPharmacies: "#4d7c0f",
  NewBuildings: "#6b21a8",
};

/** Where each open-data fact comes from, printed under the legend when the map is coloured by it. */
export const HEXAGON_OPEN_DATA_SOURCE: Record<HexagonOpenFact, string> = {
  Population: "People per hexagon from Kontur Population (1 Dec 2026, CC BY 4.0).",
  OpenPharmacies:
    "Pharmacies from Overture Maps Places (18 Nov 2026). The open map knows only part of Egypt's pharmacies, so a low number is not proof that a hexagon has few.",
  NewBuildings: `Built from June ${BUILDING_FIRST_YEAR} to June ${BUILDING_LAST_YEAR} on ground that was open or nearly open in ${BUILDING_FIRST_YEAR}. ${BUILDING_SOURCE}`,
};

/** What the legend's steps count. */
export const HEXAGON_OPEN_DATA_LEGEND: Record<HexagonOpenFact, string> = {
  Population: "People in a hexagon:",
  OpenPharmacies: "Pharmacies on the open map in a hexagon:",
  NewBuildings: `New buildings in a hexagon, ${BUILDING_FIRST_YEAR} to ${BUILDING_LAST_YEAR}:`,
};

function isList(by: HexagonColourBy): by is MyMapLayer {
  return by === "AM" || by === "PM" || by === "Pharmacy";
}

/** Fewer new buildings than this in five square kilometres is not worth a hexagon of its own outside the outline. */
export const GROWTH_HEXAGON_MIN = 10;

export type TerritoryHexagonView = {
  /** A source could not be read: the screen says so in words and draws no hexagon as if nobody were there. */
  unavailable: boolean;
  /** One plain sentence when something about the drawing needs saying; null otherwise. */
  note: string | null;
  resolution: number;
  hexagons: TerritoryHexagon[];
  /**
   * Hexagons OUTSIDE the areas' outlines where buildings went up nearest to one of their bricks: a new city grows
   * past the outermost pin, so the outline alone would leave out the growth itself. Drawn only when the map is
   * coloured by new buildings; no customer of these areas is in one, or it would be among `hexagons`.
   */
  growthAround: TerritoryHexagon[];
  /** The Phoenix CRM territories whose customers were counted. */
  territories: number;
  /** Validated customers of those territories with no usable pin, per list — never one total. */
  withoutPin: PerList;
  /** False when the population and open-map pharmacy facts could not be read: the customers still draw. */
  openData: boolean;
  /** False when the building counts could not be read: everything else still draws. */
  buildings: boolean;
};

export type HexagonPin = { lat: number; lon: number; layer: MyMapLayer; customer: number };
export type HexagonBrick = { lat: number; lng: number };

const LIST_FIELD: Record<MyMapLayer, "am" | "pm" | "pharmacy"> = { AM: "am", PM: "pm", Pharmacy: "pharmacy" };

/** The count of one list in a hexagon. */
export function hexagonCount(hexagon: Pick<TerritoryHexagon, "am" | "pm" | "pharmacy">, list: MyMapLayer): number {
  return hexagon[LIST_FIELD[list]];
}

type HexagonFigures = Pick<TerritoryHexagon, "am" | "pm" | "pharmacy" | "population" | "openPharmacies" | "newBuildings">;

/** The open-data choices this answer can be coloured by: only the ones that were read. */
export function hexagonOpenChoices(view: Pick<TerritoryHexagonView, "openData" | "buildings">): HexagonOpenFact[] {
  return [...(view.openData ? HEXAGON_OPEN_DATA : []), ...(view.buildings ? (["NewBuildings"] as const) : [])];
}

/** The ONE figure the map is coloured by — a list's count or one open-data fact, never a sum of two. */
export function hexagonValue(hexagon: HexagonFigures, by: HexagonColourBy): number {
  if (isList(by)) return hexagonCount(hexagon, by);
  if (by === "NewBuildings") return hexagon.newBuildings;
  return by === "Population" ? hexagon.population : hexagon.openPharmacies;
}

export type OpenHexagonFacts = { population: number; pharmacies: number };

/** Puts the open-data facts on the hexagons; a cell with no row reads 0 for both. */
export function withOpenHexagonFacts<T extends Omit<TerritoryHexagon, "population" | "openPharmacies" | "newBuildings">>(
  hexagons: ReadonlyArray<T>,
  facts: ReadonlyMap<string, OpenHexagonFacts>,
): Array<T & Pick<TerritoryHexagon, "population" | "openPharmacies">> {
  return hexagons.map((hexagon) => {
    const fact = facts.get(hexagon.cell);
    return { ...hexagon, population: fact?.population ?? 0, openPharmacies: fact?.pharmacies ?? 0 };
  });
}

/** The hexagons to draw for the chosen colour. */
export function hexagonsDrawn(view: Pick<TerritoryHexagonView, "growthAround" | "hexagons">, by: HexagonColourBy): TerritoryHexagon[] {
  return by === "NewBuildings" ? [...view.hexagons, ...view.growthAround] : view.hexagons;
}

/**
 * The corners the map must hold once a colour draws past the areas' outline: the frame of the brick pins cut a
 * quarter of October and Zayed's new buildings off the edge. Empty when nothing is drawn outside, and the map
 * stays where the reader left it.
 */
export function hexagonFrame(view: Pick<TerritoryHexagonView, "growthAround" | "hexagons">, by: HexagonColourBy): Array<{ lat: number; lng: number }> {
  const drawn = hexagonsDrawn(view, by);
  if (drawn.length === view.hexagons.length) return [];
  return drawn.flatMap((hexagon) => hexagon.boundary.map(([lng, lat]) => ({ lat, lng })));
}

/** The cells outside the ones already drawn where enough was built nearest to one of these bricks. */
export function growthCellsAround(input: {
  brickIds: ReadonlySet<string>;
  brickOfHexagon: ReadonlyMap<string, string>;
  byHexagon: ReadonlyMap<string, BuildingFigures>;
  drawn: ReadonlySet<string>;
}): string[] {
  const cells: string[] = [];
  for (const [cell, brickId] of input.brickOfHexagon) {
    if (!input.brickIds.has(brickId) || input.drawn.has(cell)) continue;
    const figures = input.byHexagon.get(cell);
    if (figures && buildingGain(figures.counts, "all") >= GROWTH_HEXAGON_MIN) cells.push(cell);
  }
  return cells.sort();
}

/** Puts the buildings gained on the hexagons; a cell where the satellite saw no building reads 0. */
export function withNewBuildings<T extends { cell: string }>(hexagons: ReadonlyArray<T>, byHexagon: ReadonlyMap<string, BuildingFigures>): Array<T & Pick<TerritoryHexagon, "newBuildings">> {
  return hexagons.map((hexagon) => {
    const figures = byHexagon.get(hexagon.cell);
    return { ...hexagon, newBuildings: figures ? buildingGain(figures.counts, "all") : 0 };
  });
}

export function countTerritoryHexagons(input: {
  /** The cells inside the selected areas' outlines. */
  cover: Iterable<string>;
  pins: ReadonlyArray<HexagonPin>;
  bricks: ReadonlyArray<HexagonBrick>;
  cellOf: (lat: number, lng: number) => string;
  boundaryOf: (cell: string) => Array<[number, number]>;
  coverLimit?: number;
}): { hexagons: TerritoryHexagon[]; coverDropped: boolean } {
  const limit = input.coverLimit ?? TERRITORY_HEX_COVER_LIMIT;
  const cover = [...new Set(input.cover)];
  const coverDropped = cover.length > limit;

  const seen = new Map<string, Record<MyMapLayer, Set<number>>>();
  const bricks = new Map<string, number>();
  const slot = (cell: string) => {
    let entry = seen.get(cell);
    if (!entry) {
      entry = { AM: new Set(), PM: new Set(), Pharmacy: new Set() };
      seen.set(cell, entry);
    }
    return entry;
  };
  if (!coverDropped) for (const cell of cover) slot(cell);
  for (const pin of input.pins) {
    if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lon)) continue;
    slot(input.cellOf(pin.lat, pin.lon))[pin.layer].add(pin.customer);
  }
  for (const brick of input.bricks) {
    if (!Number.isFinite(brick.lat) || !Number.isFinite(brick.lng)) continue;
    const cell = input.cellOf(brick.lat, brick.lng);
    slot(cell);
    bricks.set(cell, (bricks.get(cell) ?? 0) + 1);
  }

  const hexagons = [...seen.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([cell, lists]) => ({
      cell,
      boundary: input.boundaryOf(cell),
      am: lists.AM.size,
      pm: lists.PM.size,
      pharmacy: lists.Pharmacy.size,
      bricks: bricks.get(cell) ?? 0,
      population: 0,
      openPharmacies: 0,
      newBuildings: 0,
    }));
  return { hexagons, coverDropped };
}

/**
 * The Phoenix CRM territories of these areas on this line, each once — never the per-line "Others" bucket. A
 * territory (REP) seat carries its own line and area code (every one did on 15 Dec 2026), so this is a match on
 * codes, never a guess from where its customers happen to sit.
 */
export function territorySeatsOfAreas(seats: Iterable<OrgSeat>, lineCode: string, areaCodes: ReadonlySet<string>, isOther: (seatId: string) => boolean): OrgSeat[] {
  const out: OrgSeat[] = [];
  const seen = new Set<string>();
  for (const seat of seats) {
    if (seat.tier !== TERRITORY_TIER || seen.has(seat.seatId)) continue;
    if (seat.isOtherPseudoDm || seat.path.some(isOther)) continue;
    if (seat.lineCode !== lineCode || !seat.areaCode || !areaCodes.has(seat.areaCode)) continue;
    seen.add(seat.seatId);
    out.push(seat);
  }
  return out;
}

// ── Drawing ──────────────────────────────────────────────────────────────────────────────────────────

/** A hexagon with none of the chosen list: a hollow grey outline. */
export const EMPTY_HEXAGON_STROKE = "#94a3b8";

/** The light-to-dark steps of ONE list's own colour. */
const STEP_OPACITY = [0.22, 0.42, 0.62, 0.85] as const;

export type HexagonLegendStep = { label: string; opacity: number };

/** How many steps the scale has: never more than the largest count, so "1–1" never appears twice. */
function stepCount(max: number): number {
  return Math.max(1, Math.min(STEP_OPACITY.length, Math.floor(max)));
}

/** The step a count of the chosen list falls in, 1-based; 0 for nobody. */
export function hexagonStep(count: number, max: number): number {
  if (!(count > 0) || !(max > 0)) return 0;
  const steps = stepCount(max);
  return Math.min(steps, Math.max(1, Math.ceil((count * steps) / max)));
}

/** The paint of one hexagon for the chosen list or open-data fact. */
export function hexagonPaint(count: number, max: number, by: HexagonColourBy): { fill: string; fillOpacity: number; stroke: string } {
  const step = hexagonStep(count, max);
  if (step === 0) return { fill: "#ffffff", fillOpacity: 0, stroke: EMPTY_HEXAGON_STROKE };
  const steps = stepCount(max);
  // The darkest step is always the top one, however few steps there are.
  const opacity = STEP_OPACITY[STEP_OPACITY.length - steps + step - 1];
  return { fill: HEXAGON_COLOUR[by], fillOpacity: opacity, stroke: HEXAGON_COLOUR[by] };
}

/** The legend after the hollow "0": each step's range of the chosen list, light to dark. */
export function hexagonLegend(max: number): HexagonLegendStep[] {
  if (!(max > 0)) return [];
  const steps = stepCount(max);
  const out: HexagonLegendStep[] = [];
  for (let step = 1; step <= steps; step += 1) {
    const low = Math.floor((max * (step - 1)) / steps) + 1;
    const high = Math.floor((max * step) / steps);
    out.push({ label: low === high ? COUNT.format(low) : `${COUNT.format(low)}–${COUNT.format(high)}`, opacity: STEP_OPACITY[STEP_OPACITY.length - steps + step - 1] });
  }
  return out;
}

/** The largest figure of the chosen list or open-data fact in any hexagon. */
export function hexagonMax(hexagons: ReadonlyArray<HexagonFigures>, by: HexagonColourBy): number {
  let max = 0;
  for (const hexagon of hexagons) max = Math.max(max, hexagonValue(hexagon, by));
  return max;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "AM 4 · PM 12 · Pharmacies 3 · Bricks 1" — the three lists side by side, then the bricks. Never a total. */
export function territoryHexagonText(hexagon: Pick<TerritoryHexagon, "am" | "pm" | "pharmacy" | "bricks">): string {
  return [
    `${MY_MAP_LAYER_LABEL.AM} ${COUNT.format(hexagon.am)}`,
    `${MY_MAP_LAYER_LABEL.PM} ${COUNT.format(hexagon.pm)}`,
    `${MY_MAP_LAYER_LABEL.Pharmacy} ${COUNT.format(hexagon.pharmacy)}`,
    `Bricks ${COUNT.format(hexagon.bricks)}`,
  ].join(" · ");
}

/**
 * One list named as a kind of customer: "AM customers", "Pharmacy customers" — the list LABEL "Pharmacies" is a
 * plural and read "Pharmacies customers" (owner review, 15 Dec 2026). Mid-sentence the pharmacy is lower case.
 */
export function hexagonCustomerWord(list: MyMapLayer, midSentence = false): string {
  if (list !== "Pharmacy") return MY_MAP_LAYER_LABEL[list];
  return midSentence ? "pharmacy" : "Pharmacy";
}

/** "Population 12,300 · Pharmacies on the open map 2" — the market line, printed apart from the customers. */
export function territoryHexagonOpenDataText(hexagon: Pick<TerritoryHexagon, "population" | "openPharmacies">): string {
  return `${HEXAGON_COLOUR_BY_LABEL.Population} ${COUNT.format(hexagon.population)} · ${HEXAGON_COLOUR_BY_LABEL.OpenPharmacies} ${COUNT.format(hexagon.openPharmacies)}`;
}

function hexagonHeadline(hexagon: HexagonFigures, by: HexagonColourBy): string {
  const value = hexagonValue(hexagon, by);
  if (isList(by)) return value === 0 ? `No ${hexagonCustomerWord(by, true)} customer here` : `${MY_MAP_LAYER_LABEL[by]}: ${COUNT.format(value)}`;
  if (by === "NewBuildings") {
    const years = `${BUILDING_FIRST_YEAR} to ${BUILDING_LAST_YEAR}`;
    return value > 0 ? `New buildings, ${years}: ${COUNT.format(value)}` : `No new building here, ${years}`;
  }
  if (by === "Population") return value === 0 ? "Nobody lives here on the population map" : `${COUNT.format(value)} people live here`;
  return value === 0 ? "No pharmacy here on the open map" : `Pharmacies on the open map: ${COUNT.format(value)}`;
}

/**
 * The popup a tap on a hexagon opens: the chosen figure first in its own colour, then the line of four
 * customer and brick counts, then — on its own line, never mixed in — the open-data facts that were read.
 */
export function territoryHexagonPopupHtml(hexagon: Pick<TerritoryHexagon, "am" | "pm" | "pharmacy" | "bricks" | "population" | "openPharmacies" | "newBuildings">, by: HexagonColourBy, openData = true, buildings = false): string {
  const facts = [
    openData ? territoryHexagonOpenDataText(hexagon) : null,
    buildings ? `${HEXAGON_COLOUR_BY_LABEL.NewBuildings} ${buildingGainText(hexagon.newBuildings)}` : null,
  ].filter((fact): fact is string => fact !== null);
  const market = facts.length > 0
    ? `\n    <div style="margin-top:3px;color:#475569;font-size:12px">${escapeHtml(facts.join(" · "))}</div>`
    : "";
  return `<div style="min-width:160px;font-family:system-ui,-apple-system,sans-serif">
    <div style="font-weight:800;color:${HEXAGON_COLOUR[by]};font-size:13px">${escapeHtml(hexagonHeadline(hexagon, by))}</div>
    <div style="margin-top:3px;color:#0F172A;font-size:12px">${escapeHtml(territoryHexagonText(hexagon))}</div>${market}
  </div>`;
}

export function emptyTerritoryHexagonView(unavailable: boolean, note: string | null): TerritoryHexagonView {
  return { unavailable, note, resolution: TERRITORY_HEX_RESOLUTION, hexagons: [], growthAround: [], territories: 0, withoutPin: { AM: 0, PM: 0, Pharmacy: 0 }, openData: false, buildings: false };
}
