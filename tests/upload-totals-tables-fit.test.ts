import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * The totals tables on Sales Upload (owner, 2026-12-24: "Fix the heading"). As shares of a narrow column
 * the Bonus column was 75px wide, so its heading printed as "BONU" over "S" and a seven-digit quantity
 * broke in two. Each table now measures its own box. Smallest widths that hold, measured in a browser at
 * 14px: 92px for 1,234,567 · 84px for the Bonus heading and 123,456 · 136px for EGP 123,456,789.
 */
export function runUploadTotalsTablesFitTests() {
  const read = (file: string) => readFileSync(`src/components/sales/${file}`, "utf8").replace(/\r\n/g, "\n");
  const screen = read("sales-upload-workspace.tsx");
  const between = (from: string, to: string) => {
    const start = screen.indexOf(from);
    const end = screen.indexOf(to, start);
    assert.ok(start >= 0 && end > start, `${from} is still on the screen`);
    return screen.slice(start, end);
  };
  const tables = [
    { body: between("export function BreakdownTable(", "// EPDA's two Sato books"), columns: "TOTALS_COLUMNS", least: [92, 84, 136] },
    { body: between("function BonusDeductionTable(", "export async function readJson"), columns: "BOOKS_COLUMNS", least: [92, 92, 136, 136] },
  ];

  const tableFrom: number[] = [];
  for (const { body, columns, least } of tables) {
    const list = screen.match(new RegExp(`const ${columns} = \\[null, ([^\\]]+)\\];`))?.[1];
    assert.ok(list, `🔴 ${columns}: the name takes what is left and every figure column has its own width`);
    const figures = list.split(", ").map((width) => Number(width.match(/^"([\d.]+)rem"$/)?.[1]) * 16);
    assert.equal(figures.length, least.length);
    figures.forEach((width, index) => assert.ok(width >= least[index], `🔴 ${columns} figure ${index + 1} is ${width}px, under the ${least[index]}px its heading and figures need`));

    assert.ok(body.includes(`<CrmTable columns={${columns}} desktopOnly={false}>`), "the box decides, never the window");
    assert.ok(body.includes('<div className="@container '), "and the table's own box is what is measured");
    const [from, until] = [/hidden @min-\[(\d+)px\]:block/, /@min-\[(\d+)px\]:hidden/].map((pattern) => Number(body.match(pattern)?.[1]));
    assert.equal(from, until, "the cards stop exactly where the table starts");
    assert.ok(from - figures.reduce((sum, width) => sum + width, 0) >= 100, "the name keeps at least 100px at the narrowest table");
    tableFrom.push(from);

    const headings = body.match(/<th [^>]*>/g) ?? [];
    assert.equal(headings.length, figures.length + 1);
    for (const heading of headings) assert.doesNotMatch(heading, /break-words|break-all/, "🔴 a heading is never cut inside a word");
  }

  const grid = between("export function TotalsGrid(", "export function BreakdownTable(");
  const pair = Number(grid.match(/@min-\[(\d+)px\]:grid-cols-2/)?.[1]);
  assert.ok(pair >= 2 * (tableFrom[0] + 2) + 16, "🔴 two stand side by side only when both fit as tables");
  assert.ok(tables[1].body.includes(`@min-[${pair}px]:col-span-2`), "the two-books table spans both columns only while there are two");
  for (const [file, source] of [["Sales Upload", screen], ["Bulk Import", read("bulk-import-workspace.tsx")]]) {
    assert.match(source, /<TotalsGrid[^>]*>[\s\S]*?<BreakdownTable[\s\S]*?<\/TotalsGrid>/, `${file} lays its totals out through that grid`);
  }

  // The template and Save buttons share one row. Unable to wrap, it squeezed them on a phone until the
  // template's name was cut at the right edge (owner, 2026-12-24: "Fix the button").
  const buttons = screen.match(/Map these here, then save<\/p>\s*<div className="([^"]+)">/)?.[1] ?? "";
  assert.match(buttons, /\bflex-wrap\b/, "🔴 the buttons above the unmapped list wrap instead of cutting each other");
}
