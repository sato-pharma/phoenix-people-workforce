// scripts/lib/fit-harness-axe.mjs
// ---------------------------------------------------------------------------
// ACCESSIBILITY, MEASURED BY THE SAME HARNESSES THAT MEASURE THE FIT (owner, 15 Dec 2026: "axe-core").
//
// The fit harnesses (`scripts/measure-*-fit.mjs`) already render the REAL component, in the app shell's
// own container chain, styled by the repository's own compiled Tailwind. That is exactly the page an
// accessibility check should read, so axe-core runs on it here instead of on a second, hand-built copy:
// text too faint to read against its background, a button or a field with no name a screen reader can
// say, an image with no alternative text, a table header that labels nothing.
//
// WHAT FAILS AND WHAT IS ONLY PRINTED. `serious` and `critical` findings are failures of the harness —
// they stop somebody using the page. `moderate` and `minor` are printed as notes, never failures.
// `AXE_FAILING_IMPACTS` is the one place that line is drawn (tests/dev-quality-tools.test.ts pins it).
//
// EVERY ZERO IS EARNED, the harnesses' own rule. Before the real reading, `CONTROL_AXE` puts an image
// with no alternative text and a button with no name into <main>, runs axe, takes them out again, and
// the reading only counts if axe named BOTH. An axe that never loaded, or that read an empty page,
// reports "no violations" exactly like a clean page does.
//
// IN THE BROWSER PANE. `paneMeasureScript` (fit-harness-pane.mjs) puts `axePaneScript()` on every page a
// harness serves with `--serve`, so `await window.__axe()` in the app's browser pane runs the very same
// check where the owner can watch it, and `await window.__axeControl()` runs the control.
//
// It reads `<main>` only, as the fit readings do: the harness's own scaffolding outside it is not the
// app's. `region` is off because a component rendered alone is not a whole page with landmarks.
// ---------------------------------------------------------------------------
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** The impacts that fail a harness. Everything else axe reports is printed as a note. */
export const AXE_FAILING_IMPACTS = Object.freeze(["critical", "serious"]);

/** The viewport widths an accessibility reading is taken at: the phone, and an ordinary laptop. */
export const AXE_WIDTHS = Object.freeze([375, 1280]);

let cachedSource = null;

/** axe-core's own browser build, read from node_modules — never a copy kept in this repository. */
export function axeSource() {
  if (cachedSource === null) cachedSource = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  return cachedSource;
}

/** The axe run, as page-side expression text: `<main>` only, violations only, slimmed to what is printed. */
export const AXE_RUN = `(async () => {
  const root = document.querySelector("main") ?? document.body;
  const result = await window.axe.run(root, { resultTypes: ["violations"], rules: { region: { enabled: false } } });
  return result.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact ?? "minor",
    help: violation.help,
    count: violation.nodes.length,
    targets: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")),
  }));
})()`;

/** The positive control: two violations axe must name, put in and taken out again. */
export const CONTROL_AXE = `(async () => {
  const main = document.querySelector("main") ?? document.body;
  const probe = document.createElement("div");
  probe.setAttribute("data-axe-control", "");
  probe.innerHTML = '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="4" height="4"><button type="button"></button>';
  main.appendChild(probe);
  try {
    const result = await window.axe.run(probe, { resultTypes: ["violations"], rules: { region: { enabled: false } } });
    const ids = result.violations.map((violation) => violation.id);
    return { imageAlt: ids.includes("image-alt"), buttonName: ids.includes("button-name") };
  } finally {
    probe.remove();
  }
})()`;

/**
 * Splits axe's violations into the ones that fail the harness and the ones only printed.
 * @param {Array<{id: string, impact: string, help: string, count: number, targets: string[]}>} violations
 */
export function splitAxeViolations(violations) {
  const failing = violations.filter((violation) => AXE_FAILING_IMPACTS.includes(violation.impact));
  const notes = violations.filter((violation) => !AXE_FAILING_IMPACTS.includes(violation.impact));
  return { failing, notes };
}

/** One printed line per violation: "serious  color-contrast ×4 — Elements must meet … (td > span, …)". */
export function axeViolationLine(violation) {
  const where = violation.targets.length > 0 ? ` (${violation.targets.join(", ")})` : "";
  return `${violation.impact.padEnd(8)} ${violation.id} ×${violation.count} — ${violation.help}${where}`;
}

/**
 * Loads axe into a Playwright page, proves the control fires, then reads `<main>`.
 * @param {import("playwright").Page} page
 * @param {{ label: string, fail: (line: string) => void, log?: (line: string) => void }} options
 * @returns {Promise<{ failing: number, notes: number }>}
 */
export async function auditAccessibility(page, { label, fail, log = console.log }) {
  const loaded = await page.evaluate(() => typeof window.axe === "object");
  if (!loaded) await page.addScriptTag({ content: axeSource() });

  const control = await page.evaluate(CONTROL_AXE);
  if (!control.imageAlt || !control.buttonName) {
    fail(
      `${label}: the accessibility control did not fire (${JSON.stringify(control)}). An image with no alternative ` +
        `text and a nameless button MUST be named; without that, "no violations" means nothing.`,
    );
    return { failing: 0, notes: 0 };
  }

  const { failing, notes } = splitAxeViolations(await page.evaluate(AXE_RUN));
  log(`          accessibility (axe-core, control fired): ${failing.length} failing · ${notes.length} note(s)`);
  for (const violation of failing) fail(`${label}: accessibility ${axeViolationLine(violation)}`);
  for (const violation of notes) log(`          note  ${axeViolationLine(violation)}`);
  return { failing: failing.length, notes: notes.length };
}

/**
 * The same check for a page served with `--serve`: axe itself, then `window.__axe()` and
 * `window.__axeControl()`, so the browser pane runs this file's own expressions, never a retyped copy.
 */
export function axePaneScript() {
  const source = axeSource();
  const helpers = `window.__axe = () => (0, eval)(${JSON.stringify(AXE_RUN)});\nwindow.__axeControl = () => (0, eval)(${JSON.stringify(CONTROL_AXE)});`;
  // An inline tag ends at the first "</script" — axe's build has none today; keep it that way.
  const escaped = source.replace(/<\/script/gi, "<\\/script");
  return `<script>${escaped}</script><script>${helpers}</script>`;
}
