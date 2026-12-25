import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Visits day list opens without Add visit's code (owner, 18 Dec 2026: "shrink the Visits page for weak
 * signal"). The tab used to import every screen of the recording flow, so a rep on a weak signal downloaded
 * the log form, the camera, the customer picker and Add a pharmacy before he saw one row of his day (41% of
 * the Visits screen's code, measured on the dev build that day). These pins keep the flow out of the tab's
 * own download, keep it reachable through ONE barrel, and keep it fetched in the background once the day
 * is on screen, so pressing Add visit still opens on it.
 */

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

/** Every module the flow is made of. None may be imported by the Visits tab as a value. */
const FLOW_MODULES = [
  "visit-flow-screens",
  "add-pharmacy",
  "out-of-list-entry",
  "pharmacy-details",
  "signboard-retake-screen",
  "step-form",
  "visit-customer-picker",
  "visit-kind-gate",
  "visit-log-form",
  "visit-recording-gate",
  "visit-start",
  "voice-playback",
  "rejected-visit-map",
] as const;

/** What the barrel hands Add visit, by the file each comes from. */
const BARREL: Record<string, readonly string[]> = {
  "add-pharmacy": ["AddPharmacyScreen"],
  "out-of-list-entry": ["OutOfListEntry"],
  "pharmacy-details": ["PharmacyDetailsScreen"],
  "signboard-retake-screen": ["SignboardRetakeForm"],
  "step-form": ["CrmStepFooter", "CrmStepForm", "CrmStepFrame"],
  "visit-customer-picker": ["customersFor", "OutOfPlanReason", "VisitCustomerPicker"],
  "visit-kind-gate": ["VisitKindGate"],
  "visit-log-form": ["VisitLogForm"],
  "visit-recording-gate": ["VisitRecordingGate"],
  "visit-start": ["saveDayActivity", "UnplannedChoice", "VisitStart"],
};

/** Every static `import … from` / `export … from` in a file, with whether it is type-only. */
function staticImports(source: string): Array<{ path: string; typeOnly: boolean; clause: string }> {
  return [...source.matchAll(/(?:^|\n)\s*(import|export)\s+([^;]*?)\s+from\s+"([^"]+)"/g)].map((match) => ({
    path: match[3],
    typeOnly: /^type\s/.test(match[2]),
    clause: match[2],
  }));
}

export function runPhoenixCrmVisitsLightOpenTests() {
  const tab = read("src/components/phoenix-crm/visits-tab.tsx");
  const barrel = read("src/components/phoenix-crm/visit-flow-screens.ts");
  const loader = read("src/components/phoenix-crm/visit-flow-load.ts");
  const logForm = read("src/components/phoenix-crm/visit-log-form.tsx");
  const labels = read("src/components/phoenix-crm/visit-type-label.ts");

  // 1. The tab never pulls the flow into its own download.
  const tabImports = staticImports(tab);
  assert.ok(tabImports.length > 20, "the import reader found the tab's imports; a reader that finds none proves nothing");
  for (const flowModule of FLOW_MODULES) {
    const path = `@/components/phoenix-crm/${flowModule}`;
    const valueImports = tabImports.filter((entry) => entry.path === path && !entry.typeOnly);
    assert.deepEqual(
      valueImports.map((entry) => entry.clause),
      [],
      `visits-tab.tsx imports ${flowModule} as a value, so every rep downloads it before his day shows; reach it through visit-flow-load.ts (or next/dynamic for a row's player or map)`,
    );
  }
  for (const [file, player] of [
    ["voice-playback", "CrmVoiceNotePlayer"],
    ["voice-playback", "CrmVisitRecordingPlayer"],
    ["rejected-visit-map", "RejectedVisitMap"],
  ] as const) {
    assert.match(
      tab,
      new RegExp(`const ${player} = dynamic\\(\\(\\) => import\\("@/components/phoenix-crm/${file}"\\)`),
      `${player} draws on a few rows only, so it is its own small download through next/dynamic`,
    );
  }

  // 2. The barrel holds the whole flow, and the loader is the only door to it.
  const barrelImports = staticImports(barrel);
  for (const [file, names] of Object.entries(BARREL)) {
    const entry = barrelImports.find((item) => item.path === `@/components/phoenix-crm/${file}`);
    assert.ok(entry, `visit-flow-screens.ts re-exports ${file}, which Add visit draws`);
    for (const name of names) {
      assert.match(entry.clause, new RegExp(`\\b${name}\\b`), `visit-flow-screens.ts re-exports ${name} from ${file}`);
    }
  }
  assert.ok(
    staticImports(loader).every((entry) => entry.path !== "@/components/phoenix-crm/visit-flow-screens"),
    "visit-flow-load.ts reaches the barrel only through import(), or the split is undone one file over",
  );
  assert.match(loader, /import\("@\/components\/phoenix-crm\/visit-flow-screens"\)\.then\(/, "the loader downloads the barrel on demand");
  assert.match(loader, /inFlight = null;\s*throw error;/, "a failed download is forgotten, so the next press of Add visit asks again");

  // 3. Fetched in the background once the day is on screen; Add visit waits for it, or offers to try again.
  assert.match(tab, /const dayShown = view != null;/, "the preload keys on the day being on screen");
  assert.match(
    tab,
    /useEffect\(\(\) => \{\s*if \(dayShown\) preloadVisitFlowScreens\(\);\s*\}, \[dayShown\]\);/,
    "the flow downloads in the background the moment the day shows, so pressing Add visit opens on it",
  );
  assert.match(tab, /const flow = useVisitFlowScreens\(\);/, "Add visit draws the screens the loader brings");
  assert.match(tab, /<CrmLoading label="Opening Add visit" \/>/, "Add visit says it is opening while the screens arrive");
  assert.match(
    tab,
    /<CrmLoadError message="Add visit could not open on this signal\. Try again\." onRetry=\{flow\.retry\} \/>/,
    "a lost download offers to try again, never a blank panel",
  );

  // 4. The labels the day list shows live in a file of their own, and the log form still hands them out.
  for (const name of ["LogVisitType", "logVisitTypeLabel", "decidersText"]) {
    assert.match(labels, new RegExp(`export (type|function) ${name}\\b`), `visit-type-label.ts defines ${name}`);
  }
  assert.ok(
    staticImports(labels).every((entry) => entry.typeOnly),
    "visit-type-label.ts imports types only, so the day list's labels bring no code with them",
  );
  assert.match(
    logForm,
    /export \{ decidersText, logVisitTypeLabel, type LogVisitType \} from "@\/components\/phoenix-crm\/visit-type-label";/,
    "visit-log-form.tsx still hands out the labels it used to define",
  );
}
