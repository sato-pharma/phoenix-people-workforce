import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { closeRing, h3CellsFrom } from "@/lib/maps/h3-cells";
import { binExpensePoints, expenseHexAsPoint, expenseHexRegionLabel } from "@/lib/outstation/expense-hexagons";
import { MY_MAP_LAYER_COLOUR } from "@/lib/phoenix-crm/my-map-rules";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import { accessRegistry } from "@/lib/security/access-registry";
import {
  countTerritoryHexagons,
  EMPTY_HEXAGON_STROKE,
  HEXAGON_COLOUR,
  HEXAGON_COLOUR_BY_LABEL,
  HEXAGON_OPEN_DATA,
  HEXAGON_OPEN_DATA_SOURCE,
  growthCellsAround,
  hexagonCustomerWord,
  hexagonLegend,
  hexagonMax,
  hexagonOpenChoices,
  hexagonPaint,
  hexagonFrame,
  hexagonsDrawn,
  hexagonStep,
  hexagonValue,
  TERRITORY_HEXAGON_KEYS,
  territoryHexagonOpenDataText,
  territoryHexagonPopupHtml,
  territoryHexagonText,
  territorySeatsOfAreas,
  withNewBuildings,
  withOpenHexagonFacts,
} from "@/lib/territory-management/hexagon-rules";

import { stripComments } from "./support/comment-strip.ts";

/**
 * H3 HEXAGONS (owner, 15 Dec 2026: "H3 hexagons", on "Both screens").
 *
 * What it pins:
 *   1. The Expense heatmap's binning sums spend and trips per hexagon and keeps the approved and pending halves
 *      apart; a cell whose dots carried no split prints none.
 *   2. Territory Management's hexagons carry AM, PM and Pharmacies as three counts and NO total — not in the
 *      shape, not in the popup, not in the colour scale; a customer is counted once per hexagon and list; empty
 *      hexagons inside an area are kept; a hexagon with a customer outside every outline is not dropped.
 *   3. The hexagon route asserts `territory:read` and refuses a portal-shell caller ("Admin only"); the server
 *      reads the REAL world only; the territories are matched by their own line and area codes.
 *   4. The map engine draws every hexagon from ONE source with one fill and one line layer.
 *   5. Both switches start where nothing changes: territory hexagons OFF, the heatmap on Dots; `h3-js` is never
 *      imported statically, so a browser that never presses Hexagons never downloads it.
 */

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function sourceFiles(root: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) found.push(path);
  }
  return found;
}

/** A stand-in for H3: one "cell" per whole degree. */
const fakeCell = (lat: number, lng: number) => `${Math.floor(lat)}:${Math.floor(lng)}`;
const fakeBoundary = (cell: string): Array<[number, number]> => {
  const [lat, lng] = cell.split(":").map(Number);
  return [
    [lng, lat],
    [lng + 1, lat],
    [lng + 1, lat + 1],
    [lng, lat],
  ];
};

function seat(partial: Partial<OrgSeat> & { seatId: string }): OrgSeat {
  return {
    parentSeatId: null,
    tier: "REP",
    path: [partial.seatId],
    occupantHrId: null,
    lineCode: "cns",
    lineName: "CNS",
    areaCode: "CA1",
    areaName: "Cairo 1",
    regionName: "Cairo",
    seatLabel: null,
    ...partial,
  };
}

