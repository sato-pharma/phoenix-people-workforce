import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { accessRegistry } from "@/lib/security/access-registry";
import { parsePackedCounts } from "@/lib/territory-management/building-growth";
import {
  assignBuildingsToBricks,
  BUILDING_YEARS,
  type BuildingCell,
  buildingGain,
  buildingGainText,
  builtInOneYear,
  GROWTH_PERIODS,
  growthPeriodLabel,
  newBuildingShare,
  periodLeaders,
  placesWithoutBrick,
  rankBricksByGain,
  satelliteHref,
  UNRANKED_REASON_TEXT,
} from "@/lib/territory-management/building-growth-rules";
import { brickPlaceOf } from "@/lib/territory-management/service";

import { stripComments } from "./support/comment-strip.ts";

/**
 * NEW BUILDINGS BY BRICK (owner, 24 Dec 2026: "which bricks gained the most buildings each year from 2016 to 2023,
 * to see where new clinics and pharmacies open").
 *
 * What it pins:
 *   1. A year's gain is that June less the June before, a loss included; the ranking and the leader of each year
 *      follow the period asked for.
 *   2. A building goes to the NEAREST pin within reach, at every edge of the search grid; farther than that it is
 *      nobody's, and nothing is lost on the way.
 *   3. New building with no brick near it is told by the nearest brick, its distance and its direction; a place
 *      built in one year (solar park, greenhouses) and a hamlet are left out.
 *   4. A brick that cannot be measured is named with a reason and never ranked as zero; a broken read throws.
 *   5. The route asks territory:read and then the admin shell, before anything is read; the card shows every figure
 *      on a phone too and never scrolls sideways.
 */

const read = (path: string) => readFileSync(path, "utf8");
/** Eight Junes from a start and seven yearly gains. */
function years(start: number, ...gains: number[]): number[] {
  const counts = [start];
  for (const gain of gains) counts.push(counts[counts.length - 1] + gain);
  assert.equal(counts.length, BUILDING_YEARS.length, "the test's own series covers every year");
  return counts;
}
const cell = (lat: number, lng: number, counts: number[], all = counts[7]): BuildingCell => ({ all, counts, lat, lng });
const brick = (brickId: string, counts: number[], brickName = brickId) => ({ brickId, brickName, counts });

