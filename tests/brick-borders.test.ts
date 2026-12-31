import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as h3 from "h3-js";

import { brickMatchConfidence, fileBrickForPoint, resolveBrickForPoint } from "@/lib/crm/brick-geo";
import {
  ADDRESS_TRUST_KM,
  BORDER_RESOLUTION,
  bordersFromCells,
  brickByNeighbours,
  brickWhoseBorderHolds,
  drawnBorder,
  indexPharmacies,
  insideBorder,
  labelCells,
  MOST_CORNERS,
  NEIGHBOURS_NEEDED,
  readBorder,
  usablePharmacies,
  type BorderCells,
  type BorderRing,
  type BrickBorder,
  type KnownPharmacy,
} from "@/lib/territory-management/brick-border-rules";

import { stripComments } from "./support/comment-strip.ts";

/**
 * Items 319 and 320 of the free integrations (26 Dec 2026): a brick has a border, made from the pharmacies Phoenix
 * knows or drawn by hand, and a place inside it is in that brick.
 * 🔴 A drawn border speaks before one worked out; a border never takes a capture out of the rep's own area; the
 * address still picks first; with no border, everything is as it was.
 */
const LAT = 30.05;
const LNG = 31.24;
/** About a kilometre, north and east. */
const KM = 0.009;
const at = (north: number, east: number) => ({ lat: LAT + north * KM, lng: LNG + east * KM * 1.155 });

const box = (north: number, east: number, half: number): BorderRing => {
  const [a, b] = [at(north - half, east - half), at(north + half, east + half)];
  return [[a.lng, a.lat], [b.lng, a.lat], [b.lng, b.lat], [a.lng, b.lat], [a.lng, a.lat]];
};
const brick = (brickId: string, areaCode: string, north: number, east: number, border?: BrickBorder, borderDrawn = false) => {
  const point = at(north, east);
  return { areaCode, areaName: `Area ${areaCode}`, border, borderDrawn, brickId, brickName: `Brick ${brickId}`, lat: point.lat, lon: point.lng, regionCode: "R", regionName: "Region" };
};
const shop = (brickId: string, north: number, east: number, stood = false): KnownPharmacy => ({ ...at(north, east), brickId, stood });

const cells: BorderCells = {
  around: (cell, steps) => h3.gridDisk(cell, steps),
  cellOf: (lat, lng) => h3.latLngToCell(lat, lng, BORDER_RESOLUTION),
  centreOf: (cell) => {
    const [lat, lng] = h3.cellToLatLng(cell);
    return { lat, lng };
  },
  outlineOf: (list) => h3.cellsToMultiPolygon(list, true) as BrickBorder,
};

