/**
 * MAKE THE BRICK BORDERS from the pharmacies Phoenix already knows (rule: src/lib/territory-management/brick-border-rules.ts).
 *
 * It reads every mapped pharmacy whose place is known, marks Egypt's small hexagons with the brick most of the nearest
 * ones are in, hands the outlines to Mapshaper, which smooths the shared lines together so that no two borders overlap
 * and no crack is left between them, and MEASURES the result before anything is saved.
 *
 * IT WRITES NOTHING unless `--apply` is given, and then only `brick_borders.worked_out`: a border a person drew by hand
 * is never touched. Applying is a bulk production change: tell the owner in plain words first (AGENTS.md §8).
 *
 * Mapshaper (item 320 of the free integrations) is a tool on this computer and never a library of the app: it is 20 MB
 * and brings thirty packages. Once, in a folder outside the repository:
 *   npm install --ignore-scripts --prefix <folder> mapshaper@0.8.32
 *
 * Usage (production is read through .env.local):
 *   node scripts/run-ts.mjs --env scripts/brick-borders-build.ts --mapshaper=<folder> --out=<folder> [--apply]
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as h3 from "h3-js";

import { loadBrickCentroids, resolveBrickForPoint } from "@/lib/crm/brick-geo";
import { teachesFreeSteps } from "@/lib/sales/normalizer/customer-map-teaching";
import { normalizeCustomerNameKey } from "@/lib/sales/normalizer/customer-normalize";
import { pharmacyGeoKey } from "@/lib/sales/normalizer/pharmacy-geocode";
import { fetchAllRowsKeyset, keysetRanges } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  BORDER_RESOLUTION,
  bordersFromCells,
  brickByNeighbours,
  brickWhoseBorderHolds,
  flatKm,
  indexPharmacies,
  labelCells,
  readBorder,
  usablePharmacies,
  type BorderCells,
  type BrickBorder,
  type KnownPharmacy,
} from "@/lib/territory-management/brick-border-rules";

import { assertTreeIsCurrent } from "./lib/tree-is-current.ts";

/** `text`: the name and address a geocoded pharmacy is kept under. `names`: what a pharmacy somebody stood at is called. */
type Known = KnownPharmacy & { names?: ReadonlySet<string>; text?: string };
type Point = { lat: number; lng: number };

/** How much of the outline Mapshaper keeps. At a fifth, 97.8% of the ground stays in its brick, at 25 corners a border. */
const SMOOTHING = "20%";
const MAP_READERS = 4;
const WRITE_ROWS = 50;

const flags = new Map<string, string>();
for (const entry of process.argv.slice(2)) {
  const [, name, value] = /^--(mapshaper|out|apply)(?:=(.+))?$/.exec(entry) ?? [];
  if (!name) throw new Error(`Unknown flag ${entry} — refused rather than ignored.`);
  flags.set(name, value ?? "");
}
const mapshaperFolder = flags.get("mapshaper");
const outFolder = flags.get("out");
if (!mapshaperFolder || !outFolder) throw new Error("--mapshaper=<folder> and --out=<folder> are both needed.");
assertTreeIsCurrent("brick-borders-build");

const db = getSupabaseAdmin();
const text = (value: unknown) => String(value ?? "").trim();
const byId = { cursorColumn: "id", cursorOf: (row: { id: number | string }) => row.id };
const only = (values: ReadonlySet<string> | undefined) => (values?.size === 1 ? [...values][0] : null);
const put = (into: Map<string, Set<string>>, key: string, value: string) => {
  const held = into.get(key);
  if (held) held.add(value);
  else into.set(key, new Set([value]));
};

type MapRow = { address: string | null; brick_id: string | null; confidence: number | null; customer_code: string | null; customer_name: string | null; distributor_code: string | null; id: number; source: string | null };