export function runTerritoryBuildingGrowthTests(): void {
  // ── 1. Gains, ranking, leaders ─────────────────────────────────────────────────────────────────────
  assert.deepEqual([...GROWTH_PERIODS], ["all", 2017, 2018, 2019, 2020, 2021, 2022, 2023], "the whole stretch, then the seven years that can gain on the one before");
  const steady = years(100, 10, 20, 30, -5, 0, 7, 8);
  assert.equal(buildingGain(steady, 2017), 10, "2017 is June 2017 less June 2016");
  assert.equal(buildingGain(steady, 2020), -5, "a loss is a loss, never clipped to zero");
  assert.equal(buildingGain(steady, "all"), 70, "the whole stretch is the last June less the first");
  assert.equal(buildingGain(steady, 2016), 0, "the first year has nothing before it to gain on");
  assert.deepEqual([buildingGainText(1234), buildingGainText(0), buildingGainText(-56)], ["+1,234", "0", "−56"]);
  assert.equal(growthPeriodLabel("all"), "2016 to 2023");
  assert.equal(newBuildingShare({ all: 280, counts: steady }), 25, "70 of today's 280 buildings are new");
  assert.equal(newBuildingShare({ all: 0, counts: years(0, 0, 0, 0, 0, 0, 0, 0) }), null, "nothing standing has no share");

  const early = brick("early", years(0, 90, 0, 0, 0, 0, 0, 0));
  const late = brick("late", years(0, 0, 0, 0, 0, 0, 0, 80));
  const both = brick("both", years(0, 50, 0, 0, 0, 0, 0, 50));
  assert.deepEqual(rankBricksByGain([early, late, both], "all").map((row) => row.brickId), ["both", "early", "late"]);
  assert.deepEqual(rankBricksByGain([early, late, both], 2023).map((row) => row.brickId), ["late", "both", "early"], "a year ranks by that year alone");
  assert.deepEqual(rankBricksByGain([brick("2", steady, "ب"), brick("1", steady, "أ")], "all").map((row) => row.brickId), ["1", "2"], "equal gains fall in name order, so the list never shuffles");
  const leaders = periodLeaders([early, late, both]);
  assert.deepEqual(leaders.map((leader) => leader.brick?.brickId ?? null), ["both", "early", null, null, null, null, null, "late"], "each year names its own leader, and a year nobody gained in names none");

  // ── 2. The nearest pin, within reach ───────────────────────────────────────────────────────────────
  const one = years(0, 1, 0, 0, 0, 0, 0, 0);
  const pins = [
    { brickId: "west", lat: 30.05, lng: 31.1001 },
    { brickId: "east", lat: 30.05, lng: 31.13 },
    { brickId: "north", lat: 30.1399, lng: 31.05 },
    { brickId: "alone", lat: 25, lng: 32 },
  ];
  const shared = assignBuildingsToBricks({
    cells: [
      cell(30.05, 31.0995, one, 5), // over the grid line from "west", sixty metres away
      cell(30.05, 31.12, one, 7), // nearer "east"
      cell(30.05, 31.05, one, 11), // 4.8 km from "west", 10 km from "north"
      cell(30.05, 30.9999, one, 13), // 9.6 km from "west", two grid columns away
      cell(30.05, 30.98, one, 17), // 11.5 km from "west": nobody's
      cell(22, 25, one, 19), // the desert
    ],
    pins,
  });
  assert.equal(shared.byBrick.get("west")?.all, 5 + 11 + 13, "the nearest pin takes the building, across the grid lines and up to the reach");
  assert.equal(shared.byBrick.get("east")?.all, 7);
  assert.equal(shared.byBrick.get("north")?.all, 0, "a pin that is second nearest gets nothing");
  assert.equal(shared.byBrick.get("alone")?.all, 0, "a pin with nothing around it is there, and empty");
  assert.equal(shared.beyondReach.all, 17 + 19, "past ten kilometres a building is nobody's");
  assert.equal(shared.total.all, 72, "and no building is lost on the way");
  assert.equal([...shared.byBrick.values()].reduce((sum, row) => sum + buildingGain(row.counts, "all"), 0) + buildingGain(shared.beyondReach.counts, "all"), 6);
  assert.equal(shared.beyond.length, 2, "what is nobody's is handed on, so it can be told as a place");

  // ── 3. New building with no brick near it ──────────────────────────────────────────────────────────
  const town = years(0, 100, 100, 100, 100, 100, 100, 200);
  const solar = years(0, 0, 0, 900, 50, 50, 0, 0);
  assert.equal(builtInOneYear(town), false, "a town grows over all seven years");
  assert.equal(builtInOneYear(solar), true, "a solar park or greenhouses arrive in one");
  assert.equal(builtInOneYear(years(10, 0, 0, 0, 0, 0, 0, 0)), false, "nothing gained is not a jump");
  const pin = [{ brickId: "rehab", lat: 30, lng: 31 }, { brickId: "far", lat: 25, lng: 32 }];
  const places = placesWithoutBrick({
    cells: [
      cell(29.8, 31.2, town, 900),
      cell(29.9, 31.2, town.map((count) => count * 3), 3000),
      cell(29.85, 30.2, solar, 1000),
      cell(29.85, 30.6, years(0, 10, 10, 10, 10, 10, 10, 10), 5000),
      cell(24, 32, town, 800),
    ],
    groupOf: (lat, lng) => `${Math.floor(lat)}:${lng}`,
    pins: pin,
  });
  assert.deepEqual(places.map((place) => [place.nearest.brickId, buildingGain(place.counts, "all"), place.all]), [["rehab", 3200, 3900], ["far", 800, 800]], "cells of one patch are one place, biggest first; the solar park and the hamlet are out");
  assert.ok(Math.abs(places[0].lat - 29.875) < 1e-9, "a place sits in the middle of the new building, weighted by it");
  assert.deepEqual([places[0].km, places[0].direction], [24, "south-east"], "told by distance and direction from the nearest pin");
  assert.deepEqual([places[1].km, places[1].direction], [111, "south"]);
  const compass = (lat: number, lng: number) => placesWithoutBrick({ cells: [cell(lat, lng, town)], groupOf: () => "x", pins: [pin[0]] })[0].direction;
  assert.deepEqual([compass(31, 31), compass(30, 32), compass(30, 30), compass(30.5, 30.5)], ["north", "east", "west", "north-west"]);
  assert.equal(satelliteHref({ lat: 29.875, lng: 31.2 }), "https://www.google.com/maps/@?api=1&map_action=map&center=29.87500,31.20000&zoom=13&basemap=satellite");

  // ── 4. What cannot be measured is said, never a zero ───────────────────────────────────────────────
  assert.deepEqual(parsePackedCounts("88a,1,2,3,4,5,6,7,8,90;89b,0,0,0,0,0,0,0,0,4"), [
    { all: 90, cell: "88a", counts: [1, 2, 3, 4, 5, 6, 7, 8] },
    { all: 4, cell: "89b", counts: [0, 0, 0, 0, 0, 0, 0, 0] },
  ]);
  for (const broken of ["88a,1,2,3", "88a,1,2,3,4,5,6,7,8,", "88a,1,2,x,4,5,6,7,8,9", ",1,2,3,4,5,6,7,8,9"]) {
    assert.throws(() => parsePackedCounts(broken), /could not be read in full/, `a piece that misses a figure is a broken read: ${broken}`);
  }
  const good = { lat: 30, lng: 31, provider: "google", status: "success" };
  assert.deepEqual(brickPlaceOf(good, new Set()), { lat: 30, lng: 31 });
  assert.deepEqual(brickPlaceOf(good, new Set(["30,31"])), { reason: "shared-fallback" }, "a point two bricks share is neither one's place");
  assert.deepEqual(brickPlaceOf({ ...good, status: "shared_fallback" }, new Set()), { reason: "shared-fallback" });
  assert.deepEqual(brickPlaceOf({ ...good, status: "wrong_region" }, new Set()), { reason: "wrong-region" });
  assert.deepEqual(brickPlaceOf(undefined, new Set()), { reason: "missing" });
  assert.deepEqual(Object.keys(UNRANKED_REASON_TEXT).sort(), ["missing", "shared-fallback", "uncounted", "wrong-region"], "every reason a brick is not ranked has its words");

  const reader = stripComments(read("src/lib/territory-management/building-growth.ts"));
  assert.match(reader, /counted\.all === 0\) view\.unranked\.push\(/, "a brick with nothing counted around it is named, never ranked at zero");
  assert.match(reader, /loadTerritoryFilters\(params\.lineCode, params\.access\)/, "the bricks are cut to the areas the caller's own picker offers");
  assert.match(reader, /if \(pins\.length === 0\) return Promise\.reject\(/, "no pin at all is a failed read, never an Egypt with no brick");
  assert.match(reader, /catch \(error\) \{[\s\S]*emptyBuildingGrowthView\(true,/, "an unreadable source answers in words");

  // ── 5. The route, the table and the card ───────────────────────────────────────────────────────────
  const route = stripComments(read("app/api/territory-management/building-growth/route.ts"));
  const gate = route.indexOf('await assertPermission(access, "territory", "read");');
  const adminOnly = route.indexOf('resolveNavigationMode(access) !== "admin"');
  assert.ok(gate > 0 && adminOnly > gate && route.indexOf("await loadBuildingGrowth(") > adminOnly, "territory:read, then the admin shell, then the read");
  assert.deepEqual(accessRegistry.find((row) => row.pattern === "/api/territory-management/building-growth")?.permission, { resource: "territory", action: "read" });

  const migration = read("supabase/migrations/20261224014451_open_geo_building_counts.sql");
  assert.match(migration, /alter table public\.geo_open_building_counts enable row level security;/);
  assert.match(migration, /revoke all on table public\.geo_open_building_counts from public, anon, authenticated;/, "no browser role reads the table");
  assert.match(migration, /revoke execute on function public\.geo_open_building_counts_packed\(\) from public, anon, authenticated;/, "nor calls its reader");

  const card = stripComments(read("src/components/territory-management/building-growth-card.tsx"));
  assert.match(card, /<table className="hidden w-full table-fixed @\[48rem\]:table">/, "the table is fitted to its own width");
  assert.match(card, /<ol className="divide-y divide-slate-200 @3xl:hidden">/, "and under it every brick is a card");
  assert.doesNotMatch(card, /overflow-x|min-w-\[|truncate|line-clamp|whitespace-nowrap|rounded/, "nothing scrolls sideways, nothing is cut, no round corner");
  const widths = [...card.matchAll(/<col className="w-\[([\d.]+)%\]"( key=\{year\})?/g)].map(([, width, perYear]) => Number(width) * (perYear ? BUILDING_YEARS.length - 1 : 1));
  assert.equal(widths.reduce((sum, width) => sum + width, 0), 100, "the columns fill the table exactly");
  assert.match(card, /BUILDING_SOURCE/, "Google is credited, as the licence asks");
  const workspace = stripComments(read("src/components/territory-management/territory-map-workspace.tsx"));
  assert.match(workspace, /canSeeHexagons && lineCode \? \(\s*<BuildingGrowthCard/, "drawn on the admin screen alone");
}
