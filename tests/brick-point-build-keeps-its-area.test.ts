import assert from "node:assert/strict";

import { buildBrickCentroids, planInheritedPins, standsInAnotherArea } from "../src/lib/sales/normalizer/brick-centroids.ts";
import type { BrickCentroid } from "../src/lib/sales/normalizer/geo-validate.ts";
import { type Row, type StandIn, withPostgrestStandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// "Build geo index" must never put a brick's point back in another rep's area.
//
// On 25 Dec 2026 seven of 698 bricks stood in the right region and the wrong area, each on a place of
// the same name: المعصره of Belqas (Dakahlia 1) on the المعصرة of Mit Ghamr, 64 km away, where five
// doctors of the Dakahlia 2 reps were filed under it. Six points were corrected by hand that day.
//
// Three ways the build would have undone it:
//   • a moved brick is a new id with no pin, so the build looked its bare name up, or gave it reps'
//     GPS, and that answer outranked the point a person had placed on the old id;
//   • an answer was accepted anywhere in the brick's region, however far from its own area;
//   • a failed read of the saved points was taken for "no brick has one", and all were written over.
//
// The build is run whole against the shared stand-in; Google is answered from memory.
// ─────────────────────────────────────────────────────────────────────────────

const BY_HAND = { lat: 31.22392, lng: 31.31614 };
const MIT_GHAMR = { lat: 30.655505, lng: 31.280581 };
const NEAR_HOME = { lat: 31.19, lng: 31.4 };

const HOME = [[31.2164, 31.3606], [31.096, 31.2984], [31.0549, 31.3802]];
const NEIGHBOURS = [[30.68815, 31.30929], [30.64251, 31.33011], [30.7144, 31.26046], [30.72929, 31.29244], [30.77503, 31.26371]];

function brick(brickId: string, name: string, areaCode: string, moved: Row = {}): Row {
  return {
    active: true, area_code: areaCode, block_code: "B1", brick_id: brickId, brick_name: name,
    effective_to: null, region_code: "D2", superseded_by_brick_id: null, ...moved,
  };
}

function savedPoint(id: number, brickId: string, lat: number, lng: number, provider: string): Row {
  return {
    area: null, city: null, geocode_provider: provider, geocode_status: "success", id, label: brickId,
    latitude: lat, longitude: lng, source_key: brickId, source_type: "brick_centroid",
  };
}

/** Two areas of one region, a brick that moved into the first, and two bricks nobody has placed yet. */
function tables(): Record<string, Row[]> {
  return {
    geo_locations: [
      savedPoint(1, "OLD", BY_HAND.lat, BY_HAND.lng, "manual"),
      ...HOME.map(([lat, lng], index) => savedPoint(10 + index, `HOME-${index}`, lat, lng, "google_places_hint")),
      ...NEIGHBOURS.map(([lat, lng], index) => savedPoint(20 + index, `NEXT-${index}`, lat, lng, "google_places_hint")),
    ],
    marketing_pharmacies: [
      { captured_latitude: 30.1, captured_longitude: 31.1, id: "p1" },
      { captured_latitude: 30.2, captured_longitude: 31.2, id: "p2" },
    ],
    marketing_pharmacy_distributor_codes: [
      { active: true, id: 1, normalized_pharmacy_code: "c1", pharmacy_id: "p1" },
      { active: true, id: 2, normalized_pharmacy_code: "c2", pharmacy_id: "p2" },
    ],
    source_of_sales_areas: [
      { active: true, area_code: "D21", area_name: "Home", region_code: "D2" },
      { active: true, area_code: "D22", area_name: "Next", region_code: "D2" },
    ],
    source_of_sales_blocks: [{ active: true, area_code: "D21", block_code: "B1", description: "Block", region_code: "D2" }],
    source_of_sales_bricks: [
      brick("OLD", "Moved village", "D22", { effective_to: "2026-10-12", superseded_by_brick_id: "MOVED" }),
      brick("MOVED", "Moved village", "D21"),
      brick("NAMESAKE", "Namesake", "D21"),
      brick("FOUND", "Found", "D21"),
      ...HOME.map((_, index) => brick(`HOME-${index}`, `Home ${index}`, "D21")),
      ...NEIGHBOURS.map((_, index) => brick(`NEXT-${index}`, `Next ${index}`, "D22")),
    ],
    source_of_sales_customer_map: [
      { active: true, brick_id: "MOVED", customer_code: "C1", id: 1 },
      { active: true, brick_id: "MOVED", customer_code: "C2", id: 2 },
    ],
    source_of_sales_distributors: [],
    source_of_sales_product_price_history: [],
    source_of_sales_products: [],
    source_of_sales_regions: [{ active: true, region_code: "D2", region_name: "Dakahlia" }],
  };
}

/** What Google says for a bare brick name: the namesake is the village in the next area. */
const googleAnswers: StandIn["outbound"] = (seen) => {
  if (!seen.target.includes("places.googleapis.com")) return null;
  const asked = String((seen.body as { textQuery?: string } | null)?.textQuery ?? "");
  const at = asked === "Namesake" ? MIT_GHAMR : asked === "Found" ? NEAR_HOME : { lat: 30.9, lng: 31.3 };
  return {
    body: {
      places: [{
        displayName: { text: asked },
        formattedAddress: `${asked}, Dakahlia Governorate, Egypt`,
        location: { latitude: at.lat, longitude: at.lng },
        types: ["locality", "political"],
      }],
    },
    status: 200,
  };
};

async function withLookupKeys(body: () => Promise<void>): Promise<void> {
  const before = { google: process.env.GOOGLE_MAPS_SERVER_KEY, locationIq: process.env.LOCATIONIQ_API_KEY };
  process.env.GOOGLE_MAPS_SERVER_KEY = "stand-in";
  delete process.env.LOCATIONIQ_API_KEY;
  try {
    await body();
  } finally {
    if (before.google === undefined) delete process.env.GOOGLE_MAPS_SERVER_KEY;
    else process.env.GOOGLE_MAPS_SERVER_KEY = before.google;
    if (before.locationIq !== undefined) process.env.LOCATIONIQ_API_KEY = before.locationIq;
  }
}

export async function runBrickPointBuildKeepsItsAreaTests(): Promise<void> {
  await withLookupKeys(async () => {
    const standIn: StandIn = { outbound: googleAnswers, tables: tables() };
    await withPostgrestStandIn(standIn, async () => {
      const summary = await buildBrickCentroids();
      const pointOf = (brickId: string) => standIn.tables.geo_locations.find((row) => row.source_key === brickId);

      const moved = pointOf("MOVED");
      assert.deepEqual(
        [moved?.latitude, moved?.longitude, moved?.geocode_provider],
        [BY_HAND.lat, BY_HAND.lng, "manual"],
        "a moved brick keeps the point a person placed: neither Google nor reps' GPS replaces it",
      );
      assert.equal(pointOf("NAMESAKE"), undefined, "a place of the same name in another area is not stored");
      assert.equal(summary.mismatched, 1, "and the person who pressed the button is told one needs a look");
      assert.deepEqual(
        [pointOf("FOUND")?.latitude, pointOf("FOUND")?.geocode_status],
        [NEAR_HOME.lat, "success"],
        "a place among its own area's bricks is still stored",
      );
    });

    const unread: StandIn = {
      failReads: { geo_locations: { body: { message: "canceling statement due to statement timeout" }, status: 500 } },
      outbound: googleAnswers,
      tables: tables(),
    };
    const saved = structuredClone(unread.tables.geo_locations);
    await withPostgrestStandIn(unread, async () => {
      await assert.rejects(buildBrickCentroids(), "points that cannot be read are not points that do not exist");
      assert.deepEqual(unread.tables.geo_locations, saved, "and nothing is written over them");
    });
  });

  const placed = [
    ...HOME.map(([lat, lng]) => ({ areaCode: "D21", lat, lng })),
    ...NEIGHBOURS.map(([lat, lng]) => ({ areaCode: "D22", lat, lng })),
  ];
  assert.equal(standsInAnotherArea(MIT_GHAMR, "D21", placed), true, "المعصره as it stood until 25 Dec 2026");
  assert.equal(standsInAnotherArea(BY_HAND, "D21", placed), false, "المعصره where it belongs");
  assert.equal(standsInAnotherArea(MIT_GHAMR, "D29", placed), false, "an area with no point yet has nothing to compare with");

  const failed: BrickCentroid = { governorate: null, lat: 30, lng: 31, markaz: null, provider: "google", status: "shared_fallback" };
  assert.equal(
    planInheritedPins(new Map([["OLD", failed]]), [{ brickId: "OLD", successorId: "MOVED" }]).size,
    0,
    "a point that locates nothing is not handed on: the new brick is looked up",
  );
}
