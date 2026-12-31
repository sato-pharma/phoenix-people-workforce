import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  PORTAL_TABLET_WIDTH_PX,
  TABLET_GAP_PX,
  TABLET_WIDTH_PX,
  cutHeadings,
  cutHeadingsOnTablet,
  exportedClassNames,
  readHeadingTables,
} from "./support/table-heading-widths.ts";

// ─────────────────────────────────────────────────────────────────────────────
// NO DESKTOP TABLE CUTS A HEADING INSIDE A WORD (owner, 25 Dec 2026: "check every other desktop table for
// broken words"). `table-fixed` with `break-words` never scrolls, but a column narrower than its longest word
// SPLITS it: 72 tables read "PHARMAC / IES" or "EXCEPTIO / NS" on a laptop. Fix a red line by giving the
// column the share it names, taken from a roomy neighbour; when the shares cannot reach 100, MERGE two
// columns (docs/tables-said-once-fit.md). Never shrink the type.
//
// A TABLET IS JUDGED TOO (the same day: "in desktop, in tablet, in mobile"): the same shares on 649px beside the
// admin menu, or 715px in the portal, with the closer spacing whole-words.css gives a table below a laptop.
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
  const crm = `<CrmTable columns={["60%", null, "8%"]}><thead><tr><th className={crmTh}>Rep</th><th className={crmTh}>Area</th><th className={crmTh}>Details</th></tr></thead></CrmTable>`;
  assert.deepEqual(
    cutHeadings(readHeadingTables(crm, { crmTh: "px-3 uppercase tracking-[0.12em]" }).tables[0]).map((cut) => cut.text),
    ["Details"],
    "a Phoenix CRM table's list of widths and its shared heading class are read too",
  );

  assert.deepEqual(cutHeadingsOnTablet(readHeadingTables(sample(16)).tables[0], TABLET_WIDTH_PX), [], "16% holds PHARMACIES on a tablet, its capitals closed up");
  assert.equal(cutHeadingsOnTablet(readHeadingTables(sample(14)).tables[0], TABLET_WIDTH_PX).length, 1, "14%, enough on a laptop, does not");
  const cards = `<div className="hidden xl:block">${sample(8)}`;
  assert.deepEqual(cutHeadingsOnTablet(readHeadingTables(cards).tables[0], TABLET_WIDTH_PX), [], "a table a tablet never draws is not judged there");
  const tabletRule = /@media screen and \(width < 80rem\) \{([\s\S]*?)\n\}/.exec(readFileSync("src/styles/whole-words.css", "utf8"))?.[1] ?? "";
  assert.match(tabletRule, /thead th \{\s*letter-spacing: 0;/, "below a laptop the capitals close up, as the reader counts them");
  for (const side of ["left", "right"]) assert.match(tabletRule, new RegExp(`padding-${side}: ${TABLET_GAP_PX / 16}rem;`), `and a cell sits ${TABLET_GAP_PX}px from its column's ${side} edge`);

  const cuts: string[] = [];
  let read = 0;
  const sources = new Map([...screens("src/components"), ...screens("app")].map((file) => [file, readFileSync(file, "utf8")]));
  const shared = exportedClassNames(sources.values());
  for (const [file, source] of sources) {
    for (const table of readHeadingTables(source, shared).tables) {
      read += 1;
      for (const cut of cutHeadings(table)) {
        cuts.push(`${file}:${table.line} "${cut.text}" needs ${cut.needsPx}px and gets ${cut.givesPx}px: give its column ${cut.needsPercent}%`);
      }
      const tabletPx = /employee-portal|phoenix-crm|early-birds/.test(file) ? PORTAL_TABLET_WIDTH_PX : TABLET_WIDTH_PX;
      for (const cut of cutHeadingsOnTablet(table, tabletPx)) {
        cuts.push(`${file}:${table.line} "${cut.text}" on a tablet needs ${cut.needsPx}px and gets ${cut.givesPx}px: give its column ${cut.needsPercent}%, or draw the table from xl`);
      }
    }
  }
  assert.ok(read >= 330, `the reader still understands the app's tables (it read ${read})`);
  assert.deepEqual(cuts, [], `these table headings are cut inside a word on a laptop or a tablet:\n${cuts.join("\n")}`);
}