function neighbours() {
  // West is brick W, east is brick E, and E's own map point stands wrongly in the west.
  const known = [-1.2, -0.8, -0.4, 0, 0.4, 0.8].flatMap((north) => [shop("W", north, -0.6), shop("W", north, -1), shop("E", north, 0.6), shop("E", north, 1)]);
  const index = indexPharmacies(known);
  assert.equal(brickByNeighbours(index, at(0, -0.7)), "W");
  assert.equal(brickByNeighbours(index, at(0, 0.7)), "E", "the pharmacies around a place decide, whatever the brick's own point says");
  assert.equal(brickByNeighbours(index, at(0, 9)), null, "a place far from every known pharmacy is in no border");
  assert.deepEqual([brickByNeighbours(index, at(0, 1.9)), brickByNeighbours(index, at(0, 2.2))], ["E", null], "a border stops a kilometre past the last known pharmacy, where the evidence stops");
  assert.equal(brickByNeighbours(indexPharmacies(known.slice(0, NEIGHBOURS_NEEDED - 1)), at(-1.2, -0.6)), null, "too few pharmacies are no evidence");
  assert.equal(brickByNeighbours(index, at(0, 0.3), (pharmacy) => pharmacy.brickId === "E"), "W", "a pharmacy left out does not vote, which is how the rule is measured");

  // A pharmacy somebody stood at counts as nearer than an address at the same distance.
  const even = [shop("A", 0, -0.5), shop("B", 0, 0.5, true), shop("A", 2, -2), shop("B", -2, 2)];
  assert.equal(brickByNeighbours(indexPharmacies(even), at(0, 0)), "B");

  const points = new Map([["W", at(0, -1)]]);
  const wrongTown = shop("W", 0, ADDRESS_TRUST_KM + 3);
  assert.deepEqual(usablePharmacies([shop("W", 0, 0), wrongTown, { ...wrongTown, stood: true }, shop("GONE", 0, 0)], points).map((entry) => entry.stood), [false, true], "an address geocoded into another town is dropped, a place somebody stood at is kept, a brick not in force is dropped");

  // The borders: every labelled hexagon is in its own brick's border and in nobody else's, and one odd address makes no island.
  const spot = cells.centreOf(cells.cellOf(at(0, -0.8).lat, at(0, -0.8).lng));
  const odd = Array.from({ length: 4 }, () => ({ ...spot, brickId: "ODD", stood: false }));
  assert.equal(brickByNeighbours(indexPharmacies([...known, ...odd]), spot), "ODD", "asked at that very spot, the odd addresses do win");
  const label = labelCells(indexPharmacies([...known, ...odd]), cells);
  const borders = bordersFromCells(label, cells);
  assert.deepEqual([...borders.keys()], ["E", "W"], "a few odd addresses alone inside another brick are noise, not a border");
  for (const [cell, brickId] of label) {
    const { lat, lng } = cells.centreOf(cell);
    const holding = [...borders].filter(([, border]) => insideBorder(lat, lng, border)).map(([id]) => id);
    assert.deepEqual(holding, [brickId]);
  }
}

function resolving() {
  const west: BrickBorder = [[box(0, -1, 1)]];
  // Brick E's point stands on the west side, nearer to the place than W's own.
  const bricks = [brick("W", "A1", 0, -1.9, west), brick("E", "A2", 0, -0.4)];
  const place = at(0, -0.6);
  assert.equal(resolveBrickForPoint(place.lat, place.lng, bricks.map((entry) => ({ ...entry, border: undefined })))?.brickId, "E", "with no border the nearest point answers, as before");
  const inside = resolveBrickForPoint(place.lat, place.lng, bricks);
  assert.deepEqual([inside?.brickId, inside?.areaCode, inside?.distanceKm], ["W", "A1", 0]);
  assert.equal(brickMatchConfidence(0), "High · inside the brick");
  const outside = at(0, 0.5);
  assert.equal(resolveBrickForPoint(outside.lat, outside.lng, bricks)?.brickId, "E", "outside every border the nearest point still answers");

  // 🔴 A rep's capture stays in his own area while that area has a brick near enough to trust.
  const own = { areaCodes: ["A2"], withinKm: 3 };
  assert.equal(resolveBrickForPoint(place.lat, place.lng, bricks, own)?.brickId, "E", "a neighbour's border never takes a capture out of the rep's own area");
  assert.equal(resolveBrickForPoint(place.lat, place.lng, bricks, { areaCodes: ["A1"], withinKm: 3 })?.brickId, "W", "a border of his own area does decide");
  assert.equal(resolveBrickForPoint(place.lat, place.lng, bricks, { areaCodes: ["A9"], withinKm: 3 })?.brickId, "W", "and where his area has nothing near, the border speaks");

  // A far map point no longer leaves a place inside the border without a brick.
  const farPoint = [brick("RURAL", "A1", 0, 15, [[box(0, 0, 2)]])];
  const clinic = at(0.5, 0.5);
  assert.equal(fileBrickForPoint(clinic.lat, clinic.lng, farPoint, { areaCodes: ["A9"], reachKm: 20, trustKm: 3 }).filed?.brickId, "RURAL");

  // 🔴 A hand-drawn border speaks before one worked out, whichever stands first in the list.
  const drawn = brick("DRAWN", "A1", 0, 3, [[box(0, -0.6, 0.3)]], true);
  for (const list of [[...bricks, drawn], [drawn, ...bricks]]) assert.equal(brickWhoseBorderHolds(place.lat, place.lng, list)?.brickId, "DRAWN");

  const ring: BrickBorder = [[box(0, 0, 2), box(0, 0, 1)]];
  assert.deepEqual([insideBorder(at(0, 1.5).lat, at(0, 1.5).lng, ring), insideBorder(at(0, 0).lat, at(0, 0).lng, ring)], [true, false], "a hole is not inside");
}

