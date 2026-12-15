import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Four admin tab rows ran off a 375px phone, and each must keep every tab on the screen.
 *
 * Measured on the released pages on 15 Dec 2026, at 375px wide:
 *
 *   - Source Normalizer (/sales/normalizer): the third tab, "Unmapped customers", spanned 337–457px,
 *     and nothing on the page scrolled to reach it. It could not be tapped.
 *   - My Profile (/admin/profile): "Notifications" spanned 273–391px, under a sideways scroller.
 *   - The personal workspace strip (every /workspace/* page): fifteen tabs in one line, 17–1686px.
 *     Three of them were past the edge at 1440px too.
 *   - Resignations (/resignations): three tabs squeezed into one line, so their names printed over
 *     each other and the last count ended at 378px.
 *
 * The owner's fits-the-screen golden rule (AGENTS.md §4) allows one remedy, WRAPPING: never a
 * smaller type size, never an ellipsis, never `overflow-x-auto` over a `min-width`.
 *
 * WHAT THIS CANNOT DO: prove a row fits. Only a browser can, at 375px. It refuses the class names
 * that let these four run off, so a later edit cannot quietly bring one back.
 *
 * Sources are read inside each check, never at module load, so a break test sees the broken file.
 */

const NORMALIZER = "src/components/sales/normalizer-tabs.tsx";
const PROFILE = "app/(admin)/admin/profile/page.tsx";
const WORKSPACE = "src/components/workspace/personal-workspace-tabs.tsx";
const RESIGNATIONS = "src/components/resignations/resignations-ui.tsx";

/** Comments out, line endings one way: this laptop checks out CRLF and the CI runner LF. */
function code(file: string): string {
  return stripComments(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
}

function tokens(className: string): string[] {
  return className.split(/\s+/).filter(Boolean);
}

/** The class list of the one element a pattern finds, or a failure that names what moved. */
function classesOf(source: string, pattern: RegExp, what: string): string[] {
  const found = source.match(pattern);
  assert.ok(found?.[1], `${what} was not found — it moved, so point this test at its new shape`);
  return tokens(found[1]);
}

/** A responsive prefix (`sm:`) is a different screen, so only the bare class speaks for a phone. */
function neverCutsOrScrolls(classes: string[], what: string) {
  for (const banned of classes) {
    assert.doesNotMatch(banned, /^(?:truncate|text-ellipsis|line-clamp-.+)$/, `${what} may not cut a tab's name (${banned})`);
    assert.doesNotMatch(banned, /^(?:[a-z]+:)?overflow-(?:x-)?(?:auto|scroll|hidden|clip)$/, `${what} may not scroll or clip its tabs (${banned})`);
    assert.doesNotMatch(banned, /^(?:min-w-max|w-max|flex-nowrap)$/, `${what} may not hold its tabs on one line (${banned})`);
  }
}

function normalizerTabsStackOnAPhone() {
  const source = code(NORMALIZER);
  const row = classesOf(source, /<div className="([^"]*)">\s*<TabButton/, "the Source Normalizer's tab row");
  neverCutsOrScrolls(row, "the Source Normalizer's tab row");
  assert.ok(row.includes("grid"), "on a phone the three tabs take a line each: in one line the third ends at 457px of 375");
  assert.ok(!row.includes("inline-flex") && !row.includes("flex"), "a bare flex row puts the three back on one line on a phone");
  assert.ok(row.includes("sm:inline-flex"), "from 640px up it is the same single row as before: the desktop look was not to change");

  const tab = classesOf(source, /function TabButton[\s\S]*?cn\("([^"]*)"/, "the Source Normalizer's tab button");
  neverCutsOrScrolls(tab, "a Source Normalizer tab");
  assert.ok(tab.includes("text-sm"), "the tabs fit by stacking, never by smaller type");
  assert.ok(tab.includes("min-h-11") && tab.includes("sm:min-h-0"), "a tab is 44px tall for a thumb on a phone, and its old height on a desktop");

  const labels = [...source.matchAll(/<TabButton [^\n]*>([^<]+)<\/TabButton>/g)].map((match) => match[1]);
  assert.deepEqual(labels, ["Monthly Normalization", "Weekly Normalization", "Unmapped customers"], "all three tabs keep their whole names");
}

function tabStripsWrap() {
  for (const [file, what] of [
    [PROFILE, "the My Profile tab strip"],
    [WORKSPACE, "the personal workspace tab strip"],
    [RESIGNATIONS, "the Resignations tab row"],
  ] as const) {
    const source = code(file);
    const strip = classesOf(source, /<div className="([^"]*)" role="tablist">/, what);
    neverCutsOrScrolls(strip, what);
    assert.ok(strip.includes("flex-wrap"), `${what} wraps onto another row: on one line it runs off a 375px screen`);
    assert.doesNotMatch(source, /overflow-(?:x-)?(?:auto|scroll)[^"]*">\s*<div className="[^"]*" role="tablist"/, `${what} may not sit inside a sideways scroller`);
  }

  for (const [file, what] of [[PROFILE, "the My Profile tab strip"], [WORKSPACE, "the personal workspace tab strip"]] as const) {
    const strip = classesOf(code(file), /<div className="([^"]*)" role="tablist">/, what);
    assert.ok(strip.includes("max-w-full"), `${what} is as wide as its tabs but never wider than the page, or there is nothing to wrap against`);
  }

  // A hairline that OPENED a group would lead a wrapped row and push its first tab out of line.
  const workspace = code(WORKSPACE);
  const hairline = workspace.indexOf("bg-slate-200");
  assert.ok(hairline > -1, "the workspace strip still marks where one group of work ends and the next begins");
  assert.ok(hairline > workspace.indexOf("</Link>"), "the hairline closes a group, after the tab, so every wrapped row starts on a tab");
}

/**
 * The shape two of the four shared, refused everywhere: a flex row told never to be narrower than
 * its content. The one left is Direct Orders' three-word orders filter, measured inside the screen.
 */
const ONE_LINE_ROWS_THAT_FIT = ["src/components/direct-orders/workspace/direct-orders-workspace.tsx"];

function noNewRowIsHeldOnOneLine() {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== "node_modules" && !entry.startsWith(".") && !entry.startsWith("_wt-")) walk(full);
      } else if (entry.endsWith(".tsx")) files.push(full);
    }
  };
  walk("app");
  walk("src/components");
  assert.ok(files.length > 800, `only ${files.length} screens were read, so an empty answer here would mean nothing`);

  const held = files
    .filter((file) => {
      const raw = readFileSync(file, "utf8");
      return raw.includes("min-w-max") && /\bflex\b[^"'`\n]*\bmin-w-max\b/.test(stripComments(raw));
    })
    .map((file) => file.replace(/\\/g, "/"))
    .sort();
  assert.deepEqual(
    held,
    ONE_LINE_ROWS_THAT_FIT,
    "a `flex min-w-max` row can never be narrower than its tabs, so it runs off a phone. Use `flex max-w-full flex-wrap` and measure it at 375px",
  );
}

export function runTabRowsFitThePhoneTests() {
  normalizerTabsStackOnAPhone();
  tabStripsWrap();
  noNewRowIsHeldOnOneLine();
}
