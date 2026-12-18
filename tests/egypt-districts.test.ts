import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { districtAt, districtLabel, EGYPT_DISTRICTS_SOURCE, NEAR_BORDER_METRES, photoPlaceLabel } from "../src/lib/geo/egypt-districts.ts";

// The district a Place checks photo was taken in (14 Dec 2026). Landmarks whose district nobody disputes,
// checked against the full-resolution official boundaries before the map was simplified.
type Stored = { districts: Array<{ code: string; name: string; governorate: string }> };

export function runEgyptDistrictsTests() {
  const data = JSON.parse(readFileSync("src/lib/geo/egypt-districts.generated.json", "utf8")) as Stored;
  assert.equal(data.districts.length, 403, "the official boundaries hold Egypt's 403 districts, and the build keeps every one");
  const governorates = new Set(data.districts.map((district) => district.governorate));
  assert.equal(governorates.size, 27, "27 governorates: the source's separate Hala'ib entry is read as part of Red Sea");
  assert.ok(governorates.has("North Sinai") && governorates.has("South Sinai"), "the source's 'Sinia' spelling is corrected");
  assert.ok(!governorates.has("Hala'ib Triangle"), "no 28th governorate reaches a card");
  assert.match(EGYPT_DISTRICTS_SOURCE, /OCHA/, "the licence asks for credit, and it travels with the data");
  assert.match(EGYPT_DISTRICTS_SOURCE, /CC BY-IGO/);

  const tahrir = districtAt(30.0444, 31.2357);
  assert.equal(tahrir?.name, "Qasr El Nil", "Tahrir Square is in Qasr El Nil");
  assert.equal(tahrir?.governorate, "Cairo");
  assert.equal(districtLabel(29.9792, 31.1342), "Al Ahram, Giza", "the Pyramids are in Al Ahram, not Cairo");
  assert.equal(districtLabel(31.2001, 29.9187), "Bab Shareq, Alexandria");
  assert.equal(districtLabel(30.7865, 31.0004), "Kesm First Tanta, Gharbia");
  assert.equal(districtLabel(27.9158, 34.33), "First Sharm El Sheikh, South Sinai");
  assert.match(tahrir?.code ?? "", /^EGY\.\d{3}\.\d{3}$/, "the official district code is carried");

  assert.equal(districtAt(32.2, 30.0), null, "a point at sea is in no district — never the nearest one");
  assert.equal(districtAt(0, 0), null, "(0, 0) is a phone with no fix, not a place");
  assert.equal(districtAt(null, 31.2), null);
  assert.equal(districtAt(30.0, undefined), null);
  assert.equal(districtAt(Number.NaN, 31.2), null);
  assert.equal(districtLabel(48.85, 2.35), null, "outside Egypt is said as nothing, never a guess");

  // Near a border the card names both (owner, 15 Dec 2026). The first four are real Place checks photos
  // whose written address named a different district from the map's (History, 14 Dec 2026).
  assert.equal(NEAR_BORDER_METRES, 400, "232 m and 354 m were the two border disagreements seen; 400 m covers both");
  assert.equal(photoPlaceLabel(30.13994, 31.34254), "near Al Mareg / Ein Shams, Cairo", "232 m from Ein Shams, whose name the address carried");
  assert.equal(photoPlaceLabel(31.03176, 31.38985), "near Kesm First Mansoura / Kesm Second Mansoura, Dakahlia", "354 m from the district its address named");
  assert.equal(photoPlaceLabel(31.0359, 31.39635), "near Kesm Second Mansoura / Kesm First Mansoura, Dakahlia", "the district the point falls in is named first");
  assert.equal(photoPlaceLabel(31.26861, 30.026), "in Second Al Montaza, Alexandria", "well inside one district: no second name");
  assert.equal(photoPlaceLabel(29.9792, 31.1342), "in Al Ahram, Giza");
  assert.equal(photoPlaceLabel(30.09081, 31.32843), "in Masr Al Jadidah, Cairo");
  assert.equal(photoPlaceLabel(30.0566, 31.2166), "near Al Agouzah, Giza / Zamalik, Cairo", "across a governorate line each side carries its own governorate");
  assert.equal(photoPlaceLabel(32.2, 30.0), null, "at sea: nothing");
  assert.equal(photoPlaceLabel(0, 0), null);
  assert.equal(photoPlaceLabel(null, 31.2), null);
  assert.equal(photoPlaceLabel(48.85, 2.35), null, "outside Egypt: nothing, never the nearest district");
  const sharm = photoPlaceLabel(27.9158, 34.33);
  assert.equal(sharm, "in First Sharm El Sheikh, South Sinai", "a coastline or a national border is not a district border");
  // The card reads it after "Photo taken", so the label carries its own "in" or "near".
  for (const file of ["src/components/phoenix-crm/validated-place-list-evidence.tsx", "src/components/phoenix-crm/validation-review-queue-evidence.tsx"]) {
    const source = readFileSync(file, "utf8");
    assert.ok(source.includes("Photo taken {row.photoDistrict}") && !source.includes("Photo taken in {row.photoDistrict}"), `${file} reads "Photo taken near …" and never "Photo taken in near …"`);
  }

  // Evidence, never a rule: the advice that is calibrated on his own decisions is not fed the district,
  // and nothing on the rep's side ever reads the map.
  const advice = readFileSync("src/lib/phoenix-crm/place-check-advice.ts", "utf8");
  assert.ok(!advice.includes("photoDistrict") && !advice.includes("egypt-districts"), "the place-check advice does not read the district");
  const clientImporters = clientFilesImporting(["geo/egypt-districts", "validation-reviews/shared", "validation-reviews/queue", "validation-reviews/decided"]);
  assert.deepEqual(clientImporters, [], "the 1.2 MB map never reaches a browser bundle: no \"use client\" file imports it or the loaders that call it");
}

function clientFilesImporting(needles: string[]): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) {
        const source = readFileSync(full, "utf8");
        if (!/^\s*["']use client["']/.test(source)) continue;
        const imports = source.match(/^import\s(?!type\b)[^;]*?from\s+["'][^"']+["']/gm) ?? [];
        if (imports.some((line) => needles.some((needle) => line.includes(needle)))) found.push(full);
      }
    }
  };
  walk("src");
  return found;
}