function drawing() {
  const open = box(0, 0, 1).slice(0, 4);
  const [saved] = drawnBorder([open], null);
  assert.deepEqual([saved.length, saved[0].length, saved[0][0]], [1, 5, saved[0][4]], "a drawn piece is closed for the person");
  // 🔴 The tool moves outer lines only: a brick standing inside another keeps its hole while the line surrounds it.
  const holed: BrickBorder = [[box(0, 0, 2), box(0, 0, 0.5)]];
  assert.equal(drawnBorder([box(0, 0, 3)], holed)[0].length, 2);
  assert.equal(drawnBorder([box(5, 5, 1)], holed)[0].length, 1);

  const refused = (pieces: unknown, words: RegExp) => assert.throws(() => drawnBorder(pieces, null), words);
  refused([], /at least one piece/);
  refused("x", /at least one piece/);
  refused([[[31, 30], [31.1, 30]]], /three corners/);
  refused([[[31, 30], [31.1, "a"], [31.1, 30.1]]], /not a place on the map/);
  refused([[[2, 48], [2.1, 48], [2.1, 48.1]]], /outside Egypt/);
  refused([[[31, 30], [31.1, 30.1], [31.1, 30], [31, 30.1]]], /crosses itself/);
  refused([Array.from({ length: MOST_CORNERS + 1 }, (_, step) => [31 + Math.cos((step / (MOST_CORNERS + 1)) * 2 * Math.PI) / 10, 30 + Math.sin((step / (MOST_CORNERS + 1)) * 2 * Math.PI) / 10])], /corners at most/);

  assert.equal(readBorder(null), null);
  assert.equal(readBorder([[[[31, 30], [31.1, 30]]]]), null, "a stored shape that is not a border leaves the brick on the nearest-point rule");
  assert.deepEqual(readBorder(holed), holed);
}

function doors() {
  const read = (file: string) => stripComments(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
  const route = read("app/api/territory-management/brick-borders/route.ts");
  assert.equal(route.match(/access\.role !== "Super Admin"/g)?.length, 2, "both the reading and the drawing are the Super Admin's");
  assert.match(route, /assertPermission\(access, "sales", "import"\)/);
  assert.match(read("app/(admin)/sales/territory-management/page.tsx"), /canDrawBorders=\{access\.role === "Super Admin"\}/);
  assert.doesNotMatch(read("app/employee-portals/territory-management/page.tsx"), /canDrawBorders/, "the portal twin never offers it");

  // Terra Draw has one door, reached by import(), so nobody downloads it who never draws.
  const door = read("src/lib/maps/border-drawing.ts");
  assert.doesNotMatch(door, /^import (?!type)[^;]*terra-draw/m);
  assert.match(door, /import\("terra-draw"\)/);
  // The worked-out borders have one writer, and it never writes a drawn one.
  const build = read("scripts/brick-borders-build.ts");
  assert.doesNotMatch(build, /drawn(_by_hr_id|_at)?:/, "the build never writes a drawn border");
  assert.match(build, /\.delete\(\)[^;]*\.is\("drawn", null\)/, "and never deletes a row that holds one");
  assert.doesNotMatch(read("src/lib/territory-management/brick-borders.ts"), /worked_out: (?!unknown)/, "and the screen never writes a worked-out one");
}

export function runBrickBordersTests() {
  neighbours();
  resolving();
  drawing();
  doors();
}
