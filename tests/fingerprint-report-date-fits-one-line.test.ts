import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Fingerprint Attendance Report's Daily Report table: a date stays on one line.
 *
 * Seen 2026-12-15 on /attendance/fingerprint-report at 1440px. Date was 7% of a 1386px table, 97px,
 * and "12/14/2026" needs 106px with its cell padding, so every row read "12/14/20 / 26". The four
 * points it needed came from Evidence, the widest column. The table is fixed-layout, so a column is
 * exactly its percentage and the total has to stay at 100 or the table outgrows its box.
 */

const REPORT = "src/components/attendance/fingerprint-report.tsx";

/** "12/14/2026" at 14px plus the cell's 16px either side, measured in the browser. */
const DATE_PX = 106;

/** The table's width measured in the browser, by screen width and the header's display-size control (80% to 100%). */
const TABLES = [
  { screen: 1280, size: 80, px: 1186 },
  { screen: 1440, size: 80, px: 1386 },
  { screen: 1366, size: 100, px: 1027 },
  { screen: 1440, size: 100, px: 1101 },
];

export function runFingerprintReportDateFitsOneLineTests() {
  const source = stripComments(readFileSync(REPORT, "utf8")).replace(/\r\n/g, "\n");

  // The Daily Report is the stacking table; Policy Details above it has a <colgroup> of its own.
  const start = source.indexOf("<table className={`${portalStackingTableClassName}");
  const end = source.indexOf("</thead>", start);
  assert.ok(start >= 0 && end > start, `${REPORT}: could not find the Daily Report table. Re-point this test; do not drop it.`);
  const block = source.slice(start, end);
  assert.match(
    block.slice(0, block.indexOf(">")),
    /\bmd:table-fixed\b/,
    `${REPORT}: the Daily Report table lost "md:table-fixed", so its widest row decides its width and the page can scroll sideways.`,
  );

  const widths = [...block.matchAll(/<col className="w-\[(\d+(?:\.\d+)?)%\]" \/>/g)].map((match) => Number(match[1]));
  const headers = [...block.matchAll(/<th\b[^>]*>([^<]*)<\/th>/g)].map((match) => match[1].trim());
  assert.equal(
    widths.length,
    headers.length,
    `${REPORT}: ${headers.length} header cells against ${widths.length} <col> entries, so a column is sized by the wrong <col>.`,
  );
  const total = Math.round(widths.reduce((sum, width) => sum + width, 0) * 10) / 10;
  assert.equal(total, 100, `${REPORT}: the Daily Report's column widths add up to ${total}%, not 100%.`);

  const date = widths[headers.indexOf("Date")];
  assert.ok(date, `${REPORT}: the Daily Report has no "Date" column. If it was merged, redo this arithmetic for the new column.`);
  for (const { screen, size, px } of TABLES) {
    const room = Math.floor((date / 100) * px);
    assert.ok(
      room >= DATE_PX,
      `${REPORT}: at a ${screen}px screen and ${size}% size Date is ${date}% of ${px}px = ${room}px and "12/14/2026" needs ${DATE_PX}px, ` +
        `so every date breaks over two lines. Take the width from a wider column and keep the total at 100%.`,
    );
  }
}
