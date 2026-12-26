import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { iconPathBox } from "@/lib/maps/icon-path";
import { pageContentSecurityPolicy } from "@/lib/security/content-security-policy";

import { stripComments } from "./support/comment-strip.ts";

/**
 * THE ONE MAP ENGINE (owner, 14 Dec 2026: "MapLibre with OpenFreeMap. Free, unlimited map tiles that cut
 * the Google Maps bill").
 *
 * What it pins:
 *   1. An icon path is boxed the way Google anchors a symbol, so a square pin is drawn centred on its point.
 *   2. Every interactive map screen draws through `loadOpenMap()`; no screen and no browser helper loads
 *      Google's map script any more, so a map is never a paid Google load again.
 *   3. The tiles are OpenFreeMap's, the © OpenStreetMap credit stays on every map (the condition the tiles
 *      are free on), and both copies of the page policy let the browser fetch them.
 *   4. MapLibre's own rounded controls are squared (the square-edge golden rule).
 *   5. maplibre-gl is pinned to an exact 5.x: 6.x finds its worker beside its own file, which a bundled
 *      Next chunk does not have.
 *   6. THE ONE EXCEPTION (owner, 17 Dec 2026: "make the territory management use google maps", chosen as
 *      "Google on this screen only"): Territory Management and Talent Acquisition's hiring map draw on
 *      Google through loadTerritoryMapEngine(), which falls back to loadOpenMap(). No other screen may
 *      reach Google's loader, and the public territory link stays on the free map.
 */

const MAP_SCREENS = [
  "src/components/devices/tablet-fleet-map.tsx",
  "src/components/egypt-live/egypt-live-map.tsx",
  "src/components/field-workforce-compliance/field-workforce-route-map.tsx",
  "src/components/outstation/outstation-review-map.tsx",
  "src/components/outstation/expense-heatmap-layer.tsx",
  "src/components/phoenix-crm/my-map/my-map-canvas.tsx",
  "src/components/phoenix-crm/my-map/my-map-card-map.tsx",
  "src/components/phoenix-crm/visit-report/visit-report-map.tsx",
  "src/components/territory-management/shared-territory-view.tsx",
] as const;

/** The two screens that draw on Google (owner, 17 Dec 2026), both through the territory engine. */
const GOOGLE_TERRITORY_SCREENS = [
  "src/components/territory-management/territory-map-workspace.tsx",
  "src/components/hr/talent-acquisition/hiring-map.tsx",
] as const;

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

