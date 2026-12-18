import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Team tab opens without the screens a tap opens (owner, 19 Dec 2026: "Shrink the Team page"). The tab
 * used to import the whole plan board (a rep's week or month, opened from a review row), the manager-plan
 * sections, the double-visit inbox and the Administrator's reversals, so a manager on a weak signal
 * downloaded all of them before his team showed (about 45% of the tab's code on the dev build that day; on
 * the low tablets the team's data arrived about 1.3 s before the page was usable). These pins keep those
 * modules out of the tab's own download, reachable through ONE barrel, and that barrel fetched in the
 * background once the team is on screen, so a tap still opens at once.
 */

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

/** What the barrel hands the Team tab, by the file each comes from. None may be imported by the tab as a value. */
const BARREL: Record<string, readonly string[]> = {
  "administrator-reversals-panel": ["AdministratorReversalsPanel"],
  "manager-plan-team": ["ManagerOwnListSection", "ManagerPlansSection"],
  "plan-board": ["PlanBoard"],
  "visit-asks": ["VisitAskInbox"],
};

/** Every static `import … from` / `export … from` in a file, with whether it is type-only. */
function staticImports(source: string): Array<{ path: string; typeOnly: boolean; clause: string }> {
  return [...source.matchAll(/(?:^|\n)\s*(import|export)\s+([^;]*?)\s+from\s+"([^"]+)"/g)].map((match) => ({
    path: match[3],
    typeOnly: /^type\s/.test(match[2]),
    clause: match[2],
  }));
}

export function runPhoenixCrmTeamLightOpenTests() {
  const tab = read("src/components/phoenix-crm/team-tab.tsx");
  const barrel = read("src/components/phoenix-crm/team-flow-screens.ts");
  const loader = read("src/components/phoenix-crm/team-flow-load.ts");

  // 1. The tab pulls no tapped screen into its own download.
  const tabImports = staticImports(tab);
  assert.ok(tabImports.length > 15, "the import reader found the tab's imports; a reader that finds none proves nothing");
  for (const tapped of ["team-flow-screens", ...Object.keys(BARREL)]) {
    const path = `@/components/phoenix-crm/${tapped}`;
    assert.deepEqual(
      tabImports.filter((entry) => entry.path === path && !entry.typeOnly).map((entry) => entry.clause),
      [],
      `team-tab.tsx imports ${tapped} as a value, so every manager downloads it before his team shows; reach it through team-flow-load.ts`,
    );
  }

  // 2. The barrel holds every tapped screen, and the loader is the only door to it.
  const barrelImports = staticImports(barrel);
  for (const [file, names] of Object.entries(BARREL)) {
    const entry = barrelImports.find((item) => item.path === `@/components/phoenix-crm/${file}`);
    assert.ok(entry, `team-flow-screens.ts re-exports ${file}, which a tap on the Team tab opens`);
    for (const name of names) {
      assert.match(entry.clause, new RegExp(`\\b${name}\\b`), `team-flow-screens.ts re-exports ${name} from ${file}`);
    }
  }
  assert.ok(
    staticImports(loader).every((entry) => entry.path !== "@/components/phoenix-crm/team-flow-screens"),
    "team-flow-load.ts reaches the barrel only through import(), or the split is undone one file over",
  );
  assert.match(loader, /import\("@\/components\/phoenix-crm\/team-flow-screens"\)\.then\(/, "the loader downloads the barrel on demand");
  assert.match(loader, /inFlight = null;\s*throw error;/, "a failed download is forgotten, so the next tap asks again");

  // 3. Fetched in the background once the team is on screen; a tapped screen waits for it, or offers to try again.
  assert.match(tab, /const teamOnScreen = team\.data !== null;/, "the preload keys on the team being on screen");
  assert.match(
    tab,
    /useEffect\(\(\) => \{\s*if \(teamOnScreen\) preloadTeamFlowScreens\(\);\s*\}, \[teamOnScreen\]\);/,
    "the screens download in the background the moment the team shows, so a tap opens on them",
  );
  assert.match(tab, /function WithTeamScreens\(/, "one wrapper draws every tapped screen");
  assert.match(tab, /return <CrmLoading label="Opening" \/>;/, "a tap quicker than the signal says it is opening");
  assert.match(
    tab,
    /<CrmLoadError message="This screen did not arrive\. Check the connection, then try again\." onRetry=\{flow\.retry\} \/>/,
    "a lost download offers to try again, never a blank panel",
  );
  for (const name of Object.values(BARREL).flat()) {
    assert.match(tab, new RegExp(`<screens\\.${name}\\b`), `the Team tab draws ${name} from the loaded file`);
    assert.doesNotMatch(tab, new RegExp(`<${name}\\b`), `the Team tab draws ${name} only from the loaded file`);
  }
  assert.equal((tab.match(/<screens\.PlanBoard\b/g) ?? []).length, 2, "a rep's week and a rep's month both open on the loaded plan board");
}
