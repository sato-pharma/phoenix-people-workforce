import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { PORTAL_NAV_REGISTRY } from "@/components/employee-portal/employee-portal-nav-registry";
import { sourceOfSalesPageItems } from "@/config/system-navigation";
import { buildSalesView, cairoMinuteOfDay } from "@/lib/egypt-live/server";
import {
  ALL_LINES,
  cameraZoomOffset,
  clockOf,
  columnShare,
  countsAt,
  metresPerPixel,
  namesThatFit,
  peopleShare,
  peopleStep,
  playbackWindow,
  salesPeak,
  stopsByPerson,
  trailAt,
  visitFreshness,
  VISIT_GLOW_MINUTES,
  type EgyptLiveStop,
} from "@/lib/egypt-live/rules";
import { resolveEmployeePortalNavVisibility } from "@/lib/employee-portal/navigation";
import type { AchievementRow } from "@/lib/sales/monthly-targets";
import { accessRegistry } from "@/lib/security/access-registry";

import { stripComments } from "./support/comment-strip.ts";

/**
 * EGYPT LIVE (owner, 16 Dec 2026: "build Egypt Live in 3D with deck.gl").
 *
 * What it pins:
 *   1. An area's column is its own sales value and stands in the middle of its bricks; an area with no placed
 *      brick is listed, never drawn at a guess; sales without an area are said in words.
 *   2. The day plays honestly: nobody is drawn before the first visit, nobody moves after the last, and AM, PM
 *      and Pharmacies are three counts at every minute.
 *   3. What never travels: no phone position, accuracy, distance or location flag is even selected, and the
 *      visits pass Field Activity's own scope before anything else reads them.
 *   4. Managers only: the routes assert the permission and the role, and a Medical Rep has no door.
 *   5. deck.gl is downloaded only by somebody who opens the screen.
 */

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function sourceFiles(root: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(root)) {
    if (name === "node_modules") continue;
    const path = join(root, name);
    if (statSync(path).isDirectory()) found.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) found.push(path.replaceAll("\\", "/"));
  }
  return found;
}

function row(areaCode: string | null, actualValue: number, targetValue: number | null): AchievementRow {
  return {
    achievementUnits: null,
    achievementValue: targetValue ? actualValue / targetValue : null,
    actualUnits: 1,
    actualValue,
    areaCode,
    areaState: null,
    dmHrId: null,
    dmSeatId: null,
    hasActual: true,
    hasTarget: targetValue !== null,
    isOther: false,
    lineCode: "CNS",
    period: "2026-11",
    productCode: "CT001",
    regionCode: null,
    repHrId: null,
    repSeatId: null,
    targetUnits: null,
    targetValue,
  };
}

function stop(person: number, minute: number, at: [number, number], list: EgyptLiveStop["list"]): EgyptLiveStop {
  return { at, customer: "A customer", list, minute, person };
}

