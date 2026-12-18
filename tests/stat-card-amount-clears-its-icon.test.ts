import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The summary tile (AdminStatCard): its icon square never sits on top of its figure.
 *
 * Seen 2026-12-15 on /admin/outstation/expense-command at 375px. Two tiles share the row, which
 * leaves 128px inside each, and the tile laid the figure and the icon side by side at every width.
 * "EGP 345,357" is one unbreakable word (Intl joins the currency with a no-break space), 112px wide,
 * beside 16px of gap and a 36px icon: 164px in 128. The icon covered the last digits of Total
 * Spend, Approved and Pending. At 1280px the six-across row left 149px, so a seven-digit total
 * would have been covered on a laptop too.
 *
 * The figure now takes its own full-width line under the icon until the tile itself is wide enough
 * for both. This test redoes that arithmetic from the source at every room measured in the browser.
 */

const DESIGN_SYSTEM = "src/components/admin/admin-design-system.tsx";
const EXPENSE_ROW = "src/components/outstation/expense-shared/expense-kpi-row.tsx";

/** "EGP 1,345,357" in the compact tile's 20px black type; "EGP 345,357" measured 112px. */
const SEVEN_DIGIT_AMOUNT_PX = 128;
const SIX_DIGIT_AMOUNT_PX = 112;

/** The room inside a tile of the Expense Center's row, measured in the browser by screen width. */
const ROOMS = [
  { screen: 375, px: 128 },
  { screen: 768, px: 192 },
  { screen: 1280, px: 149 },
  { screen: 1440, px: 182 },
];

function tokens(className: string): string[] {
  return className.split(/\s+/).filter(Boolean);
}

function literalsIn(expression: string): string[] {
  return [...expression.matchAll(/"([^"]*)"/g)].flatMap((match) => tokens(match[1]));
}

/** A spacing-scale class ("w-9", "gap-x-4") in px. */
function spacingPx(classes: string[], prefix: string): number {
  const token = classes.find((candidate) => new RegExp(`^${prefix}-\\d+(?:\\.\\d+)?$`).test(candidate));
  assert.ok(token, `${DESIGN_SYSTEM}: the summary tile has no "${prefix}-N" class to measure. Redo the arithmetic here.`);
  return Number(token.slice(prefix.length + 1)) * 4;
}

export function runStatCardAmountClearsItsIconTests() {
  const source = stripComments(readFileSync(DESIGN_SYSTEM, "utf8")).replace(/\r\n/g, "\n");
  const start = source.indexOf("export function AdminStatCard(");
  const end = source.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, `${DESIGN_SYSTEM}: AdminStatCard is gone. Re-point this test; do not drop it.`);
  const component = source.slice(start, end);
  const tile = component.slice(component.lastIndexOf("return ("));

  // 1. One grid inside the tile's own container: figure and icon are placed by line, not side by side in a flex row.
  const grid = tile.match(/<div className="@container">\s*<div className=\{cn\("([^"]*)"/);
  assert.ok(
    grid && tokens(grid[1]).includes("grid-cols-[minmax(0,1fr)_auto]"),
    `${DESIGN_SYSTEM}: the summary tile's figure and icon are no longer laid out in a grid inside "@container". Side ` +
      `by side at every width, the icon covers the end of "EGP 345,357" in a 375px two-across row.`,
  );

  const valueCell = tile.match(/className=\{cn\(([^)]*valueClass[^)]*)\)\}/);
  const iconCell = tile.match(/<div className=\{cn\(([^)]*)\)\}>\{icon\}<\/div>/);
  assert.ok(valueCell && iconCell, `${DESIGN_SYSTEM}: could not find the summary tile's figure and icon cells.`);
  const value = literalsIn(valueCell[1]);
  const icon = literalsIn(iconCell[1]);

  // 2. By default the figure has the whole width of the second line, and the icon stays on the first.
  for (const token of ["col-start-1", "col-end-3", "row-start-2"]) {
    assert.ok(value.includes(token), `${DESIGN_SYSTEM}: the figure lost "${token}", so a narrow tile no longer gives it a full line.`);
  }
  for (const token of ["col-start-2", "row-start-1"]) {
    assert.ok(icon.includes(token), `${DESIGN_SYSTEM}: the icon lost "${token}", so it can land on the figure's line.`);
  }

  // 3. It moves beside the icon only by the TILE's width, and only where a seven-digit amount fits.
  assert.doesNotMatch(
    tile,
    /["\s](?:sm|md|lg|xl|2xl):/,
    `${DESIGN_SYSTEM}: the summary tile switches on the screen's width. A six-across row at 1280px leaves less room ` +
      `than a phone's two-across row at 430px; only the tile's own width can decide.`,
  );
  const thresholds = [...new Set([...tile.matchAll(/@\[(\d+(?:\.\d+)?)rem\]:/g)].map((match) => Number(match[1]) * 16))];
  assert.equal(thresholds.length, 1, `${DESIGN_SYSTEM}: the tile's cells switch at different widths: ${thresholds.join(", ")}px.`);
  const [threshold] = thresholds;

  const compact = component.match(/const compactSize = \{([\s\S]*?)\};/);
  assert.ok(compact, `${DESIGN_SYSTEM}: compactSize is gone. Re-point this test at the compact tile's classes.`);
  const taken = spacingPx(tokens(grid[1]), "gap-x") + spacingPx(literalsIn(compact[1]), "w");
  const roomFor = (room: number) => (room >= threshold ? room - taken : room);
  assert.ok(
    roomFor(threshold) >= SEVEN_DIGIT_AMOUNT_PX,
    `${DESIGN_SYSTEM}: the figure goes beside the icon from ${threshold}px, which leaves it ${roomFor(threshold)}px. ` +
      `"EGP 1,345,357" needs ${SEVEN_DIGIT_AMOUNT_PX}px, so the icon covers its last digits again.`,
  );
  for (const { screen, px } of ROOMS) {
    assert.ok(
      roomFor(px) >= SIX_DIGIT_AMOUNT_PX,
      `${DESIGN_SYSTEM}: at a ${screen}px screen the figure has ${roomFor(px)}px and "EGP 345,357" needs ${SIX_DIGIT_AMOUNT_PX}px.`,
    );
  }

  // 4. Never bought by smaller type or by cutting the amount.
  assert.ok(literalsIn(compact[1]).includes("text-xl"), `${DESIGN_SYSTEM}: the compact figure is no longer 20px ("text-xl").`);
  assert.doesNotMatch(component, /\b(?:truncate|text-ellipsis|line-clamp-\d+)\b/, `${DESIGN_SYSTEM}: a summary figure is never cut.`);

  // 5. The Expense Center's row is still drawn with this tile.
  assert.match(
    stripComments(readFileSync(EXPENSE_ROW, "utf8")),
    /<AdminStatCard\b[^>]*\bsize="compact"/,
    `${EXPENSE_ROW}: the summary row no longer uses the compact AdminStatCard, so nothing above protects it.`,
  );
}
