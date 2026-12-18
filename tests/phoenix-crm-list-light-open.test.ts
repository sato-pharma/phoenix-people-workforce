import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The List opens without the screens a tap opens (owner, 19 Dec 2026: "shrink the List"). The tab used to
 * import the customer's page, Validate with its camera, the place, grade, drop and request screens, the
 * Super Admin's own screens and the Requests cards, so a rep on a weak signal downloaded all of them before
 * his list showed one row (about a third of the List's code on the dev build that day; the board itself
 * also pulled `list-screens.tsx` in for one sentence). These pins keep those screens out of the tab's and
 * the board's own download, keep them reachable through ONE barrel, and keep that barrel fetched in the
 * background once the list is on screen, so a tap still opens at once.
 */

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

/** Every module a tap on the List opens. None may be imported by the List tab or the board as a value. */
const TAPPED_MODULES = [
  "list-flow-screens",
  "list-screens",
  "list-customer",
  "add-pharmacy",
  "pharmacy-details",
  "place-move-screen",
  "venue-timetable-screen",
  "signboard-retake-screen",
  "seat-in-venue-screen",
  "trusted-point-screen",
  "admin-photo-screen",
  "admin-photo-ask-card",
  "request-card",
] as const;

/** What the barrel hands the List, by the file each comes from. */
const BARREL: Record<string, readonly string[]> = {
  "add-pharmacy": ["AddPharmacyScreen"],
  "admin-photo-ask-card": ["AdminPhotoAskCard"],
  "admin-photo-screen": ["AdminPhotoScreen"],
  "list-customer": ["CustomerScreen"],
  "list-screens": [
    "AddPlaceScreen",
    "AddRequestScreen",
    "DropScreen",
    "EditDetailsScreen",
    "EditPlaceScreen",
    "GradeScreen",
    "RestoreRequestScreen",
    "SavedScreen",
    "ValidateScreen",
  ],
  "pharmacy-details": ["PharmacyDetailsScreen"],
  "place-move-screen": ["PlaceMoveScreen"],
  "request-card": ["RequestCard"],
  "seat-in-venue-screen": ["SeatInVenueScreen"],
  "signboard-retake-screen": ["SignboardRetakeScreen"],
  "trusted-point-screen": ["TrustedPointScreen"],
  "venue-timetable-screen": ["VenueTimetableScreen"],
};

/** Every static `import … from` / `export … from` in a file, with whether it is type-only. */
function staticImports(source: string): Array<{ path: string; typeOnly: boolean; clause: string }> {
  return [...source.matchAll(/(?:^|\n)\s*(import|export)\s+([^;]*?)\s+from\s+"([^"]+)"/g)].map((match) => ({
    path: match[3],
    typeOnly: /^type\s/.test(match[2]),
    clause: match[2],
  }));
}

