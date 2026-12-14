#!/usr/bin/env node
// Builds src/lib/geo/egypt-districts.generated.json — Egypt's 403 districts (markaz / qism, admin level 2),
// simplified with Turf so the whole country fits in well under a megabyte, for `districtAt(lat, lon)`.
//
// Source: OCHA / CAPMAS "Egypt — Subnational Administrative Boundaries" (COD-AB) on the Humanitarian Data
// Exchange, file egy_admin2.geojson, licence CC BY-IGO — the credit travels inside the generated file.
// Download: https://data.humdata.org/dataset/cod-ab-egy (the "egy_admin_boundaries.geojson.zip" resource).
//
// Usage:  node scripts/generate-egypt-districts.mjs <path-to-egy_admin2.geojson> [tolerance-degrees]
//
// Coordinates are rounded to 4 decimals (about 11 m), far finer than the simplification itself.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import simplify from "@turf/simplify";
import bbox from "@turf/bbox";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs); its two
// arguments are positional: the source file and the tolerance.
refuseUnknownFlags({
  name: "generate-egypt-districts",
  entry: import.meta.url,
  known: [],
  hints: ["usage: node scripts/generate-egypt-districts.mjs <egy_admin2.geojson> [tolerance-degrees]"],
});

const input = process.argv[2];
if (!input) {
  console.error("usage: node scripts/generate-egypt-districts.mjs <egy_admin2.geojson> [tolerance]");
  process.exit(1);
}
const tolerance = Number(process.argv[3] ?? 0.0003);
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../src/lib/geo/egypt-districts.generated.json");

// The source spells two governorates "Sinia" and keeps the Hala'ib triangle apart; Egypt administers it
// as part of the Red Sea governorate, and that is the name a manager reads.
const GOVERNORATE_NAME = {
  "North Sinia": "North Sinai",
  "South Sinia": "South Sinai",
  "Hala'ib Triangle": "Red Sea",
};

const round = (n) => Math.round(n * 1e4) / 1e4;
const roundRing = (ring) => {
  const out = [];
  for (const [x, y] of ring) {
    const p = [round(x), round(y)];
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  return out;
};

const source = JSON.parse(readFileSync(input, "utf8"));
const districts = [];
let points = 0;
for (const feature of source.features) {
  const props = feature.properties;
  const simple = simplify(feature, { tolerance, highQuality: true, mutate: false });
  const geometry = simple.geometry;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const kept = polygons
    .map((polygon) => polygon.map(roundRing).filter((ring) => ring.length >= 4))
    .filter((polygon) => polygon.length > 0);
  for (const polygon of kept) for (const ring of polygon) points += ring.length;
  const governorate = GOVERNORATE_NAME[props.adm1_name] ?? props.adm1_name;
  districts.push({
    code: props.adm2_pcode,
    name: props.adm2_name,
    governorate,
    bbox: bbox(feature).map(round),
    polygons: kept,
  });
}
districts.sort((a, b) => a.code.localeCompare(b.code));

const payload = {
  source:
    "OCHA / CAPMAS — Egypt Subnational Administrative Boundaries (COD-AB), admin level 2, via the Humanitarian Data Exchange. Licence CC BY-IGO.",
  tolerance,
  districts,
};
writeFileSync(OUT, JSON.stringify(payload));
console.log(`${districts.length} districts, ${points} points, ${(JSON.stringify(payload).length / 1024).toFixed(0)} KB → ${OUT}`);
