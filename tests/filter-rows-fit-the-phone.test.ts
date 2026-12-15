import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DROPDOWN_PANEL_WIDTH,
  measureDropdownPanel,
  type HorizontalEdges,
  type MeasuredBox,
} from "../src/lib/ui/dropdown-panel-placement.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * Three admin rows ran off, or ran together, on a 375px phone.
 *
 * Measured on the released pages on 15 Dec 2026, at 375px wide:
 *
 *   - Customer Mapping (/sales/customer-mapping): the Areas panel opened at 159–447px and the
 *     Distributors panel at 146–434px, so "Clear" (409–438px and 396–425px) could not be tapped and
 *     nothing scrolled to reach it. At 640px Distributors still ended at 683px. In the same row the
 *     word "Period" ended at 84px, under a month box that starts at 70px.
 *   - Monthly Closing (/sales/monthly-closing): the Areas panel opened at 159–415px, its "Clear" at
 *     377–406px.
 *   - The CEO's region and product tables: "By region", "By product", the period and "Full SoS" shared
 *     one line that could not wrap, so the words ran out of their buttons and into the period.
 *
 * The panels hang from the LEFT edge of their own button, so a button that is not first in its row
 * pushed its panel off the screen. They now use the placement the shared filters already use
 * (src/hooks/use-dropdown-panel-placement.ts), which keeps a panel on the screen at every width.
 *
 * WHAT THIS CANNOT DO: prove a row fits. Only a browser can, at 375px. It refuses the shapes that let
 * these three run off, so a later edit cannot quietly bring one back.
 *
 * Sources are read inside each check, never at module load, so a break test sees the broken file.
 */

const CUSTOMER_FILTERS = "src/components/sales/customer-directory-filters.tsx";
const CLOSING_FILTERS = "src/components/sales/monthly-closing-filters.tsx";
const CEO_TABLES = "src/components/admin/ceo-sos-tables.tsx";

/** Comments out, line endings one way: this laptop checks out CRLF and the CI runner LF. */
function code(file: string): string {
  return stripComments(readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
}

/** The class list of the one element a pattern finds, or a failure that names what moved. */
function classesOf(source: string, pattern: RegExp, what: string): string[] {
  const found = source.match(pattern);
  assert.ok(found?.[1], `${what} was not found — it moved, so point this test at its new shape`);
  return found[1].split(/\s+/).filter(Boolean);
}

/** A row fits by wrapping. A cut word, a sideways scroller and a one-line row are all refused. */
function neverCutsOrScrolls(classes: string[], what: string) {
  for (const banned of classes) {
    assert.doesNotMatch(banned, /^(?:truncate|text-ellipsis|line-clamp-.+)$/, `${what} may not cut a word (${banned})`);
    assert.doesNotMatch(banned, /^(?:[a-z]+:)?overflow-(?:x-)?(?:auto|scroll|hidden|clip)$/, `${what} may not scroll or clip sideways (${banned})`);
    assert.doesNotMatch(banned, /^(?:min-w-max|w-max|flex-nowrap)$/, `${what} may not be held on one line (${banned})`);
  }
}

function filterPanelsAreMeasuredOntoTheScreen() {
  for (const [file, what, widthClass, width] of [
    [CUSTOMER_FILTERS, "a Customer Mapping filter panel", "w-72", 288],
    [CLOSING_FILTERS, "a Monthly Closing filter panel", "w-64", 256],
  ] as const) {
    const source = code(file);
    assert.match(source, /= useDropdownPanelPlacement\(\{\s*keepLeft: true,\s*preferredWidth: PANEL_WIDTH,\s*\}\);/, `${what} is placed by the shared hook, or it runs off a phone; and it keeps its button's left edge wherever it already fits`);
    assert.match(source, new RegExp(`const PANEL_WIDTH = ${width};`), `${what} keeps its ${width}px width: the desktop look was not to change`);
    assert.match(source, /<details [^>]*onToggle=\{onPanelToggle\} ref=\{detailsRef\}>/, `${what} is measured again whenever it opens`);
    assert.match(source, /<summary\s[^>]*onClick=\{onSummaryClick\}/, `${what} is measured before it opens, so it never flashes off the screen`);

    const panel = classesOf(source, /<div\s+className="(absolute left-0 [^"]*)"\s+style=\{panelStyle\}/, `${what} wearing its measured place`);
    neverCutsOrScrolls(panel, what);
    assert.ok(panel.includes(widthClass), `${what} is drawn at ${widthClass}, the width the placement prefers`);
    assert.ok(panel.includes("max-w-full"), `${what} is no wider than its button until it is measured`);
    assert.ok(panel.includes("overflow-y-auto"), `${what} is a long list, so it scrolls up and down`);

    const row = classesOf(source, /return \(\s*<div className="([^"]*)">\s*<MultiSelect/, `the row that holds ${what}`);
    neverCutsOrScrolls(row, `the row that holds ${what}`);
    assert.ok(row.includes("flex-wrap"), `the row that holds ${what} wraps`);
  }
}

