// Regenerates src/styles/portal-dark.css — the employee portal's dark theme — and src/styles/portal-light.css
// — the light portal's gold and sand (scripts/lib/portal-light-palette.mjs) — from the classes the code actually uses. Why it is generated, and every rule in it: scripts/lib/portal-dark-palette.mjs.
//
// Run it after changing that library or after adding a hard-coded light colour (bg-[#…], a light
// gradient) to a portal screen. tests/portal-dark-theme.test.ts fails while the file is stale.
//
//   node scripts/generate-portal-dark-palette.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { refuseArguments } from "./lib/refuse-arguments.mjs";
import { OUTPUT_FILE, buildPortalDarkCss } from "./lib/portal-dark-palette.mjs";
import { LIGHT_OUTPUT_FILE, buildPortalLightCss } from "./lib/portal-light-palette.mjs";

// This script takes no arguments, so it says so instead of ignoring one (scripts/lib/refuse-arguments.mjs).
refuseArguments({
  name: "generate-portal-dark-palette",
  usage: `generate-portal-dark-palette: rewrite ${OUTPUT_FILE} and ${LIGHT_OUTPUT_FILE} from the classes in src/ and app/.

  node scripts/generate-portal-dark-palette.mjs      rewrite it, then commit the diff
  node scripts/generate-portal-dark-palette.mjs -h   this text

It takes no arguments. To ask whether the file is current, run the test instead:
  tests/portal-dark-theme.test.ts (registered in tests/run-tests.ts).`,
  hints: ["to check freshness, the test tests/portal-dark-theme.test.ts compares it — there is no --check"],
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = buildPortalDarkCss(root);
fs.writeFileSync(path.join(root, OUTPUT_FILE), css);
console.log(`generate-portal-dark-palette: wrote ${OUTPUT_FILE} (${css.split("\n").length} lines)`);
console.log(css.split("\n").slice(0, 4).join("\n"));

const light = buildPortalLightCss(root);
fs.writeFileSync(path.join(root, LIGHT_OUTPUT_FILE), light);
console.log(`generate-portal-dark-palette: wrote ${LIGHT_OUTPUT_FILE} (${light.split("\n").length} lines)`);