async function readMappedPharmacies(): Promise<MapRow[]> {
  const { data } = await db.from("source_of_sales_customer_map").select("id").order("id", { ascending: false }).limit(1);
  const last = Number(data?.[0]?.id ?? 0);
  const cuts = Array.from({ length: MAP_READERS - 1 }, (_, index) => Math.floor(((index + 1) * last) / MAP_READERS));
  const walks = await Promise.all(
    keysetRanges(cuts).map((range) =>
      fetchAllRowsKeyset<MapRow>(() => {
        let query = db
          .from("source_of_sales_customer_map")
          .select("id, customer_name, address, brick_id, customer_code, distributor_code, source, confidence")
          .eq("active", true)
          .not("brick_id", "is", null);
        if (range.from !== null) query = query.gte("id", range.from);
        if (range.below !== null) query = query.lt("id", range.below);
        return query;
      }, byId),
    ),
  );
  return walks.flat();
}

/** Every pharmacy whose brick AND place are known: where a person stood, and where its address was geocoded. */
async function readKnownPharmacies(points: ReadonlyMap<string, Point>): Promise<{ geocoded: Known[]; stood: Known[] }> {
  type Pin = { captured_latitude?: number; captured_longitude?: number; id: string; pharmacy_pin_lat?: number; pharmacy_pin_lon?: number };
  type Code = { code: string | null; distributor: string | null; id: number | string; owner: string };
  const [rows, addresses, crmPins, crmCodes, marketingPins, marketingCodes] = await Promise.all([
    readMappedPharmacies(),
    fetchAllRowsKeyset<{ id: number; latitude: number; longitude: number; source_key: string }>(
      () => db.from("geo_locations").select("id, source_key, latitude, longitude").eq("source_type", "pharmacy_address").eq("geocode_status", "success").not("latitude", "is", null),
      byId,
    ),
    fetchAllRowsKeyset<Pin>(
      () => db.from("phoenix_crm_customers").select("id, pharmacy_pin_lat, pharmacy_pin_lon").eq("list_type", "Pharmacy").eq("is_test", false).not("pharmacy_pin_lat", "is", null),
      byId,
    ),
    fetchAllRowsKeyset<Code>(
      () => db.from("phoenix_crm_pharmacy_distributor_links").select("id, owner:crm_customer_id, distributor:distributor_code, code:customer_code").eq("active", true),
      byId,
    ),
    fetchAllRowsKeyset<Pin>(
      () => db.from("marketing_pharmacies").select("id, captured_latitude, captured_longitude").eq("active", true).eq("venue_type", "pharmacy").not("captured_latitude", "is", null),
      byId,
    ),
    fetchAllRowsKeyset<Code>(
      () => db.from("marketing_pharmacy_distributor_codes").select("id, owner:pharmacy_id, distributor:mapped_distributor_code, code:mapped_customer_code").eq("active", true).not("mapped_brick_id", "is", null),
      byId,
    ),
  ]);
  if (rows.length === 0) throw new Error("The mapped pharmacies could not be read; nothing was made.");

  const bricksOfCode = new Map<string, Set<string>>();
  const namesOfCode = new Map<string, Set<string>>();
  const bricksOfAddress = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!teachesFreeSteps(row)) continue;
    const brickId = text(row.brick_id);
    const code = `${text(row.distributor_code)}|${text(row.customer_code)}`;
    put(bricksOfCode, code, brickId);
    put(namesOfCode, code, normalizeCustomerNameKey(row.customer_name));
    const key = pharmacyGeoKey(text(row.customer_name), text(row.address));
    if (key) put(bricksOfAddress, key, brickId);
  }

  const standing = (pins: readonly Pin[], codes: readonly Code[], place: (pin: Pin) => Point): Known[] => {
    const codesOf = new Map<string, Set<string>>();
    for (const code of codes) put(codesOf, String(code.owner), `${text(code.distributor)}|${text(code.code)}`);
    return pins.flatMap((pin): Known[] => {
      const bricks = new Set<string>();
      const names = new Set<string>();
      for (const code of codesOf.get(String(pin.id)) ?? []) {
        for (const brickId of bricksOfCode.get(code) ?? []) bricks.add(brickId);
        for (const name of namesOfCode.get(code) ?? []) names.add(name);
      }
      const brickId = only(bricks);
      // Two codes in two bricks prove nothing, so that pharmacy is not used.
      return brickId && points.has(brickId) ? [{ ...place(pin), brickId, names, stood: true }] : [];
    });
  };
  const stood = [
    ...standing(crmPins, crmCodes, (pin) => ({ lat: Number(pin.pharmacy_pin_lat), lng: Number(pin.pharmacy_pin_lon) })),
    ...standing(marketingPins, marketingCodes, (pin) => ({ lat: Number(pin.captured_latitude), lng: Number(pin.captured_longitude) })),
  ];
  const geocoded = addresses.flatMap((row): Known[] => {
    const brickId = only(bricksOfAddress.get(row.source_key));
    return brickId && points.has(brickId) ? [{ brickId, lat: Number(row.latitude), lng: Number(row.longitude), stood: false, text: row.source_key }] : [];
  });
  return { geocoded, stood };
}

