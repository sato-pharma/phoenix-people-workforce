import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Fingerprint Attendance Report's Daily Report fits its box at every width, and a date stays on
 * one line.
 *
 * Seen 2026-12-15 on /attendance/fingerprint-report. At 1440px Date was 97px and "12/14/2026" needs
 * 106px, so every row read "12/14/20 / 26". At 1024px the ten columns had 874px and need 1,000px at
 * their narrowest, so the table scrolled sideways, "Complete" sat on the next column and the decision
 * badge was cut off. No widths fit ten columns there, so below 68rem each row is a six-column grid.
 * Every number below was measured in the browser.
 */

const REPORT = "src/components/attendance/fingerprint-report.tsx";
const REM = 16;

/** What each column needs, in px, for its longest word or badge to stay whole, padding included. */
const COLUMN_PX: Record<string, number> = {
  Employee: 116,
  Date: 106,
  Punches: 90,
  Time: 66,
  "Late / Early": 68,
  Status: 114,
  Deduction: 108,
  Evidence: 94,
  "Recommended Action": 134,
  "Before Decision": 104,
};

/** The longest single word the grid shape has to hold: the label "DEDUCTION", without padding. */
const LONGEST_LABEL_PX = 87;

export function runFingerprintReportDateFitsOneLineTests() {
  const source = stripComments(readFileSync(REPORT, "utf8")).replace(/\r\n/g, "\n");

  // Policy Details above it has a <table> and a <colgroup> of its own.
  const start = source.lastIndexOf("<table ");
  const headEnd = source.indexOf("</thead>", start);
  const end = source.indexOf("</table>", start);
  assert.ok(start >= 0 && headEnd > start && end > headEnd && source.slice(start, headEnd).includes(">Punches</th>"), `${REPORT}: could not find the Daily Report table. Re-point this test; do not drop it.`);

  // 1. The shape follows the table's own box. A screen breakpoint cannot see the sidebar or the display size.
  const wrapper = source.slice(source.lastIndexOf("<div", start), start);
  assert.match(wrapper, /@container\b/, `${REPORT}: the Daily Report's wrapper lost "@container", so its shape no longer follows its own width.`);
  const tagClass = (tag: string) => source.slice(start, end).match(new RegExp(`<${tag} className="([^"]+)"`))?.[1] ?? "";
  const shape: Record<string, string> = {
    table: tagClass("table"),
    thead: tagClass("thead"),
    tbody: tagClass("tbody"),
    row: source.match(/const dailyRowClassName = "([^"]+)"/)?.[1] ?? "",
  };
  const tableAt = Number(shape.table.match(/@\[(\d+)rem\]:table(?:\s|$)/)?.[1]);
  assert.ok(tableAt, `${REPORT}: the Daily Report no longer turns into a table at a container width.`);
  for (const [key, display] of [["table", "table-fixed"], ["thead", "table-header-group"], ["tbody", "table-row-group"], ["row", "table-row"]]) {
    assert.ok(
      shape[key].split(" ").includes(`@[${tableAt}rem]:${display}`),
      `${REPORT}: the Daily Report's ${key} must become "${display}" at ${tableAt}rem with the rest of the table.`,
    );
  }
  const cell = source.match(/<td className=\{cn\("([^"]+)", className\)\}>/)?.[1] ?? "";
  assert.ok(cell.split(" ").includes(`@[${tableAt}rem]:table-cell`), `${REPORT}: DailyCell must become a table cell at ${tableAt}rem.`);
  const daily = `${Object.values(shape).join(" ")} ${cell} ${source.slice(start, end)}`;
  const screenShape = daily.match(/(?:^|[\s"'`])(?:sm|md|lg|xl|2xl):[\w-]*(?:table|grid|block|hidden)[\w-]*/);
  assert.equal(screenShape, null, `${REPORT}: the Daily Report changes shape by SCREEN width again (${screenShape?.[0].trim()}). Use the container.`);

  // 2. Where the ten-column table starts, every column holds its longest word.
  const head = source.slice(start, headEnd);
  const widths = [...head.matchAll(/<col className="w-\[(\d+(?:\.\d+)?)%\]" \/>/g)].map((match) => Number(match[1]));
  const headers = [...head.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)].map((match) => match[1].trim());
  assert.deepEqual(headers, Object.keys(COLUMN_PX), `${REPORT}: the Daily Report's columns changed. Measure the new ones and update COLUMN_PX.`);
  assert.equal(
    widths.length,
    headers.length,
    `${REPORT}: ${headers.length} header cells against ${widths.length} <col> entries, so a column is sized by the wrong <col>.`,
  );
  const total = Math.round(widths.reduce((sum, width) => sum + width, 0) * 10) / 10;
  assert.equal(total, 100, `${REPORT}: the Daily Report's column widths add up to ${total}%, not 100%.`);
  headers.forEach((header, index) => {
    const room = Math.floor((widths[index] / 100) * tableAt * REM);
    assert.ok(
      room >= COLUMN_PX[header],
      `${REPORT}: the ten-column table starts at ${tableAt}rem, where "${header}" is ${widths[index]}% = ${room}px and needs ${COLUMN_PX[header]}px. ` +
        `Take the width from a wider column and keep the total at 100%, or start the table later.`,
    );
  });

  // 3. Below that, a row is a grid whose ten cells fill whole lines, and no label breaks inside a word.
  const grid = shape.row.match(/@\[(\d+)rem\]:grid @\[(\d+)rem\]:grid-cols-(\d+)/);
  assert.ok(grid && grid[1] === grid[2], `${REPORT}: the Daily Report's rows lost the grid between the phone stack and the table.`);
  const gridAt = Number(grid[1]);
  const columns = Number(grid[3]);
  const cellClasses = cell.split(" ");
  const gridPadding = `@[${gridAt}rem]:px-`;
  const paddingClass =
    cellClasses.find((name) => name.startsWith(gridPadding))?.slice(gridPadding.length) ??
    cellClasses.find((name) => name.startsWith("px-"))?.slice("px-".length);
  const padding = Number(paddingClass) * 4;
  const labelRoom = Math.floor((gridAt * REM) / columns) - 2 * padding;
  assert.ok(
    labelRoom >= LONGEST_LABEL_PX,
    `${REPORT}: at ${gridAt}rem a grid cell leaves ${labelRoom}px for its words and the label "DEDUCTION" needs ${LONGEST_LABEL_PX}px, so it breaks mid-word.`,
  );
  const cells = [...source.slice(headEnd, end).matchAll(/<DailyCell\b[^>]*?label="([^"]+)"/g)];
  assert.deepEqual(cells.map((match) => match[1]), headers, `${REPORT}: the Daily Report's cell labels no longer match its column headers.`);
  const extra = cells.reduce((sum, match) => sum + Number(match[0].match(/:(?:col|row)-span-(\d+)/)?.[1] ?? 1) - 1, 0);
  assert.equal((cells.length + extra) % columns, 0, `${REPORT}: the grid's cells leave a hole on the last line of each row.`);
}
