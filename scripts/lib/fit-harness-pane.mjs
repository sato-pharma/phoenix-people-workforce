// scripts/lib/fit-harness-pane.mjs
// ---------------------------------------------------------------------------
// THE SAME INSTRUMENT, READ IN THE APP'S BROWSER PANE.
//
// The fit harnesses (`scripts/measure-*-fit.mjs`) measure through Playwright by default, which is a
// headless browser — and the owner's rule is that the app is driven only where he can watch it
// (`~/.claude/CLAUDE.md`, "THE APP IS DRIVEN ONLY WHERE HE CAN WATCH IT"). So each harness has a
// `--serve` mode that compiles and serves exactly the page it would measure, and this script tag
// puts that harness's OWN measurement expressions on the page as `window.__fit`, so a reading
// taken in the pane runs the very code the headless run evaluates — never a hand-retyped copy.
//
//   window.__fit.READ(1024)          → the READ expression for a 1024px viewport, evaluated
//   window.__fit.CONTROL_RADIUS()    → a control, evaluated
//
// A builder (a function returning the expression text) is shipped as its own source and called with
// the arguments given; a plain string is shipped as text. Both are evaluated with an INDIRECT eval,
// so they see the page's global scope exactly as `page.evaluate` does.
//
// The tag sits in <head>, outside <main>, so it adds nothing any reading sweeps.
//
// axe-core rides along (fit-harness-axe.mjs): every served page also carries `window.__axe()` and
// `window.__axeControl()`, so the accessibility reading is taken in the pane too.
// ---------------------------------------------------------------------------
import { axePaneScript } from "./fit-harness-axe.mjs";

/**
 * @param {Record<string, string | ((...args: unknown[]) => string)>} expressions
 * @returns {string} the inline <script> tag, then axe-core's own tags
 */
export function paneMeasureScript(expressions) {
  const entries = Object.entries(expressions).map(([name, value]) => {
    const key = JSON.stringify(name);
    if (typeof value === "function") {
      return `${key}: (...args) => (0, eval)((${value.toString()})(...args))`;
    }
    return `${key}: () => (0, eval)(${JSON.stringify(value)})`;
  });
  const body = `window.__fit = {\n${entries.join(",\n")}\n};`;
  if (/<\/script/i.test(body)) {
    throw new Error("A measurement expression contains </script, which would end the inline tag early.");
  }
  return `<script>${body}</script>${axePaneScript()}`;
}