export function runOpenMapEngineTests(): void {
  // ── 1. The icon box ────────────────────────────────────────────────────────────────────────────────
  assert.deepEqual(
    iconPathBox("M -9 -9 L 9 -9 L 9 9 L -9 9 z"),
    { minX: -9, minY: -9, maxX: 9, maxY: 9 },
    "the square pin every CRM map draws spans -9..9 both ways, so it is centred on its point",
  );
  assert.deepEqual(
    iconPathBox("M 0,-1 0,1"),
    { minX: 0, minY: -1, maxX: 0, maxY: 1 },
    "the visit report's dash symbol (comma-separated, implicit line-to) is read pair by pair",
  );
  assert.deepEqual(iconPathBox("M 2.5 -0.5 L 4e1 3"), { minX: 2.5, minY: -0.5, maxX: 40, maxY: 3 }, "decimals and exponents are read whole");
  assert.deepEqual(iconPathBox("z"), { minX: -1, minY: -1, maxX: 1, maxY: 1 }, "a path with no point falls back to a unit box, never NaN");

  // ── 2. Every screen draws through the one engine; nothing loads Google's map script ────────────────
  for (const file of MAP_SCREENS) {
    const code = stripComments(read(file));
    assert.match(code, /import \{ loadOpenMap \} from "@\/lib\/maps\/open-map";/, `${file} imports the one map engine`);
    assert.match(code, /\bloadOpenMap\(\)/, `${file} draws its map through loadOpenMap()`);
    assert.doesNotMatch(code, /\bloadGoogleMaps\b|browserKey/, `${file} needs no Google loader and no browser key`);
  }
  const browserHelper = stripComments(read("src/lib/google-maps/browser.ts"));
  assert.doesNotMatch(browserHelper, /createElement\(\s*["']script["']|maps\.googleapis\.com|export (async )?function loadGoogleMaps/, "the browser helper injects no Google script");
  const loaders: string[] = [];
  for (const root of ["src/components", "app"]) {
    for (const file of sourceFiles(root)) {
      if (/maps\.googleapis\.com\/maps\/api\/js/.test(stripComments(read(file)))) loaders.push(file);
    }
  }
  assert.deepEqual(loaders, [], "no screen or page loads the Google Maps JavaScript API in the browser");

  // ── 2b. The one exception: Territory Management on Google, the free map behind it ─────────────────
  for (const file of GOOGLE_TERRITORY_SCREENS) {
    const code = stripComments(read(file));
    assert.match(code, /import \{ loadTerritoryMapEngine \} from "@\/lib\/maps\/territory-map-engine";/, `${file} draws through the territory engine`);
    assert.match(code, /loadTerritoryMapEngine\(browserKey, \{ preferGoogle \}\)/, `${file} hands the engine the server's key and its fallback switch`);
    assert.match(code, /onGoogleMapsAuthFailure\(/, `${file} puts the free map back when Google refuses the key after drawing`);
    assert.doesNotMatch(code, /\bloadGoogleMaps\b/, `${file} never calls Google's loader itself`);
  }
  const territoryEngine = stripComments(read("src/lib/maps/territory-map-engine.ts"));
  assert.match(territoryEngine, /await loadGoogleMaps\(key\)/, "the territory engine tries Google first");
  assert.match(territoryEngine, /return \{ api: await loadOpenMap\(\), engine: "open" \};/, "and falls back to the free map, never a blank box");
  const googleLoaderUsers: string[] = [];
  const territoryEngineUsers: string[] = [];
  for (const root of ["src", "app"]) {
    for (const file of sourceFiles(root)) {
      const code = stripComments(read(file));
      const path = file.replace(/\\/g, "/");
      if (/\bloadGoogleMaps\b/.test(code) && path !== "src/lib/google-maps/google-map-loader.ts") googleLoaderUsers.push(path);
      if (/from "@\/lib\/maps\/territory-map-engine"/.test(code)) territoryEngineUsers.push(path);
    }
  }
  assert.deepEqual(googleLoaderUsers, ["src/lib/maps/territory-map-engine.ts"], "only the territory engine loads Google's map script");
  assert.deepEqual(territoryEngineUsers.sort(), [...GOOGLE_TERRITORY_SCREENS].sort(), "only Territory Management and the hiring map draw on Google");
  for (const page of ["app/(admin)/sales/territory-management/page.tsx", "app/employee-portals/territory-management/page.tsx"]) {
    assert.match(stripComments(read(page)), /browserKey=\{getBrowserKey\(\) \|\| null\}/, `${page} hands the workspace the key from the server`);
  }
  assert.match(read("app/globals.css"), /\.gm-style div,\s*\.gm-style button \{\s*border-radius: 0 !important;\s*\}/, "Google's switch, zoom buttons and popup are square");

  // ── 3. OpenFreeMap's tiles, the credit kept, and both page policies allow the host ─────────────────
  const engine = stripComments(read("src/lib/maps/open-map.ts"));
  assert.ok(engine.includes('OPEN_MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty"'), "the streets are OpenFreeMap's Liberty style");
  assert.ok(
    engine.includes("attributionControl: options.creditPrintedBelow === true ? false : { compact: true }"),
    "every map keeps the © OpenStreetMap credit, on the map or printed under it",
  );
  // A map that takes the button off prints the credit in words on its own card (My map's landing card, 25 Dec 2026).
  const withoutButton = sourceFiles("src").map((file) => file.replaceAll("\\", "/")).filter((file) => /creditPrintedBelow: true/.test(read(file)));
  assert.deepEqual(withoutButton, ["src/components/phoenix-crm/my-map/my-map-card-map.tsx"], "only My map's landing card wears no credit button");
  const landingCard = read("src/components/phoenix-crm/my-map/my-map-snapshot-card.tsx");
  for (const owed of ["https://openfreemap.org", "https://www.openmaptiles.org/", "https://www.openstreetmap.org/copyright"]) {
    assert.ok(landingCard.includes(`href="${owed}"`), `the landing card prints the credit to ${owed}`);
  }
  assert.match(landingCard, /<\/ul>\s*<MapCredit \/>/, "and it is drawn under the legend, never only defined");
  assert.ok(engine.includes('import "maplibre-gl/dist/maplibre-gl.css";'), "MapLibre's own stylesheet ships with the engine");
  const connectSrc = (policy: string) => policy.split(";").map((part) => part.trim()).find((part) => part.startsWith("connect-src ")) ?? "";
  for (const isProduction of [true, false]) {
    const policy = pageContentSecurityPolicy("/", "bm9uY2U", { allowedOrigins: "", isProduction });
    assert.ok(connectSrc(policy).split(" ").includes("https://tiles.openfreemap.org"), `the page policy lets the browser fetch the tiles (production: ${isProduction})`);
  }
  const nextConfigConnect = read("next.config.ts").match(/"connect-src 'self' https:\/\/\*\.supabase\.co[^"]*"/)?.[0] ?? "";
  assert.ok(nextConfigConnect.includes("https://tiles.openfreemap.org"), "next.config.ts's copy of the policy allows the tiles too");

  // ── 4. Square edges ────────────────────────────────────────────────────────────────────────────────
  assert.match(read("app/globals.css"), /\[class\*="maplibregl-"\] \{\s*border-radius: 0 !important;\s*\}/, "MapLibre's zoom buttons, popup and credit are square");

  // ── 4b. A pin stays where MapLibre puts it ─────────────────────────────────────────────────────────
  // MapLibre places a marker by making its element `position: absolute` and moving it with `transform`.
  // An inline `position` on that element (it was `relative`) put every pin back in the page flow, so the
  // nth pin slid down by the height of the n-1 before it: 349 spend dots over Jordan, 15 Dec 2026.
  const markerClass = engine.slice(engine.indexOf("class OpenMarker"), engine.indexOf("this.native = new maplibre.Marker("));
  assert.ok(markerClass.length > 0, "the engine still builds its pins in OpenMarker");
  assert.doesNotMatch(markerClass, /\belement\.style\.position\s*=/, "a pin's own element never overrides MapLibre's absolute position");
  assert.doesNotMatch(markerClass, /\belement\.style\.cssText\s*=/, "nor wipes it with a cssText assignment");

  // ── 4c. The zoom buttons sit bottom-right ──────────────────────────────────────────────────────────
  // Territory Management floats its brick search across the top of the map; with the zoom buttons
  // top-right, at 375px the box hid "+" and half of "−" (15 Dec 2026). Google kept them bottom-right.
  assert.match(engine, /new maplibre\.NavigationControl\(\{ showCompass: false \}\), "bottom-right"\)/, "the zoom buttons sit bottom-right, clear of a screen's search box");
  assert.doesNotMatch(engine, /NavigationControl\([^)]*\), "top-(left|right)"\)/, "never along the top edge a search box covers");

  // ── 4d. On a phone the credit starts folded ────────────────────────────────────────────────────────
  // MapLibre opens the compact © OpenStreetMap credit in full until the first drag; at 375px it covered
  // about 40px at the foot of every map (15 Dec 2026). The engine folds it behind its "i" on a narrow map.
  const folder = engine.slice(engine.indexOf("const foldCreditOnPhones"), engine.indexOf('this.native.once("idle", foldCreditOnPhones)'));
  assert.ok(folder.length > 0, "the engine still folds the credit on a phone-width map");
  assert.match(folder, /offsetWidth > 640\) return/, "only a narrow map (MapLibre's own 640px line) folds it; a wide map keeps it open");
  assert.match(folder, /\.classList\.remove\("maplibregl-compact-show"\)/, "it folds the credit, never removes it");
  assert.match(engine, /this\.native\.once\("load", foldCreditOnPhones\)/, "it folds once the map has loaded");

  // ── 4e. The map box keeps its edge ─────────────────────────────────────────────────────────────────
  // React owns a map box's className. Territory Management's Full screen rewrites it, which wiped MapLibre's
  // `maplibregl-map` class (the overflow: hidden that clips the map), and on leaving Full screen the brick pins
  // spilled out over the legend above the map (production, 15 Dec 2026). The engine puts the class back.
  const keeper = engine.slice(engine.indexOf("this.keepEdge = "), engine.indexOf("byElement.set(element, this);"));
  assert.ok(keeper.length > 0, "the engine watches every map box for its edge class");
  assert.match(engine, /const MAP_EDGE_CLASS = "maplibregl-map";/, "the edge is MapLibre's own clipping class");
  assert.match(keeper, /new MutationObserver\(/, "a change to the box's class is seen the moment it happens");
  assert.match(keeper, /element\.classList\.add\(MAP_EDGE_CLASS\)/, "and the clipping class is put straight back");
  assert.match(keeper, /observe\(element, \{ attributeFilter: \["class"\], attributes: true \}\)/, "it watches only the class, nothing else on the box");
  // The tiles stay light in the portal's dark theme, so the box is a light island: without the class the theme
  // repainted the pins (PM blue to brown, AM orange to cream) while the legend kept its colours (25 Dec 2026).
  assert.match(engine, /const MAP_LIGHT_CLASS = "phx-light-island";/, "the light class is the one the dark theme skips");
  assert.match(engine, /\n\s*element\.classList\.add\(MAP_LIGHT_CLASS\);\s*this\.keepEdge = /, "every map wears it from the start");
  assert.match(keeper, /contains\(MAP_LIGHT_CLASS\)\) element\.classList\.add\(MAP_LIGHT_CLASS\)/, "and it is put back like the edge class");
  const release = engine.slice(engine.indexOf("release(): void {"), engine.indexOf("whenStyled(run: () => void): void {"));
  assert.match(release, /this\.keepEdge\?\.disconnect\(\);\s*this\.native\.remove\(\);/, "a released map stops watching before MapLibre takes its class off");
  // "load" comes once, and isStyleLoaded() is false again for a moment after every layer, so on a loaded map the first of
  // several lines was drawn and the rest waited for ever (26 Dec 2026: 1 of 20 brick borders on the screen).
  assert.match(engine, /this\.native\.once\("load", \(\) => \{\s*this\.loaded = true;/, "the map remembers that it has loaded");
  assert.match(engine, /if \(this\.loaded \|\| this\.native\.isStyleLoaded\(\)\) run\(\);/, "HEADLINE: a line drawn on a map already loaded is drawn at once, never left waiting for a load that has passed");

  // ── 5. The pinned version ──────────────────────────────────────────────────────────────────────────
  const version = (JSON.parse(read("package.json")) as { dependencies: Record<string, string> }).dependencies["maplibre-gl"];
  assert.match(version ?? "", /^5\.\d+\.\d+$/, "maplibre-gl is an exact 5.x (6.x cannot find its worker inside a bundled chunk)");
  // Dependabot proposed 6.22.0 as #1280 on 18 Dec 2026, red by construction against the pin above. Its
  // majors are ignored so a red map PR does not come back every Monday; minors and patches still flow.
  const dependabotYml = read(".github/dependabot.yml").replace(/^\s*#.*$/gm, "");
  assert.match(
    dependabotYml,
    /- dependency-name: maplibre-gl\s*\n\s+update-types: \["version-update:semver-major"\]/,
    "HEADLINE: Dependabot never proposes a maplibre-gl major (6.x cannot find its worker inside a bundled chunk)",
  );
}
