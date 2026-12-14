import booleanPointInPolygon from "@turf/boolean-point-in-polygon";
import { multiPolygon, point } from "@turf/helpers";

import data from "./egypt-districts.generated.json";

/**
 * Which of Egypt's 403 districts (markaz / qism) a GPS point falls in — read from the official
 * boundaries (OCHA / CAPMAS COD-AB, admin level 2, CC BY-IGO), simplified by
 * `scripts/generate-egypt-districts.mjs` and tested with Turf's point-in-polygon.
 *
 * Measured on 4,000 real Place checks photo points (14 Dec 2026): 3,985 land in the same district as
 * the full-resolution map; the 15 that differ sit within metres of a district border. So the answer is
 * EVIDENCE for a person to read, never a rule — nothing refuses or approves on it.
 *
 * Server only: the map is about 1.2 MB and must never reach a browser bundle — no "use client" file
 * imports this module or the Place checks loaders that call it (pinned by tests/egypt-districts.test.ts).
 * Not `import "server-only"`: plain Node runs the suite and has no such package.
 */

export type EgyptDistrict = {
  /** The official district code, e.g. "EGY.014.003". */
  code: string;
  /** The district's English name as the official boundaries spell it. */
  name: string;
  governorate: string;
};

type StoredDistrict = EgyptDistrict & {
  bbox: number[];
  polygons: number[][][][];
};

type Prepared = EgyptDistrict & {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  shape: ReturnType<typeof multiPolygon>;
};

let prepared: Prepared[] | null = null;

function districts(): Prepared[] {
  if (prepared) return prepared;
  prepared = (data.districts as StoredDistrict[]).map((district) => ({
    code: district.code,
    name: district.name,
    governorate: district.governorate,
    minLon: district.bbox[0],
    minLat: district.bbox[1],
    maxLon: district.bbox[2],
    maxLat: district.bbox[3],
    shape: multiPolygon(district.polygons),
  }));
  return prepared;
}

/** The district a point lies in, or null when it is outside Egypt, at sea, or not a real coordinate. */
export function districtAt(lat: number | null | undefined, lon: number | null | undefined): EgyptDistrict | null {
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  // (0, 0) is a phone that had no fix, not a place in the Gulf of Guinea; it is outside every box anyway.
  const target = point([lon, lat]);
  for (const district of districts()) {
    if (lon < district.minLon || lon > district.maxLon || lat < district.minLat || lat > district.maxLat) continue;
    if (booleanPointInPolygon(target, district.shape)) {
      return { code: district.code, name: district.name, governorate: district.governorate };
    }
  }
  return null;
}

/** "Al Tebin, Cairo" — the district and its governorate in one line, or null when the point has none. */
export function districtLabel(lat: number | null | undefined, lon: number | null | undefined): string | null {
  const district = districtAt(lat, lon);
  return district ? `${district.name}, ${district.governorate}` : null;
}

/** Where the district map comes from — shown wherever a district name is drawn from it. */
export const EGYPT_DISTRICTS_SOURCE: string = data.source;
