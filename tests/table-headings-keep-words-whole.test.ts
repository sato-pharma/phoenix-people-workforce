import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { cutHeadings, readHeadingTables } from "./support/table-heading-widths.ts";

// ─────────────────────────────────────────────────────────────────────────────
// NO DESKTOP TABLE CUTS A HEADING INSIDE A WORD (owner, 25 Dec 2026: "check every other desktop table for
// broken words"). `table-fixed` with `break-words` never scrolls, but a column narrower than its longest word
// SPLITS it: 72 tables read "PHARMAC / IES" or "EXCEPTIO / NS" on a laptop. Fix a red line by giving the
// column the share it names, taken from a roomy neighbour; when the shares cannot reach 100, MERGE two
// columns (docs/tables-said-once-fit.md). Never shrink the type.
//
// It reads headings only. A cell's own words need a browser and real rows.
// ─────────────────────────────────────────────────────────────────────────────

/** Papers and emails are laid out for a page, not for the 1280px screen. */
const PAPERS = /\.test\.|pdf|email|\/print|hiring-pack/i;

function screens(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) return screens(file);
    return entry.name.endsWith(".tsx") && !PAPERS.test(file) ? [file] : [];
  });
}

export function runTableHeadingsKeepWordsWholeTests() {
  // The reader itself: a column that cannot hold its word is named, one that can is not.
  const sample = (share: number) => `
    <table className="w-full table-fixed"><colgroup><col className="w-[${100 - share}%]" /><col className="w-[${share}%]" /></colgroup>
    <thead className="text-xs uppercase tracking-[0.12em]"><tr><th className="px-3">Rep</th><th className="px-3">Pharmacies</th></tr></thead>`;
  const [narrow] = readHeadingTables(sample(8)).tables;
  assert.deepEqual(cutHeadings(narrow).map((cut) => cut.text), ["Pharmacies"], "8% of a laptop's table cannot hold PHARMACIES");
  assert.deepEqual(cutHeadings(readHeadingTables(sample(14)).tables[0]), [], "14% holds it");
  const list = `<colgroup><col className="w-[92%]" /><col className="w-[8%]" /></colgroup><thead><tr>{["Rep", "Exceptions"].map((label) => <th className="px-3 uppercase tracking-[0.1em]" key={label}>{label}</th>)}</tr></thead>`;
  assert.deepEqual(cutHeadings(readHeadingTables(list).tables[0]).map((cut) => cut.text), ["Exceptions"], "headings written as a list are read too");
  const sorted = `<colgroup><col className="w-[89%]" /><col className="w-[11%]" /></colgroup><thead><tr><th>Rep</th><SortableTh className="uppercase tracking-[0.12em]" label="Territory" sortKey="area" /></tr></thead>`;
  assert.equal(cutHeadings(readHeadingTables(sorted).tables[0]).length, 1, "a sortable heading also carries its arrow");

  const cuts: string[] = [];
  let read = 0;
  for (const file of [...screens("src/components"), ...screens("app")]) {
    const source = readFileSync(file, "utf8");
    if (!source.includes("<colgroup")) continue;
    for (const table of readHeadingTables(source).tables) {
      read += 1;
      for (const cut of cutHeadings(table)) {
        cuts.push(`${file}:${table.line} "${cut.text}" needs ${cut.needsPx}px and gets ${cut.givesPx}px: give its column ${cut.needsPercent}%`);
      }
    }
  }
  assert.ok(read >= 330, `the reader still understands the app's tables (it read ${read})`);
  assert.deepEqual(cuts, [], `these table headings are cut inside a word on a laptop:\n${cuts.join("\n")}`);
}