export function runEgyptLiveTests(): void {
  // ── 1. Sales ───────────────────────────────────────────────────────────────────────────────────────
  const view = buildSalesView({
    areaNames: new Map([["ZZ1", "First area"], ["ZZ2", "Second area"]]),
    line: "CNS",
    lineLabel: "CNS",
    linesNotPublished: [],
    period: "2026-11",
    pinsByArea: new Map([["ZZ1", [{ lat: 30, lng: 31 }, { lat: 30.2, lng: 31.2 }, { lat: 30.4, lng: 31.4 }]]]),
    rows: [row("ZZ1", 600, 1000), row("ZZ1", 300, 200), row("ZZ2", 50, null), row(null, 25, null)],
  });
  const first = view.areas.find((area) => area.id === "ZZ1");
  const second = view.areas.find((area) => area.id === "ZZ2");
  assert.ok(first && second, "every area of the month is listed, with or without a place");
  assert.equal(first.value, 900, "an area's column is the sum of its own sales value");
  assert.equal(first.target, 1200);
  assert.deepEqual(first.at, [31.2, 30.2], "it stands at the middle of its bricks, longitude first");
  assert.equal(second.at, null, "an area with no placed brick is never drawn at a guess");
  assert.equal(view.withoutArea, 25, "sales that belong to no area are said in words");
  assert.equal(view.total.value, 975, "and the total still counts them");
  assert.ok(!JSON.stringify(view).toLowerCase().includes("unit"), "units never travel: units of different products are never added");

  const sales = { lines: [], months: [{ period: "2026-10", views: [{ ...view, areas: [{ ...first, value: 4000 }] }] }, { period: "2026-11", views: [view] }], scopeLabel: "" };
  assert.equal(salesPeak(sales, "CNS"), 4000, "every month of a line is drawn to the line's one height scale");
  assert.equal(salesPeak(sales, ALL_LINES), 0);
  assert.equal(columnShare(-50, 4000), 0, "returns never draw a column below the ground");
  assert.equal(columnShare(2000, 4000), 0.5);

  // ── 2. The day ─────────────────────────────────────────────────────────────────────────────────────
  const stops = [stop(0, 600, [31, 30], "AM"), stop(0, 660, [32, 31], "PM"), stop(1, 630, [30, 29], "Pharmacy")];
  const own = stopsByPerson(stops).get(0) ?? [];
  assert.equal(trailAt(0, own, 599), null, "nobody is drawn before the first visit");
  const halfway = trailAt(0, own, 630);
  assert.deepEqual(halfway?.at, [31.5, 30.5], "half the time between two visits is half the way");
  assert.equal(halfway?.moving, true);
  const after = trailAt(0, own, 900);
  assert.deepEqual(after?.at, [32, 31], "after the last visit the person stays at it");
  assert.equal(after?.moving, false);
  assert.deepEqual(countsAt(stops, 630, null), { AM: 1, PM: 0, Pharmacy: 1 }, "three counts apart, by the minute");
  assert.deepEqual(countsAt(stops, 900, 0), { AM: 1, PM: 1, Pharmacy: 0 }, "one person's own three counts");
  assert.deepEqual(playbackWindow(stops), { from: 595, to: 665 });
  assert.deepEqual(playbackWindow([]), { from: 0, to: 0 }, "an empty day has nothing to play");
  assert.equal(visitFreshness(600, 600), 1);
  assert.equal(visitFreshness(600, 599), 0, "a visit never stands up before it is made");
  assert.equal(visitFreshness(600, 600 + VISIT_GLOW_MINUTES), 0);
  assert.equal(clockOf(605.7), "10:05");
  assert.equal(clockOf(1470), "00:30", "the field day runs past midnight");

  assert.equal(cairoMinuteOfDay("2026-12-15", "2026-12-15T08:05:00Z"), 605, "Cairo's clock, two hours ahead of UTC in winter");
  assert.equal(cairoMinuteOfDay("2026-12-15", "2026-12-15T22:30:00Z"), 1470, "half past midnight still belongs to the day before");
  assert.equal(cairoMinuteOfDay("2026-12-15", "2026-12-16T09:00:00Z"), null, "a time outside the field day is not played inside it");
  assert.equal(cairoMinuteOfDay("2026-12-15", null), null);

  // ── People and the camera ──────────────────────────────────────────────────────────────────────────
  assert.equal(peopleShare(250_000, 250_000), 1);
  assert.equal(peopleShare(10_000, 250_000), 0.2, "the height is the square root, so a small town still shows");
  assert.equal(peopleStep(999).label, "Under 1,000");
  assert.equal(peopleStep(1_000).label, "1,000 to 10,000");
  assert.equal(peopleStep(262_848).label, "Over 50,000");
  assert.ok(Math.abs(metresPerPixel(7) / metresPerPixel(8) - 2) < 1e-9, "one level closer is half the metres for a pixel");
  assert.equal(cameraZoomOffset(900, 640), 0, "the box the cameras were framed for");
  assert.equal(cameraZoomOffset(900, 320), -1, "half the height is seen from one level further up, so the Delta's columns are not cut off");
  assert.ok(cameraZoomOffset(343, 416) < -0.6, "a phone's box too");
  assert.equal(cameraZoomOffset(0, 0), 0);
  const places = [{ at: [31.2, 30] as [number, number], name: "Nasr City" }, { at: [31.25, 30.02] as [number, number], name: "Heliopolis" }, { at: [32.9, 24.1] as [number, number], name: "Aswan" }];
  assert.deepEqual(namesThatFit(places, 6).map((place) => place.name), ["Nasr City", "Aswan"], "from afar the bigger of two neighbours is named");
  assert.equal(namesThatFit(places, 13).length, 3, "close up every one is");

  // ── 3. What never travels ──────────────────────────────────────────────────────────────────────────
  const server = stripComments(read("src/lib/egypt-live/server.ts"));
  const visitSelect = server.match(/\.select\("(id, customer_id[^"]*)"\)/)?.[1];
  assert.equal(
    visitSelect,
    "id, customer_id, place_id, list_type, captured_at, rep_hr_id, manager_hr_id, pharmacy_name",
    "the visit's read names no phone position, accuracy, distance or flag: the place-versus-actual report is closed to some of this page's viewers",
  );
  assert.match(server, /rows\.filter\(\(row\) => canOpenSubject\(field, row\.rep_hr_id \?\? row\.manager_hr_id\)\)/, "Field Activity's own scope decides whose day is drawn");
  assert.ok(server.indexOf("canOpenSubject(field") < server.indexOf('selectByIds<{ id: string; lat'), "and it decides before any place or name is read");
  assert.match(
    server,
    /ownPin = visit\.list_type === "Pharmacy" \? customer : undefined;[\s\S]*?place\?\.lat \?\? ownPin\?\.pharmacy_pin_lat/,
    "a pharmacy visit names no place, so it stands at the pharmacy's own saved location: without this no pharmacy is ever drawn",
  );
  assert.match(server, /\.eq\("is_test", false\)/, "a test account's visit is never drawn");
  assert.match(server, /filterRowsForBound\(applyAchievementAreaMerges\(rangeRows\), bound\)/, "merge, then the viewer's bound");
  assert.match(server, /inReach\.filter\(\(row\) => isRowPublished\(row, publishedKeys\)\)/, "then the published closings only");

  // ── 4. Managers only ───────────────────────────────────────────────────────────────────────────────
  for (const name of ["sales", "visits", "people"]) {
    const route = stripComments(read(`app/api/egypt-live/${name}/route.ts`));
    assert.match(route, /await assertPermission\(access, "territory", "read"\);\s*await assertEgyptLiveAccess\(access\);/, `${name}: the permission, then the role`);
    assert.deepEqual(accessRegistry.find((entry) => entry.pattern === `/api/egypt-live/${name}`)?.permission, { action: "read", resource: "territory" });
  }
  for (const role of ["District Manager", "Regional Manager", "National Sales Manager"]) {
    assert.equal(resolveEmployeePortalNavVisibility(role).showEgyptLiveTab, true, `${role} has the sidebar row`);
  }
  for (const role of ["Medical Rep", "Manager", "Employee", "Product Manager"]) {
    assert.equal(resolveEmployeePortalNavVisibility(role).showEgyptLiveTab, false, `${role} has no door to other people's days`);
  }
  assert.ok(PORTAL_NAV_REGISTRY.some((entry) => entry.href === "/employee-portals/egypt-live"));
  assert.deepEqual(sourceOfSalesPageItems.find((item) => item.href === "/sales/egypt-live")?.roles, ["CEO", "SFE Manager", "Super Admin"]);
  const portalPage = stripComments(read("app/employee-portals/egypt-live/page.tsx"));
  assert.match(portalPage, /if \(!isPortalTerritoryManagementRole\(access\.role\)\) redirect\(/, "the portal page sends everybody else to their own landing");

  // ── 5. deck.gl is a download of this screen alone ──────────────────────────────────────────────────
  const door = "src/components/egypt-live/egypt-live-scene.ts";
  const importers: string[] = [];
  const staticDoors: string[] = [];
  for (const file of [...sourceFiles("src"), ...sourceFiles("app")]) {
    const code = stripComments(read(file));
    if (/["']@(?:deck|luma)\.gl\//.test(code)) importers.push(file);
    if (/^import (?!type\b)[^;]*egypt-live-scene["'];/m.test(code)) staticDoors.push(file);
  }
  assert.deepEqual(importers, [door], "one file reaches deck.gl");
  assert.deepEqual(staticDoors, [], "and nothing imports that file statically, so only this screen downloads it");
  assert.match(stripComments(read("src/components/egypt-live/egypt-live-map.tsx")), /import\("\.\/egypt-live-scene"\)/);
  const dependencies = (JSON.parse(read("package.json")) as { dependencies: Record<string, string> }).dependencies;
  for (const name of ["@deck.gl/core", "@deck.gl/layers", "@deck.gl/mapbox"]) {
    assert.match(dependencies[name] ?? "", /^\d+\.\d+\.\d+$/, `${name} is pinned to one exact version`);
  }
  assert.equal(new Set(["@deck.gl/core", "@deck.gl/layers", "@deck.gl/mapbox"].map((name) => dependencies[name])).size, 1, "its three parts move together");

  // ── The tilt belongs to this screen: every other map stays flat and upright ────────────────────────
  const engine = stripComments(read("src/lib/maps/open-map.ts"));
  assert.match(engine, /const threeD = options\.threeD === true;/, "a map tilts only when its screen asks");
  assert.match(engine, /dragRotate: threeD,/);
  assert.match(engine, /visualizePitch: true \}\), "bottom-left"\);/, "the portal's floating + never covers the zoom buttons");
  assert.match(engine, /style: threeD \? OPEN_MAP_QUIET_STYLE_URL : OPEN_MAP_STYLE_URL,/);
  const tilted = [...sourceFiles("src"), ...sourceFiles("app")].filter((file) => /\bthreeD: true\b/.test(stripComments(read(file))));
  assert.deepEqual(tilted, ["src/components/egypt-live/egypt-live-map.tsx"]);
}
