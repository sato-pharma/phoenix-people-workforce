import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Two admin screens whose filters, table head or header buttons could not be read (15 Dec 2026).
 *
 * Employee Records: the table head broke "ORGANIZATION" in the middle of the word, ten filters were
 * squeezed nine to a row so "All Departments" ran under its icon, and every select on the form drew
 * a chevron on top of SearchableSelect's own magnifier, and Export and Upload were near-white text on
 * a light header. HR Calendar: the search box was the only
 * filter with no visible heading, so it sat higher than its neighbours and its icon fell out of it.
 */

function read(relative: string): string {
  return readFileSync(new URL(`../${relative}`, import.meta.url), "utf8");
}

/** The source from `start` up to the next `end`, failing loudly when either has gone. */
function between(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  assert.ok(from >= 0, `not found: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.ok(to > from, `not found after ${start}: ${end}`);
  return source.slice(from, to);
}

export function runAdminFilterFieldsLineUpTests() {
  const employees = read("src/components/employees/employee-management.tsx");

  // ── The head cells use the body cells' padding, so a one-word heading fits its column ─────────
  const headCell = between(employees, "const frozenHeaderCellClassName = ", ";");
  assert.match(headCell, /\bpx-3\b/, "the head cells carry the body cells' own side padding");
  assert.doesNotMatch(headCell, /\bpx-[4-9]\b/, "and nothing wider, which broke ORGANIZATION mid-word");

  // At 1024px, the narrowest screen that gets the table, it is 808px wide and ORGANIZATION with its
  // padding needs 126px of that: 15.6%. Below 1024px the same people show as cards.
  const directoryTable = between(employees, "<PortalDesktopTable", "</PortalDesktopTable>");
  const widths = [...directoryTable.matchAll(/<col className="w-\[(\d+(?:\.\d+)?)%\]"/g)].map((match) => Number(match[1]));
  assert.equal(widths.reduce((sum, width) => sum + width, 0), 100, `the seven columns share the whole row: ${widths.join(" + ")}`);
  const headings = [...directoryTable.matchAll(/<th\b[^>]*>([^<]+)<\/th>/g)].map((match) => match[1]);
  assert.ok(widths[headings.indexOf("Organization")] >= 16, "the Organization column is wide enough for its own name");
  assert.match(directoryTable, /^<PortalDesktopTable\s+breakpoint="lg"/, "the table starts at 1024px");
  assert.ok(employees.includes('<div className="divide-y divide-slate-100 lg:hidden">'), "and the cards cover everything below it");

  // ── Ten filters, in full rows ───────────────────────────────────────────────────────────────
  const filterGrid = between(employees, '<div className="grid gap-3 sm:grid-cols-2', "</div>");
  const filters = (filterGrid.match(/<SelectField\b/g) ?? []).length;
  const acrossOnDesktop = Number(filterGrid.match(/xl:grid-cols-(\d+)/)?.[1]);
  assert.equal(filters, 10, "the directory has ten filters; a new one means choosing the row length again");
  assert.ok(acrossOnDesktop <= 5, `at most five filters to a row, or their words are cut: ${acrossOnDesktop}`);
  assert.equal(filters % acrossOnDesktop, 0, "and the rows come out full");

  // ── One icon in a select, and the words stop before it ──────────────────────────────────────
  const selectField = between(employees, "function SelectField({", "\nfunction TextField({");
  assert.ok(selectField.includes("<SearchableSelect"), "the field is still the shared select, which draws the icon");
  assert.doesNotMatch(selectField, /<svg\b/, "so the field draws none of its own on top of it");
  const selectLook = between(selectField, "<SearchableSelect", "onChange=");
  assert.match(selectLook, /\bpr-9\b/, "the value keeps the shared select's room for that icon");
  assert.doesNotMatch(selectLook, /\bpx-\d/, "and no px-*, which is how that room was lost");

  // ── The page header's buttons can be read on a light header ─────────────────────────────────
  const headerButtons = between(employees, "<AdminPageHero", "Add Employee");
  assert.ok(headerButtons.includes(">Export<") && headerButtons.includes(">Upload<"), "Export and Upload are still in the header");
  assert.doesNotMatch(
    headerButtons,
    /\btext-slate-[12]00\b|\bbg-white\/\d/,
    "no near-white text or see-through white left from the dark header it had until 3 Sep 2026",
  );

  // ── The calendar's search box lines up with the filters beside it ───────────────────────────
  const calendar = read("src/components/hr-calendar/hr-calendar.tsx");
  const searchInput = calendar.indexOf('placeholder="Name, HR ID, manager"');
  assert.ok(searchInput > 0, "the calendar's search box is still there");
  const searchField = calendar.slice(calendar.lastIndexOf("<label", searchInput), calendar.indexOf("</label>", searchInput));
  assert.doesNotMatch(searchField, /sr-only/, "its heading is on screen, like every filter beside it");
  const calendarHeadings = calendar.match(/<span className="mb-1\.5 block text-phx-xs[^"]*">[^<]+<\/span>/g) ?? [];
  assert.ok(calendarHeadings.some((heading) => heading.endsWith(">Search</span>")), "in the filters' own heading style");
  assert.match(searchField, /<Search className="[^"]*\btop-1\/2\b[^"]*-translate-y-1\/2\b/, "and the icon is centred in the box");
}