/** The outlines smoothed together by Mapshaper, so neighbours keep sharing one line. */
function smooth(borders: ReadonlyMap<string, BrickBorder>, folder: string): Map<string, BrickBorder> {
  const input = path.join(folder, "borders-raw.geojson");
  const output = path.join(folder, "borders.geojson");
  writeFileSync(input, JSON.stringify({ features: [...borders].map(([id, coordinates]) => ({ geometry: { coordinates, type: "MultiPolygon" }, properties: { id }, type: "Feature" })), type: "FeatureCollection" }));
  const tool = path.join(mapshaperFolder as string, "node_modules", "mapshaper", "bin", "mapshaper");
  const run = spawnSync(process.execPath, [tool, input, "snap", "-simplify", "weighted", SMOOTHING, "keep-shapes", "-clean", "gap-fill-area=0.3km2", "-o", output, "precision=0.00001", "format=geojson", "force"], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(`Mapshaper could not run: ${run.error?.message ?? run.stderr}`);
  const smoothed = new Map<string, BrickBorder>();
  const made = JSON.parse(readFileSync(output, "utf8")) as { features: Array<{ geometry: { coordinates: unknown; type: string } | null; properties: { id: string } }> };
  for (const feature of made.features) {
    const coordinates = feature.geometry?.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry?.coordinates;
    const border = readBorder(coordinates);
    if (border) smoothed.set(feature.properties.id, border);
  }
  return smoothed;
}

const percent = (part: number, whole: number) => `${((100 * part) / Math.max(1, whole)).toFixed(1)}%`;

async function main(folder: string): Promise<void> {
  mkdirSync(folder, { recursive: true });
  const centroids = await loadBrickCentroids();
  // 🔴 An empty brick list is the only sign that the brick master could not be read.
  if (centroids.length === 0) throw new Error("The brick master could not be read; nothing was made.");
  const points = new Map(centroids.map((brick) => [brick.brickId, { lat: brick.lat, lng: brick.lon }]));
  const areaOf = new Map(centroids.map((brick) => [brick.brickId, brick.areaCode]));
  const { geocoded, stood } = await readKnownPharmacies(points);
  const usable = usablePharmacies([...stood, ...geocoded], points) as Known[];
  const index = indexPharmacies(usable);
  console.log(`Known pharmacies: ${stood.length} somebody stood at, ${geocoded.length} from their address, ${usable.length} usable.`);

  // ── The measure: each pharmacy somebody stood at, its own records taken out, the nearest point against its neighbours.
  const plain = centroids.map((brick) => ({ ...brick, border: undefined }));
  const right = { neighbours: { area: 0, brick: 0 }, point: { area: 0, brick: 0 } };
  for (const pharmacy of stood) {
    const itself = (other: KnownPharmacy) => {
      const known = other as Known;
      if (known === pharmacy || (known.stood && flatKm(known, pharmacy) < 0.03)) return true;
      return [...(pharmacy.names ?? [])].some((name) => name.length > 3 && (known.text?.includes(name) || known.names?.has(name)));
    };
    const point = resolveBrickForPoint(pharmacy.lat, pharmacy.lng, plain)?.brickId ?? null;
    const neighbours = brickByNeighbours(index, pharmacy, itself) ?? point;
    for (const [rule, answer] of [["point", point], ["neighbours", neighbours]] as const) {
      if (answer === pharmacy.brickId) right[rule].brick += 1;
      if (answer && areaOf.get(answer) === areaOf.get(pharmacy.brickId)) right[rule].area += 1;
    }
  }
  console.log(`Nearest brick point:       right brick ${percent(right.point.brick, stood.length)}, right area ${percent(right.point.area, stood.length)}`);
  console.log(`Nearest known pharmacies:  right brick ${percent(right.neighbours.brick, stood.length)}, right area ${percent(right.neighbours.area, stood.length)}`);

  // ── The borders.
  const cells: BorderCells = {
    around: (cell, steps) => h3.gridDisk(cell, steps),
    cellOf: (lat, lng) => h3.latLngToCell(lat, lng, BORDER_RESOLUTION),
    centreOf: (cell) => {
      const [lat, lng] = h3.cellToLatLng(cell);
      return { lat, lng };
    },
    outlineOf: (list) => h3.cellsToMultiPolygon(list, true) as BrickBorder,
  };
  const label = labelCells(index, cells);
  const borders = smooth(bordersFromCells(label, cells), folder);
  const drawnBricks = [...borders].map(([brickId, border]) => ({ border, brickId }));
  let kept = 0;
  let sampled = 0;
  // One hexagon in seven is enough to see whether the smoothing moved the ground between bricks.
  for (const [cell, brickId] of [...label].filter((_, position) => position % 7 === 0)) {
    const { lat, lng } = cells.centreOf(cell);
    sampled += 1;
    if (brickWhoseBorderHolds(lat, lng, drawnBricks)?.brickId === brickId) kept += 1;
  }
  const corners = drawnBricks.reduce((sum, { border }) => sum + border.flat().reduce((most, ring) => most + ring.length, 0), 0);
  console.log(`Borders: ${borders.size} of ${centroids.length} bricks, ${corners} corners; ${percent(kept, sampled)} of the ground stayed in its brick after smoothing.`);
  if (right.neighbours.brick <= right.point.brick || kept / Math.max(1, sampled) < 0.95) {
    throw new Error("These borders are no better than the nearest point, or the smoothing moved too much ground. Nothing was saved.");
  }
  if (!flags.has("apply")) {
    console.log(`Nothing was saved. The borders are in ${path.join(folder, "borders.geojson")}.`);
    return;
  }

  const now = new Date().toISOString();
  const rows = [...borders].map(([brick_id, worked_out]) => ({ brick_id, worked_out, worked_out_at: now }));
  for (let from = 0; from < rows.length; from += WRITE_ROWS) {
    const { error } = await db.from("brick_borders").upsert(rows.slice(from, from + WRITE_ROWS), { onConflict: "brick_id" });
    if (error) throw error;
  }
  // A brick that lost its border keeps a drawn one and loses the old worked-out one.
  const { error: emptied } = await db.from("brick_borders").update({ worked_out: null, worked_out_at: null }).lt("worked_out_at", now).not("drawn", "is", null);
  if (emptied) throw emptied;
  const { error: removed } = await db.from("brick_borders").delete().lt("worked_out_at", now).is("drawn", null);
  if (removed) throw removed;
  const { count, error: countError } = await db.from("brick_borders").select("brick_id", { count: "exact", head: true }).not("worked_out", "is", null);
  if (countError) throw countError;
  console.log(`Saved. The table now holds ${count} worked-out borders.`);
}

await main(outFolder);