/** One box of a fake page, laid out where the browser measured it. No display zoom below 1024px. */
function box(tagName: string, parentElement: MeasuredBox | null, rect: HorizontalEdges): MeasuredBox {
  const width = rect.right - rect.left;
  return { clientLeft: 0, clientWidth: width, getBoundingClientRect: () => ({ ...rect, width }), offsetWidth: width, parentElement, tagName };
}

function theMeasuredPanelsNowStayInside() {
  for (const [what, screen, button, width] of [
    ["Customer Mapping · Areas at 375px", 375, { left: 159, right: 265.9 }, 288],
    ["Customer Mapping · Distributors at 375px", 375, { left: 145.9, right: 292.3 }, 288],
    ["Customer Mapping · Distributors at 640px", 640, { left: 394.8, right: 541.3 }, 288],
    ["Monthly Closing · Areas at 375px", 375, { left: 159, right: 265.9 }, 256],
  ] as const) {
    assert.ok(button.left + width > screen, `${what}: hung from its button's left edge this panel leaves the screen, which is the fault being pinned`);
    const main = box("MAIN", null, { left: 0, right: screen });
    const placed = measureDropdownPanel(box("DETAILS", main, button), screen, () => "visible", { keepLeft: true, preferredWidth: width });
    assert.ok(placed, `${what}: the panel was not placed`);
    const left = button.left + placed.offsetLeft;
    assert.equal(placed.width, width, `${what}: the screen has room for the whole panel`);
    assert.ok(left < button.left, `${what}: the panel moved left, and only left`);
    assert.ok(left >= 0 && left + placed.width <= screen, `${what}: the panel spans ${left}–${left + placed.width}px of ${screen}`);
  }

  // A panel that already fits stays exactly where it was. At 1024px the Distributors button sits in the
  // right half of the page, where the shared filters would hang its panel from the other edge.
  for (const [screen, right, button] of [
    [1440, 1430, { left: 595.5, right: 713 }],
    [1024, 1014, { left: 592.3, right: 709.8 }],
  ] as const) {
    const page = box("MAIN", null, { left: 286, right });
    const desktop = measureDropdownPanel(box("DETAILS", page, button), right, () => "visible", { keepLeft: true, preferredWidth: 288 });
    assert.deepEqual(desktop, { offsetLeft: 0, width: 288 }, `at ${screen}px the Distributors panel still hangs from its button's left edge`);
  }

  // The shared filters ask for nothing, and theirs must not move: 320px, hung from the nearer edge.
  const main = box("MAIN", null, { left: 290, right: 1430 });
  const shared = measureDropdownPanel(box("DETAILS", main, { left: 1000, right: 1120 }), 1430, () => "visible");
  assert.deepEqual(shared, { offsetLeft: 120 - DROPDOWN_PANEL_WIDTH, width: DROPDOWN_PANEL_WIDTH }, "a dropdown that asks for nothing keeps the shared width and the nearer edge");
}

function periodHasALineOfItsOwnOnAPhone() {
  const source = code(CUSTOMER_FILTERS);
  const row = classesOf(source, /<div className="([^"]*)">\s*<span className="[^"]*">Period<\/span>/, "the Period row");
  neverCutsOrScrolls(row, "the Period row");
  assert.ok(row.includes("grid") && row.includes("grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"), "on a phone the two month boxes share the line under the word, and shrink to fit it");
  assert.ok(row.includes("sm:flex") && !row.includes("flex"), "one flex line squeezed the word to 37px and put its last letters under the first box; from 640px up it is the same single row as before");

  const label = classesOf(source, /<span className="([^"]*)">Period<\/span>/, "the word Period");
  assert.ok(label.includes("col-span-3"), "the word takes the whole line");
  assert.ok(label.includes("text-phx-sm"), "it fits by wrapping, never by smaller type");
}

function theCeoRowWraps() {
  const source = code(CEO_TABLES);
  const row = classesOf(source, /<div className="([^"]*)">\s*<div className="[^"]*">\s*\{\(\["region", "product"\] as Tab\[\]\)/, "the CEO tables' top row");
  neverCutsOrScrolls(row, "the CEO tables' top row");
  assert.ok(row.includes("flex-wrap"), "the two buttons, the period and the link wrap: on one line at 375px the words ran out of their buttons");
  assert.ok(row.includes("justify-between"), "on a desktop they stay spread across one line as before");
  assert.match(source, /px-4 py-1\.5 text-phx-xs font-bold uppercase/, "the buttons fit by wrapping the row, never by smaller type");
}

export function runFilterRowsFitThePhoneTests() {
  filterPanelsAreMeasuredOntoTheScreen();
  theMeasuredPanelsNowStayInside();
  periodHasALineOfItsOwnOnAPhone();
  theCeoRowWraps();
}
