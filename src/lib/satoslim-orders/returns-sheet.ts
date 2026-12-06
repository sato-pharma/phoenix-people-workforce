/**
 * Reading the agency's daily Satoslim returns sheet (المرتجعات) — pure, so the tests load it.
 *
 * Easy Orders does not record returns, so the owner chose (6 Dec 2026) that the agency's own daily returns sheet
 * is uploaded on the Satoslim dashboard. The sheet's layout is the agency's, so the reader looks for its columns
 * by their header words instead of fixed positions:
 *
 *   order number  رقم الطلب · رقم الاوردر · الطلب · كود · order · short id · #   (required)
 *   date          تاريخ · التاريخ · date · day                                  (optional — else the date the
 *                                                                                uploader picks, default today)
 *   reason        سبب · السبب · ملاحظات · reason · note                         (optional)
 *
 * With no header the reader takes the first column whose cells are mostly whole numbers as the order numbers.
 * A row whose order number is not a whole number is reported back, never silently dropped.
 */

export type ReturnRow = { orderNumber: number; returnedOn: string; reason: string | null };
export type ReturnsParse = { rows: ReturnRow[]; skipped: Array<{ line: number; text: string }>; orderColumn: string | null };

const ORDER_HEADER = /(رقم\s*(ال)?(طلب|اوردر|أوردر|order))|^(ال)?طلب$|^كود|order|short\s*id|^#$|^no\.?$/i;
const DATE_HEADER = /تاريخ|date|^day$|^اليوم$/i;
const REASON_HEADER = /سبب|ملاحظ|reason|note|comment/i;

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const westernDigits = (text: string) => text.replace(ARABIC_DIGITS, (d) => String((d.charCodeAt(0) & 0xf) % 10));

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return westernDigits(String(value)).trim();
};

export function orderNumberOf(value: unknown): number | null {
  const text = cellText(value).replace(/^#/, "").replace(/[,\s]/g, "");
  if (!/^\d{1,9}(\.0+)?$/.test(text)) return null;
  const n = Math.trunc(Number(text));
  return n > 0 ? n : null;
}

/** 2026-12-05, 5/12/2026, 05-12-2026 (day first, as Egypt writes it) or a spreadsheet date → YYYY-MM-DD. */
export function returnDateOf(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const text = cellText(value);
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(text);
  if (match) return isoDate(Number(match[3]), Number(match[2]), Number(match[1]));
  return null;
}

function isoDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return date.toISOString().slice(0, 10);
}

/** The rows of a sheet (first row may be a header) → the returns in it. */
export function parseReturnsRows(table: unknown[][], defaultDate: string): ReturnsParse {
  const rows = table.filter((row) => Array.isArray(row) && row.some((cell) => cellText(cell) !== ""));
  if (rows.length === 0) return { rows: [], skipped: [], orderColumn: null };

  const header = rows[0].map(cellText);
  let orderCol = header.findIndex((h) => ORDER_HEADER.test(h));
  const dateCol = header.findIndex((h) => DATE_HEADER.test(h));
  const reasonCol = header.findIndex((h) => REASON_HEADER.test(h));
  let body = rows.slice(1);
  let orderColumn: string | null = orderCol >= 0 ? header[orderCol] : null;

  if (orderCol < 0) {
    // No recognised header: is the first row data? Pick the column that is mostly whole numbers.
    const width = Math.max(...rows.map((row) => row.length));
    let best = -1;
    let bestShare = 0;
    for (let col = 0; col < width; col += 1) {
      const cells = rows.map((row) => row[col]).filter((cell) => cellText(cell) !== "");
      if (cells.length === 0) continue;
      const share = cells.filter((cell) => orderNumberOf(cell) !== null).length / cells.length;
      if (share > bestShare) {
        bestShare = share;
        best = col;
      }
    }
    if (best < 0 || bestShare < 0.6) return { rows: [], skipped: [], orderColumn: null };
    orderCol = best;
    orderColumn = `column ${best + 1}`;
    if (orderNumberOf(rows[0][best]) !== null) body = rows; // the first row is data too
  }

  const out = new Map<number, ReturnRow>();
  const skipped: Array<{ line: number; text: string }> = [];
  body.forEach((row, index) => {
    const line = index + (body === rows ? 1 : 2);
    const orderNumber = orderNumberOf(row[orderCol]);
    if (orderNumber === null) {
      const text = cellText(row[orderCol]);
      if (text) skipped.push({ line, text });
      return;
    }
    const returnedOn = (dateCol >= 0 ? returnDateOf(row[dateCol]) : null) ?? defaultDate;
    const reason = reasonCol >= 0 ? cellText(row[reasonCol]).slice(0, 300) || null : null;
    out.set(orderNumber, { orderNumber, returnedOn, reason });
  });
  return { rows: [...out.values()], skipped, orderColumn };
}

/** A CSV text → rows of cells (quoted fields, commas or semicolons, a UTF-8 BOM). */
export function csvToRows(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const delimiter = (clean.split("\n")[0] ?? "").includes(";") && !(clean.split("\n")[0] ?? "").includes(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