export function runH3HexagonsTests(): void {
  // ── 1. The Expense heatmap's binning ───────────────────────────────────────────────────────────────
  const bins = binExpensePoints(
    [
      { lat: 30.05, lng: 31.2, weight: 1000, count: 2, region: "Cairo", approvedWeight: 600, pendingWeight: 400, approvedCount: 1, pendingCount: 1 },
      { lat: 30.6, lng: 31.9, weight: 500, count: 1, region: "Qalyubia", approvedWeight: 0, pendingWeight: 500, approvedCount: 0, pendingCount: 1 },
      { lat: 30.4, lng: 31.5, weight: 250, count: 1, region: "Cairo" },
      { lat: 25.7, lng: 32.6, weight: 300, count: 3, region: "Luxor" },
      { lat: Number.NaN, lng: 31, weight: 9999, count: 9 },
    ],
    fakeCell,
  );
  assert.equal(bins.length, 2, "three dots in one cell and one in another make two hexagons; a dot with no point is not binned");
  const cairo = bins.find((bin) => bin.cell === "30:31");
  assert.ok(cairo, "the Cairo cell exists");
  assert.equal(cairo.weight, 1750, "a hexagon's spend is the sum of every dot inside it");
  assert.equal(cairo.count, 4, "and its trips the sum of theirs");
  assert.equal(cairo.approvedWeight, 600, "approved spend sums only the approved halves");
  assert.equal(cairo.pendingWeight, 900, "pending spend sums only the pending halves — never folded into approved");
  assert.equal(cairo.approvedCount, 1, "approved trips stay apart");
  assert.equal(cairo.pendingCount, 2, "pending trips stay apart");
  assert.equal(cairo.destinations, 3, "the hexagon knows how many destinations it holds");
  assert.deepEqual(cairo.regions, ["Cairo", "Qalyubia"], "each place is named once");
  assert.equal(bins[0].cell, "30:31", "the hexagons come biggest spend first");
  const luxor = expenseHexAsPoint(bins[1]);
  assert.equal(luxor.weight, 300);
  assert.ok(!("approvedWeight" in luxor) && !("pendingWeight" in luxor), "a hexagon whose dots carried no split prints no approved/pending line");
  assert.equal(expenseHexAsPoint(cairo).pendingWeight, 900, "a split hexagon hands its halves to the popup");
  assert.equal(expenseHexRegionLabel(["A", "B", "C", "D", "E"]), "A · B · C and 2 more", "every name is spelled out, the rest counted — never an ellipsis");
  assert.equal(expenseHexRegionLabel([]), "Unassigned");

  // ── 2. Territory hexagons: three counts apart, empty ones kept ─────────────────────────────────────
  const { hexagons, coverDropped } = countTerritoryHexagons({
    cover: ["30:31", "30:32", "31:31", "30:31"],
    pins: [
      { lat: 30.1, lon: 31.1, layer: "AM", customer: 0 },
      { lat: 30.2, lon: 31.2, layer: "AM", customer: 0 },
      { lat: 30.3, lon: 31.3, layer: "PM", customer: 0 },
      { lat: 30.4, lon: 31.4, layer: "PM", customer: 1 },
      { lat: 30.5, lon: 31.5, layer: "Pharmacy", customer: 2 },
      { lat: 27.5, lon: 30.5, layer: "Pharmacy", customer: 3 },
    ],
    bricks: [
      { lat: 30.9, lng: 32.9 },
      { lat: 30.8, lng: 32.8 },
    ],
    cellOf: fakeCell,
    boundaryOf: fakeBoundary,
  });
  assert.equal(coverDropped, false);
  assert.deepEqual(
    hexagons.map((hexagon) => hexagon.cell),
    ["27:30", "30:31", "30:32", "31:31"],
    "every cell inside the outlines is a hexagon, the empty one included, and a customer outside them is never dropped",
  );
  const busy = hexagons.find((hexagon) => hexagon.cell === "30:31");
  assert.deepEqual(
    busy && { am: busy.am, pm: busy.pm, pharmacy: busy.pharmacy, bricks: busy.bricks },
    { am: 1, pm: 2, pharmacy: 1, bricks: 0 },
    "two places of one doctor are one AM doctor there; his PM place counts him in PM by its own session; a pharmacy is its own figure",
  );
  const empty = hexagons.find((hexagon) => hexagon.cell === "31:31");
  assert.deepEqual(empty && [empty.am, empty.pm, empty.pharmacy, empty.bricks], [0, 0, 0, 0], "an empty hexagon is drawn as empty — the gap the owner asked to see");
  assert.equal(hexagons.find((hexagon) => hexagon.cell === "30:32")?.bricks, 2, "a brick is counted in the hexagon its centroid falls in");
  for (const hexagon of hexagons) {
    assert.deepEqual(Object.keys(hexagon).sort(), [...TERRITORY_HEXAGON_KEYS].sort(), "a hexagon carries its allow-list only — no total, no name, no id, no point");
  }
  assert.ok(!(TERRITORY_HEXAGON_KEYS as readonly string[]).some((key) => /total|sum|all/i.test(key)), "no key adds the three lists");
  const dropped = countTerritoryHexagons({ cover: ["1:1", "2:2", "3:3"], pins: [{ lat: 30.1, lon: 31.1, layer: "AM", customer: 0 }], bricks: [], cellOf: fakeCell, boundaryOf: fakeBoundary, coverLimit: 2 });
  assert.equal(dropped.coverDropped, true, "a selection too wide to draw cell by cell says so");
  assert.deepEqual(dropped.hexagons.map((hexagon) => hexagon.cell), ["30:31"], "and still draws every occupied hexagon");

  // The popup: three figures side by side, and the bricks.
  const text = territoryHexagonText({ am: 4, pm: 12, pharmacy: 3, bricks: 1 });
  assert.equal(text, "AM 4 · PM 12 · Pharmacies 3 · Bricks 1", "AM, PM and Pharmacies are printed apart, then the bricks");
  assert.ok(!/\b19\b/.test(text), "the three lists are never added into one figure");
  // The pharmacy list is named as a kind of customer, never "Pharmacies customer" (owner review, 15 Dec 2026).
  assert.ok(territoryHexagonPopupHtml({ am: 1, pm: 1, pharmacy: 0, bricks: 0, population: 0, openPharmacies: 0, newBuildings: 0 }, "Pharmacy").includes("No pharmacy customer here"), "an empty hexagon on the pharmacy list reads in plain English");
  assert.equal(hexagonCustomerWord("Pharmacy"), "Pharmacy", "the legend reads 'Pharmacy customers in a hexagon'");
  assert.equal(hexagonCustomerWord("AM", true), "AM", "AM and PM keep their own names");
  const legendSource = readFileSync("src/components/territory-management/territory-map-workspace.tsx", "utf8");
  assert.match(legendSource, /\$\{hexagonCustomerWord\(hexagonColourBy\)\} customers in a hexagon:/, "the legend names the list through the same word");
  const html = territoryHexagonPopupHtml({ am: 0, pm: 2, pharmacy: 1, bricks: 0, population: 0, openPharmacies: 0, newBuildings: 0 }, "AM");
  assert.ok(html.includes("No AM customer here"), "a hexagon with nobody of the chosen list says so in words");
  assert.ok(html.includes("AM 0 · PM 2 · Pharmacies 1 · Bricks 0"), "the popup prints all three counts, whichever list colours the map");
  const popupFigures: string[] = html.replace(/<[^>]+>|#[0-9a-fA-F]{3,6}|\d+px/g, " ").match(/\d+/g) ?? [];
  assert.ok(!popupFigures.includes("3"), "no figure in the popup is the sum of the three lists");

  // The colour: ONE list's own hue, light to dark; nobody = a hollow grey outline.
  assert.deepEqual(hexagonPaint(0, 10, "PM"), { fill: "#ffffff", fillOpacity: 0, stroke: EMPTY_HEXAGON_STROKE }, "a hexagon with none of the chosen list is hollow, outlined grey");
  for (const count of [1, 4, 7, 10]) {
    assert.equal(hexagonPaint(count, 10, "Pharmacy").fill, MY_MAP_LAYER_COLOUR.Pharmacy, "every step is the chosen list's own colour");
  }
  assert.ok(hexagonPaint(10, 10, "AM").fillOpacity > hexagonPaint(1, 10, "AM").fillOpacity, "more customers, darker hexagon");
  assert.equal(hexagonStep(10, 10), 4, "the busiest hexagon is the darkest step");
  assert.deepEqual(hexagonLegend(10).map((step) => step.label), ["1–2", "3–5", "6–7", "8–10"], "the legend's ranges cover 1 to the busiest hexagon without a gap");
  assert.deepEqual(hexagonLegend(1).map((step) => step.label), ["1"], "one customer at most is one step, never four copies of 1");
  for (let count = 1; count <= 10; count += 1) {
    const step = hexagonStep(count, 10);
    const [low, high] = hexagonLegend(10)[step - 1].label.split("–").map(Number);
    assert.ok(count >= low && count <= (high ?? low), `the legend names the step a count of ${count} is drawn in`);
  }

  // ── 2b. The two open-data facts: beside the three lists, never inside them ─────────────────────────
  // Owner, 15 Dec 2026: "Kontur Population (H3) · Overture Maps Places".
  const withFacts = withNewBuildings(
    withOpenHexagonFacts(
      [
        { cell: "a", boundary: [], am: 2, pm: 1, pharmacy: 1, bricks: 0 },
        { cell: "b", boundary: [], am: 0, pm: 0, pharmacy: 0, bricks: 1 },
        { cell: "c", boundary: [], am: 0, pm: 0, pharmacy: 0, bricks: 0 },
      ],
      new Map([["a", { population: 12_345, pharmacies: 3 }]]),
    ),
    new Map([
      ["a", { all: 2_000, counts: [100, 0, 0, 0, 0, 0, 0, 640] }],
      ["c", { all: 50, counts: [30, 0, 0, 0, 0, 0, 0, 25] }],
    ]),
  );
  assert.deepEqual(
    withFacts.map((hexagon) => [hexagon.cell, hexagon.population, hexagon.openPharmacies]),
    [["a", 12_345, 3], ["b", 0, 0], ["c", 0, 0]],
    "each hexagon takes its own cell's facts; a cell with no row reads 0 people and 0 pharmacies",
  );
  assert.deepEqual([withFacts[0].am, withFacts[0].pm, withFacts[0].pharmacy], [2, 1, 1], "the facts never change a customer count");
  assert.equal(hexagonValue(withFacts[0], "AM"), 2, "colouring by a list reads that list alone");
  assert.equal(hexagonValue(withFacts[0], "Pharmacy"), 1, "the Pharmacies list stays the CUSTOMER count, never the open map's pharmacies");
  assert.equal(hexagonValue(withFacts[0], "Population"), 12_345);
  assert.equal(hexagonValue(withFacts[0], "OpenPharmacies"), 3);
  assert.equal(hexagonMax(withFacts, "Population"), 12_345, "the colour scale of an open-data fact runs to its own largest hexagon");
  assert.equal(hexagonPaint(12_345, 12_345, "Population").fill, HEXAGON_COLOUR.Population, "population is drawn in its own colour");
  assert.equal(hexagonPaint(3, 3, "OpenPharmacies").fill, HEXAGON_COLOUR.OpenPharmacies, "and so are the open map's pharmacies");
  assert.notEqual(HEXAGON_COLOUR.OpenPharmacies, MY_MAP_LAYER_COLOUR.Pharmacy, "the open map's pharmacies never wear the Pharmacies customers' colour");
  assert.equal(new Set(Object.values(HEXAGON_COLOUR)).size, 6, "six choices, six different colours");
  // New buildings (owner, 24 Dec 2026): a third market fact, on the same terms.
  assert.deepEqual(withFacts.map((hexagon) => hexagon.newBuildings), [540, 0, -5], "June 2023 less June 2016; a cell with no building reads 0, and a loss is a loss");
  assert.equal(hexagonValue(withFacts[0], "NewBuildings"), 540);
  assert.equal(hexagonPaint(-5, 540, "NewBuildings").fillOpacity, 0, "a hexagon that lost buildings is hollow, never painted as growth");
  assert.deepEqual(hexagonOpenChoices({ openData: true, buildings: true }), ["Population", "OpenPharmacies", "NewBuildings"]);
  assert.deepEqual(hexagonOpenChoices({ openData: false, buildings: true }), ["NewBuildings"], "one open source can fail without taking the other's colour away");
  assert.deepEqual(hexagonOpenChoices({ openData: true, buildings: false }), ["Population", "OpenPharmacies"]);
  const grown = territoryHexagonPopupHtml(withFacts[0], "NewBuildings", true, true);
  assert.ok(grown.includes("New buildings, 2016 to 2023: 540"), "colouring by new buildings heads the popup with them");
  assert.ok(grown.includes("Population 12,345 · Pharmacies on the open map 3 · New buildings +540"), "on the market line, beside the other two");
  assert.ok(territoryHexagonPopupHtml(withFacts[2], "NewBuildings", true, true).includes("No new building here, 2016 to 2023"));
  assert.ok(!territoryHexagonPopupHtml(withFacts[0], "AM", true, false).includes("New buildings"), "counts that could not be read are not printed");
  assert.deepEqual(hexagonLegend(40_000).map((step) => step.label), ["1–10,000", "10,001–20,000", "20,001–30,000", "30,001–40,000"], "a population legend prints its thousands");

  // A new city grows past the outermost pin: the hexagons out there are drawn, and only for this colour.
  const built = (gain: number) => ({ all: gain, counts: [0, 0, 0, 0, 0, 0, 0, gain] });
  const around = growthCellsAround({
    brickIds: new Set(["rehab"]),
    brickOfHexagon: new Map([["inside", "rehab"], ["past", "rehab"], ["quiet", "rehab"], ["theirs", "other"]]),
    byHexagon: new Map([["inside", built(900)], ["past", built(5_000)], ["quiet", built(9)], ["theirs", built(700)], ["nobody", built(800)]]),
    drawn: new Set(["inside"]),
  });
  assert.deepEqual(around, ["past"], "outside the outline, only what went up nearest to a brick of these areas, ten buildings or more");
  const outside = { ...withFacts[1], cell: "past", newBuildings: 5_000 };
  const view = { growthAround: [outside], hexagons: withFacts };
  assert.deepEqual(hexagonsDrawn(view, "NewBuildings").map((hexagon) => hexagon.cell), ["a", "b", "c", "past"]);
  for (const by of ["AM", "PM", "Pharmacy", "Population", "OpenPharmacies"] as const) {
    assert.deepEqual(hexagonsDrawn(view, by), withFacts, `${by} draws the areas alone, exactly as before`);
    assert.deepEqual(hexagonFrame(view, by), [], `and ${by} leaves the map where the reader left it`);
  }
  // The new ground is what this colour is for, so the map opens out to hold it instead of cutting it off the edge.
  const far = { ...outside, boundary: [[31.9, 29.7], [31.95, 29.75], [31.9, 29.7]] as Array<[number, number]> };
  const frame = hexagonFrame({ growthAround: [far], hexagons: withFacts }, "NewBuildings");
  assert.ok(frame.some((corner) => corner.lat === 29.7 && corner.lng === 31.9), "a hexagon past the outline is inside the frame, its [lng, lat] corners read the right way round");
  assert.equal(frame.length, [...withFacts, far].reduce((sum, hexagon) => sum + hexagon.boundary.length, 0), "together with every hexagon of the areas");
  assert.deepEqual(hexagonFrame({ growthAround: [], hexagons: withFacts }, "NewBuildings"), [], "with nothing outside, the map stays where it was");

  const factText = territoryHexagonText(withFacts[0]);
  assert.ok(!/12,345|Population/.test(factText), "the customers' line never carries the population");
  assert.equal(territoryHexagonOpenDataText(withFacts[0]), "Population 12,345 · Pharmacies on the open map 3", "the market line prints the two facts apart");
  const factPopup = territoryHexagonPopupHtml(withFacts[0], "Population");
  assert.ok(factPopup.includes("12,345 people live here"), "colouring by population heads the popup with the people");
  assert.ok(factPopup.includes("AM 2 · PM 1 · Pharmacies 1 · Bricks 0"), "and still prints the three lists side by side");
  assert.ok(factPopup.includes("Population 12,345 · Pharmacies on the open map 3"), "with the open data on a line of its own");
  assert.ok(territoryHexagonPopupHtml(withFacts[1], "OpenPharmacies").includes("No pharmacy here on the open map"), "an empty hexagon on the open map says so in words");
  assert.ok(!territoryHexagonPopupHtml(withFacts[0], "AM", false).includes("Population"), "facts that could not be read are not printed as zeros");
  assert.match(HEXAGON_OPEN_DATA_SOURCE.Population, /Kontur Population .*CC BY 4\.0/, "Kontur is credited, as its licence asks");
  assert.match(HEXAGON_OPEN_DATA_SOURCE.OpenPharmacies, /Overture Maps.*only part of Egypt's pharmacies/, "the open map's gaps are said, never passed off as a market count");
  assert.equal(HEXAGON_COLOUR_BY_LABEL.OpenPharmacies, "Pharmacies on the open map");
  assert.deepEqual([...HEXAGON_OPEN_DATA], ["Population", "OpenPharmacies"]);

  const migration = read("supabase/migrations/20261215040533_open_geo_hexagon_facts.sql");
  assert.match(migration, /alter table public\.geo_open_hexagon_facts enable row level security;/, "the facts table has RLS on");
  assert.match(migration, /revoke all on table public\.geo_open_hexagon_facts from public, anon, authenticated;/, "and no browser role reads it");
  assert.match(migration, /revoke execute on function public\.geo_open_hexagon_facts_for\(text\[\]\) from public, anon, authenticated;/, "nor calls its reader");

  // ── 3. Seats, the route, the reader ────────────────────────────────────────────────────────────────
  const others = seat({ seatId: "OTHERS", tier: "DM", isOtherPseudoDm: true });
  const picked = territorySeatsOfAreas(
    [
      seat({ seatId: "R1" }),
      seat({ seatId: "R1" }),
      seat({ seatId: "R2", areaCode: "CA2" }),
      seat({ seatId: "R3", lineCode: "pedia" }),
      seat({ seatId: "R4", path: ["OTHERS", "R4"] }),
      seat({ seatId: "DM1", tier: "DM" }),
      others,
    ],
    "cns",
    new Set(["CA1"]),
    (seatId) => seatId === "OTHERS",
  );
  assert.deepEqual(picked.map((entry) => entry.seatId), ["R1"], "a territory is in when its own line and area codes match — once, never another area's, another line's, a manager's or one under \"Others\"");

  const route = stripComments(read("app/api/territory-management/hexagons/route.ts"));
  const gate = route.indexOf('await assertPermission(access, "territory", "read");');
  assert.ok(gate > 0, "the hexagon route asserts territory:read, the same key as the map beside it");
  const adminOnly = route.indexOf('resolveNavigationMode(access) !== "admin"');
  assert.ok(adminOnly > gate, "and refuses a portal-shell caller — the hexagons are the admin screen's alone");
  assert.ok(route.indexOf("loadTerritoryHexagons(") > adminOnly, "both checks run before anything is read");
  assert.deepEqual(
    accessRegistry.find((row) => row.pattern === "/api/territory-management/hexagons")?.permission,
    { resource: "territory", action: "read" },
    "the access registry lists the route under the key it checks",
  );

  const reader = stripComments(read("src/lib/territory-management/hexagons.ts"));
  assert.match(reader, /readWorldFacts\(\s*seats\.map\(\(seat\) => seat\.seatId\),\s*false,/, "only the real world is counted (is_test = false)");
  assert.match(reader, /buildMyMapPins\(/, "the pins' lists come from My map's own rules, never re-derived");
  assert.match(reader, /await loadTerritoryMap\(params\)/, "the areas are read through the scoped map loader, so a forged area is refused here too");
  assert.match(reader, /catch \(error\) \{[\s\S]*emptyTerritoryHexagonView\(true,/, "an unreadable source answers unavailable in words, never throws to the page");
  assert.match(reader, /\.rpc\("geo_open_hexagon_facts_for", \{ cells \}\)/, "the open-data facts of every drawn cell come in ONE call, never a .in() past the header limit");
  assert.match(reader, /buildings: buildings !== null/, "building counts that could not be read say so, and the rest still draws");
  assert.match(reader, /openData: openFacts !== null/, "facts that could not be read say so, and the customers still draw");

  for (const file of ["src/lib/territory-management/hexagon-rules.ts", "src/lib/territory-management/hexagons.ts", "src/components/territory-management/territory-map-workspace.tsx"]) {
    assert.doesNotMatch(
      stripComments(read(file)),
      /\.(am|pm|pharmacy)\s*\+|\+\s*[\w.]*\.(am|pm|pharmacy)\b/,
      `${file} never adds AM, PM and Pharmacies together`,
    );
  }

  // ── 4. The engine: one source for every hexagon ────────────────────────────────────────────────────
  const engine = stripComments(read("src/lib/maps/open-map.ts"));
  const hexStart = engine.indexOf("class OpenHexLayer");
  // The class alone, up to its own closing brace: another layer may stand after it.
  const hexClass = engine.slice(hexStart, engine.indexOf("\n  }\n", hexStart));
  assert.ok(hexClass.startsWith("class OpenHexLayer"), "the engine draws hexagons in OpenHexLayer");
  assert.equal(hexClass.match(/\.addSource\(/g)?.length, 1, "every hexagon is one feature of ONE source, never a source per hexagon");
  assert.equal(hexClass.match(/\.addLayer\(/g)?.length, 2, "drawn by one fill layer and one line layer");
  assert.match(hexClass, /features: this\.hexagons\.map\(/, "the hexagons become the features of one collection");
  assert.match(hexClass, /type: "fill"/);
  assert.match(hexClass, /type: "line"/);
  assert.match(engine, /HexLayer: OpenHexLayer,/, "the engine hands the hexagon layer to every screen");

  // The H3 door: rings closed, GeoJSON order asked for, nothing for a line.
  const calls: string[] = [];
  const cells = h3CellsFrom({
    latLngToCell: (lat: number, lng: number, resolution: number) => `${lat}|${lng}|${resolution}`,
    cellToBoundary: (cell: string, geoJson?: boolean) => {
      calls.push(`boundary ${cell} ${geoJson}`);
      return [
        [31.123456789, 30.987654321],
        [31.2, 30.9],
        [31.123456789, 30.987654321],
      ];
    },
    polygonToCells: (polygon: number[][] | number[][][], resolution: number, geoJson?: boolean) => {
      calls.push(`polygon ${JSON.stringify(polygon)} ${resolution} ${geoJson}`);
      return ["a", "b"];
    },
  } as unknown as Parameters<typeof h3CellsFrom>[0]);
  assert.equal(cells.cellOf(30, 31, 7), "30|31|7");
  assert.deepEqual(cells.boundaryOf("x")[0], [31.12346, 30.98765], "a cell's outline is rounded to about a metre");
  assert.ok(calls.includes("boundary x true"), "the outline is asked for in [lng, lat] order");
  assert.deepEqual(cells.cellsInside([[31, 30], [32, 30], [32, 31]], 7), ["a", "b"]);
  assert.ok(calls.includes("polygon [[[31,30],[32,30],[32,31],[31,30]]] 7 true"), "an outline is closed and passed in GeoJSON order");
  assert.deepEqual(cells.cellsInside([[31, 30], [32, 30]], 7), [], "two points have no inside");
  assert.deepEqual(closeRing([[1, 2], [3, 4], [1, 2]]), [[1, 2], [3, 4], [1, 2]], "a closed ring is left as it is");

  // ── 5. Defaults, and the library loaded only on demand ─────────────────────────────────────────────
  const workspace = stripComments(read("src/components/territory-management/territory-map-workspace.tsx"));
  assert.match(workspace, /const \[hexagonsOn, setHexagonsOn\] = useState\(false\);/, "Territory Management opens with the hexagons OFF");
  assert.match(workspace, /canSeeHexagons = false,/, "and draws no switch unless the page says so");
  assert.match(workspace, /fullscreen \? "fixed inset-0 z-50" : "relative isolate"/, "the search box on the map never paints over the page's top bar");
  const pinsFrame = workspace.indexOf("if (data.bricks.length > 0) map.fitBounds(bounds, 48);");
  const growthFrame = workspace.indexOf("const frame = hexagonFrame(hexagonView, hexagonColourBy);");
  assert.ok(pinsFrame > 0 && growthFrame > pinsFrame, "the wider frame is set after the pins' own, so the pins never close it again");
  assert.ok(stripComments(read("app/(admin)/sales/territory-management/page.tsx")).includes("canSeeHexagons"), "the admin page draws the switch");
  assert.ok(!stripComments(read("app/employee-portals/territory-management/page.tsx")).includes("canSeeHexagons"), "the portal twin never does (\"Admin only\")");
  const heatmap = stripComments(read("src/components/outstation/expense-heatmap-layer.tsx"));
  assert.match(heatmap, /useState<MapView>\("dots"\)/, "the Expense heatmap opens on Dots, exactly as before");
  assert.match(heatmap, /if \(view !== "hexagons" \|\| h3 \|\| h3Error\) return;/, "and loads the hexagon library only once Hexagons is pressed");

  const staticImports: string[] = [];
  for (const root of ["src", "app"]) {
    for (const file of sourceFiles(root)) {
      if (/from\s+["']h3-js["']|require\(\s*["']h3-js["']\s*\)/.test(stripComments(read(file)))) staticImports.push(file);
    }
  }
  assert.deepEqual(staticImports, [], "nothing imports h3-js statically, so it never rides along in a page's bundle");
  assert.match(stripComments(read("src/lib/maps/h3-cells.ts")), /import\("h3-js"\)/, "the one door reaches it through a dynamic import");
  const version = (JSON.parse(read("package.json")) as { dependencies: Record<string, string> }).dependencies["h3-js"];
  assert.equal(version, "4.5.0", "h3-js is pinned to an exact version");
}
