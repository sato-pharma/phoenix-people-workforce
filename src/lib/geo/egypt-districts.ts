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

/**
 * How close to another district's border a point may be before the card names both (owner, 15 Dec 2026:
 * "name both near a border"). The official borders and Google's addresses disagree by a few hundred
 * metres in the cities: of the first 20 History cards, the two that sat on a border were 232 m and
 * 354 m from it. 400 m covers both, and on the 9,600 real photo points it names two districts on
 * about one card in five.
 */
export const NEAR_BORDER_METRES = 400;

/** Metres from a point to the nearest edge of a district's polygons, on a flat projection around the point. */
function metresToEdge(lat: number, lon: number, shape: Prepared["shape"]): number {
  const metresPerLon = 111_320 * Math.cos((lat * Math.PI) / 180);
  const metresPerLat = 110_540;
  let best = Number.POSITIVE_INFINITY;
  for (const polygon of shape.geometry.coordinates) {
    for (const ring of polygon) {
      for (let index = 1; index < ring.length; index += 1) {
        const ax = (ring[index - 1][0] - lon) * metresPerLon;
        const ay = (ring[index - 1][1] - lat) * metresPerLat;
        const dx = (ring[index][0] - lon) * metresPerLon - ax;
        const dy = (ring[index][1] - lat) * metresPerLat - ay;
        const lengthSquared = dx * dx + dy * dy;
        const along = lengthSquared ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared)) : 0;
        best = Math.min(best, Math.hypot(ax + along * dx, ay + along * dy));
      }
    }
  }
  return best;
}

/**
 * Where a photo was taken, as the card says it after "Photo taken": "in Al Tebin, Cairo", or, within
 * NEAR_BORDER_METRES of another district, "near Al Mareg / Ein Shams, Cairo" — the district the point
 * falls in first, the nearest neighbour second, and each governorate written out when they differ.
 * Null when the point is in no district. A border with the sea or another country names nothing.
 */
export function photoPlaceLabel(lat: number | null | undefined, lon: number | null | undefined): string | null {
  const inside = districtAt(lat, lon);
  if (!inside || typeof lat !== "number" || typeof lon !== "number") return null;
  const margin = 0.005; // about 550 m in degrees at Egypt's latitudes — wider than NEAR_BORDER_METRES everywhere
  let neighbour: Prepared | null = null;
  let neighbourMetres = NEAR_BORDER_METRES;
  for (const district of districts()) {
    if (district.code === inside.code) continue;
    if (lon < district.minLon - margin || lon > district.maxLon + margin || lat < district.minLat - margin || lat > district.maxLat + margin) continue;
    const metres = metresToEdge(lat, lon, district.shape);
    if (metres <= neighbourMetres) {
      neighbour = district;
      neighbourMetres = metres;
    }
  }
  if (!neighbour) return `in ${inside.name}, ${inside.governorate}`;
  if (neighbour.governorate === inside.governorate) return `near ${inside.name} / ${neighbour.name}, ${inside.governorate}`;
  return `near ${inside.name}, ${inside.governorate} / ${neighbour.name}, ${neighbour.governorate}`;
}

/** Where the district map comes from — shown wherever a district name is drawn from it. */
export const EGYPT_DISTRICTS_SOURCE: string = data.source;