export function runPhoenixCrmListLightOpenTests() {
  const tab = read("src/components/phoenix-crm/list-tab.tsx");
  const board = read("src/components/phoenix-crm/customer-list-board.tsx");
  const barrel = read("src/components/phoenix-crm/list-flow-screens.ts");
  const loader = read("src/components/phoenix-crm/list-flow-load.ts");
  const kit = read("src/components/phoenix-crm/list-screen-kit.ts");
  const screens = read("src/components/phoenix-crm/list-screens.tsx");
  const order = read("src/components/phoenix-crm/request-order.ts");
  const card = read("src/components/phoenix-crm/request-card.tsx");

  // 1. Neither the tab nor the board pulls a tapped screen into the list's own download.
  const tabImports = staticImports(tab);
  assert.ok(tabImports.length > 20, "the import reader found the tab's imports; a reader that finds none proves nothing");
  for (const [name, imports] of [
    ["list-tab.tsx", tabImports],
    ["customer-list-board.tsx", staticImports(board)],
  ] as const) {
    for (const tapped of TAPPED_MODULES) {
      const path = `@/components/phoenix-crm/${tapped}`;
      assert.deepEqual(
        imports.filter((entry) => entry.path === path && !entry.typeOnly).map((entry) => entry.clause),
        [],
        `${name} imports ${tapped} as a value, so every rep downloads it before his list shows; reach it through list-flow-load.ts`,
      );
    }
  }

  // 2. The list's light half is its own file, components-free, and the screens file still hands it out.
  const kitImports = staticImports(kit);
  assert.deepEqual(
    kitImports.filter((entry) => !entry.typeOnly).map((entry) => entry.path).sort(),
    ["@/components/phoenix-crm/api", "@/components/phoenix-crm/labels", "@/lib/phoenix-crm/timings"],
    "list-screen-kit.ts brings only the read helper, the place name and the receiving days with it",
  );
  for (const name of ["listUrl", "listBoardUrl", "placesDaysText"]) {
    assert.match(kit, new RegExp(`export function ${name}\\(`), `list-screen-kit.ts defines ${name}`);
  }
  for (const name of ["ListNotice", "ListScreen", "ListScreenBase", "SavedPlace"]) {
    assert.match(kit, new RegExp(`export type ${name} =`), `list-screen-kit.ts defines ${name}`);
  }
  const reExport = staticImports(screens).find((entry) => entry.clause.startsWith("{") && entry.path === "@/components/phoenix-crm/list-screen-kit" && /\btype ListScreen\b/.test(entry.clause));
  assert.ok(reExport, "list-screens.tsx still hands out the List's light half, so its other importers did not change");
  for (const name of ["listBoardUrl", "listUrl", "placesDaysText"]) {
    assert.match(reExport.clause, new RegExp(`\\b${name}\\b`), `list-screens.tsx re-exports ${name}`);
  }
  assert.doesNotMatch(screens, /export function (listUrl|listBoardUrl|placesDaysText)\(/, "the helpers have one home, the kit");

  // 3. The Requests are sorted without the cards, and the cards file still hands the sort out.
  assert.match(order, /export function sortRequests</, "request-order.ts defines sortRequests");
  assert.ok(staticImports(order).every((entry) => entry.typeOnly), "request-order.ts imports types only");
  assert.match(card, /export \{ sortRequests \} from "@\/components\/phoenix-crm\/request-order";/, "request-card.tsx still hands out sortRequests");

  // 4. The barrel holds every tapped screen, and the loader is the only door to it.
  const barrelImports = staticImports(barrel);
  for (const [file, names] of Object.entries(BARREL)) {
    const entry = barrelImports.find((item) => item.path === `@/components/phoenix-crm/${file}`);
    assert.ok(entry, `list-flow-screens.ts re-exports ${file}, which a tap on the List opens`);
    for (const name of names) {
      assert.match(entry.clause, new RegExp(`\\b${name}\\b`), `list-flow-screens.ts re-exports ${name} from ${file}`);
    }
  }
  assert.ok(
    staticImports(loader).every((entry) => entry.path !== "@/components/phoenix-crm/list-flow-screens"),
    "list-flow-load.ts reaches the barrel only through import(), or the split is undone one file over",
  );
  assert.match(loader, /import\("@\/components\/phoenix-crm\/list-flow-screens"\)\.then\(/, "the loader downloads the barrel on demand");
  assert.match(loader, /inFlight = null;\s*throw error;/, "a failed download is forgotten, so the next tap asks again");

  // 5. Fetched in the background once the list is on screen; a tapped screen waits for it, or offers to try again.
  assert.match(tab, /const listShown = view !== null;/, "the preload keys on the list being on screen");
  assert.match(
    tab,
    /useEffect\(\(\) => \{\s*if \(listShown\) preloadListFlowScreens\(\);\s*\}, \[listShown\]\);/,
    "the screens download in the background the moment the list shows, so a tap opens on them",
  );
  assert.match(tab, /\} else if \(current\.name === "home"\) \{\s*body = listHome\(view\);/, "the home is drawn before any screen file is needed");
  assert.match(tab, /<CrmLoading label="Opening" \/>/, "a tap quicker than the signal says it is opening");
  assert.match(
    tab,
    /<CrmLoadError message="This screen did not arrive\. Check the connection, then try again\." onRetry=\{flow\.retry\} \/>/,
    "a lost download offers to try again, never a blank panel",
  );
  for (const name of Object.values(BARREL).flat().filter((entry) => entry !== "RequestCard" && entry !== "AdminPhotoAskCard")) {
    assert.match(tab, new RegExp(`<screens\\.${name}\\b`), `the List draws ${name} from the loaded file`);
  }
  assert.match(tab, /<screens\.RequestCard\b/, "the Requests cards come from the loaded file");
  assert.match(tab, /<screens\.AdminPhotoAskCard seatId=\{seatId\} test=\{test\} \/>/, "the photo ask card comes from the loaded file");
}
