import ExcelJS from "exceljs";

import {
  HOUSE_XLSX_COLORS,
  houseBodyStyle,
  houseGeneratedAt,
  houseHeaderStyle,
  writeHouseMasthead,
} from "@/lib/export/house-xlsx-identity";
import { HOUSE_XLSX_FONT } from "@/lib/export/house-xlsx-palette";

import { statusLabel } from "./normalize";

/**
 * THE SATOSLIM ORDERS EXPORT (owner, 7 Dec 2026): "export premium polished filterable xlsx sheet of the orders to
 * the chosen duration … with full details address and number and everything related to the order".
 *
 * One sheet with every order placed in the period — buyer, phone, address, items, money, payment, where it came
 * from and its return, and (owner, 8 Dec 2026: "I need all orders with each one's status: confirmed, cancelled,
 * didn't reply") what the buyer told the WhatsApp bot beside Easy Orders' own status — in the house identity (SATO-DIS-2026-01): masthead, Brand Blue header, hairline grid,
 * 6% zebra. Every column has Excel's filter, the header and the order number stay in view while scrolling, and
 * the totals line ABOVE the header uses SUBTOTAL, so it always adds up only the rows a filter leaves showing.
 * A second sheet sums the period by WhatsApp status, Easy Orders status, governorate and source.
 *
 * Columns are found by their header, never by a number, so a new column can never shift another one's styling.
 *
 * Dates are real Excel dates in Cairo time, so a filter by date and a sort work. Pure: exceljs and the house
 * identity only, so the tests build it.
 */

export type SatoslimOrderExportItem = { name: string; quantity: number; unitPrice: number };

export type SatoslimOrderExportRow = {
  orderNumber: number;
  orderedAt: string;
  /** Easy Orders' own status, as its label ("Pending", "Confirmed"…). */
  status: string;
  /** What the buyer told the WhatsApp bot (whatsAppStateLabel): "Confirmed", "No reply", "No WhatsApp sent"… */
  whatsAppStatus: string;
  /** The offer the buyer picked on WhatsApp ("3 boxes · 660 EGP"); empty when none. */
  offerPicked: string;
  /** What reached Easy Orders (easyOrdersSentLabel): "Sent", "Waiting for the Easy Orders key"…; empty when nothing is owed. */
  sentToEasyOrders: string;
  buyerName: string | null;
  phone: string | null;
  governorate: string | null;
  district: string | null;
  address: string | null;
  /** The address the buyer sent on the WhatsApp form, on one line; empty when none. The store keeps the typed one. */
  addressCorrected: string;
  items: SatoslimOrderExportItem[];
  units: number;
  productsValue: number;
  shippingValue: number;
  totalValue: number;
  paymentMethod: string | null;
  paymentStatus: string | null;
  trafficSource: string;
  campaign: string | null;
  lowQuality: boolean;
  returnedOn: string | null;
  returnReason: string | null;
  updatedAt: string | null;
  /** false while the buyer's name and address are still being copied for an order taken before 7 Dec 2026. */
  detailsCopied: boolean;
};

type Column = {
  header: string;
  width: number;
  numFmt?: string;
  total?: "count" | "sum";
  wrap?: boolean;
  center?: boolean;
  /** Arabic the buyer typed: read right to left. */
  rtl?: boolean;
  /** Muted while the buyer's details are still being copied from the store. */
  details?: boolean;
  value: (row: SatoslimOrderExportRow) => ExcelJS.CellValue;
};

/** "+201012345678" → "01012345678", the way Egypt writes a mobile; else what the buyer typed. */
export function localPhoneOf(e164: string | null, typed: string | null): string | null {
  if (e164 && /^\+20\d{10}$/.test(e164)) return `0${e164.slice(3)}`;
  return typed?.trim() || null;
}

export const SATOSLIM_ORDERS_DETAILS_PENDING = "Still being copied from the store — export again later";

const EGP = '#,##0.00';
const WHOLE = '#,##0';
const DATE_TIME = "dd mmm yyyy, hh:mm";
const DATE = "dd mmm yyyy";

const cairoParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** An instant → a spreadsheet date that SHOWS its Cairo wall-clock time (Excel dates carry no zone). */
export function cairoSheetDateTime(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const part = (type: string) => Number(cairoParts.formatToParts(at).find((p) => p.type === type)?.value ?? "0");
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second")));
}

/** "2026-12-05" → a spreadsheet date on that day. */
function sheetDay(iso: string | null): Date | null {
  return iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
}

const money = (value: number) => Math.round(value * 100) / 100;

function itemsText(items: readonly SatoslimOrderExportItem[]): string {
  return items.map((item) => `${item.name} × ${item.quantity} @ ${money(item.unitPrice).toFixed(2)} EGP`).join("\n");
}

const COLUMNS: readonly Column[] = [
  { header: "Order #", width: 11, numFmt: "0", total: "count", center: true, value: (r) => r.orderNumber },
  { header: "Ordered on (Cairo)", width: 19, numFmt: DATE_TIME, value: (r) => cairoSheetDateTime(r.orderedAt) },
  { header: "WhatsApp status", width: 16, wrap: true, value: (r) => r.whatsAppStatus },
  { header: "Easy Orders status", width: 15, value: (r) => r.status },
  { header: "Offer picked on WhatsApp", width: 17, wrap: true, value: (r) => r.offerPicked },
  { header: "Sent to Easy Orders", width: 18, wrap: true, value: (r) => r.sentToEasyOrders },
  { header: "Buyer name", width: 24, wrap: true, rtl: true, details: true, value: (r) => (r.detailsCopied ? (r.buyerName ?? "") : SATOSLIM_ORDERS_DETAILS_PENDING) },
  { header: "Phone", width: 15, value: (r) => r.phone ?? "" },
  { header: "Governorate", width: 15, value: (r) => r.governorate ?? "" },
  { header: "District", width: 17, wrap: true, value: (r) => r.district ?? "" },
  { header: "Address", width: 44, wrap: true, rtl: true, details: true, value: (r) => (r.detailsCopied ? (r.address ?? "") : SATOSLIM_ORDERS_DETAILS_PENDING) },
  { header: "Address corrected on WhatsApp", width: 40, wrap: true, rtl: true, value: (r) => r.addressCorrected },
  { header: "Items", width: 38, wrap: true, value: (r) => itemsText(r.items) },
  { header: "Satoslim boxes", width: 10, numFmt: WHOLE, total: "sum", center: true, value: (r) => r.units },
  { header: "Products value (EGP)", width: 14, numFmt: EGP, total: "sum", value: (r) => money(r.productsValue) },
  { header: "Shipping (EGP)", width: 12, numFmt: EGP, total: "sum", value: (r) => money(r.shippingValue) },
  { header: "Total paid (EGP)", width: 14, numFmt: EGP, total: "sum", value: (r) => money(r.totalValue) },
  { header: "Payment method", width: 13, value: (r) => r.paymentMethod ?? "" },
  { header: "Payment status", width: 15, value: (r) => r.paymentStatus ?? "" },
  { header: "Source", width: 12, value: (r) => r.trafficSource },
  { header: "Campaign", width: 20, wrap: true, value: (r) => r.campaign ?? "" },
  { header: "Low quality", width: 9, center: true, value: (r) => (r.lowQuality ? "Yes" : "No") },
  { header: "Returned on", width: 13, numFmt: DATE, value: (r) => sheetDay(r.returnedOn) },
  { header: "Return reason", width: 24, wrap: true, value: (r) => r.returnReason ?? "" },
  { header: "Last changed on the store (Cairo)", width: 19, numFmt: DATE_TIME, value: (r) => cairoSheetDateTime(r.updatedAt) },
];

/** The 1-based column of a header. Throws for a header that is not there, so a renamed column fails the tests. */
function columnOf(header: string): number {
  const index = COLUMNS.findIndex((column) => column.header === header);
  if (index < 0) throw new Error(`The orders export has no column "${header}".`);
  return index + 1;
}

/** The column letter of a 1-based column number (A … Z, AA …). */
export function columnLetter(column: number): string {
  let out = "";
  for (let n = column; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

export function buildSatoslimOrdersExport(
  rows: readonly SatoslimOrderExportRow[],
  input: { from: string; to: string; generatedAtIso: string },
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date(input.generatedAtIso);

  const pending = rows.filter((row) => !row.detailsCopied).length;
  const sheet = workbook.addWorksheet("Orders", {
    pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  });
  COLUMNS.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width;
  });

  const period = input.from === input.to ? input.from : `${input.from} to ${input.to}`;
  const totalsRowNumber = writeHouseMasthead(workbook, sheet, {
    title: "Satoslim online orders",
    subtitle: `Every order placed on the Easy Orders store, ${period} (Cairo days), with what the buyer told the WhatsApp bot, Easy Orders' own status, the buyer, the delivery address, the items, the money, the payment, where it came from and its return. Confidential.`,
    provenance: [
      `Generated ${houseGeneratedAt(input.generatedAtIso)}`,
      `${rows.length.toLocaleString("en-US")} orders`,
      ...(pending > 0 ? [`${pending.toLocaleString("en-US")} still copying the buyer's details`] : []),
    ],
    columns: COLUMNS.length,
  });
  const headerRowNumber = totalsRowNumber + 1;
  const firstBodyRow = headerRowNumber + 1;
  const lastBodyRow = Math.max(firstBodyRow, headerRowNumber + rows.length);

  // The totals line: SUBTOTAL(103 count / 109 sum) ignores the rows a filter hides, so it always answers for
  // what is on screen. Its cached result is the unfiltered figure, so a viewer that does not recalculate still
  // shows the right whole-period number.
  const totals = sheet.getRow(totalsRowNumber);
  totals.height = 20;
  const totalsLabel = totals.getCell(2);
  totalsLabel.value = "Totals of the rows shown";
  totalsLabel.font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 9 };
  totalsLabel.alignment = { vertical: "middle" };
  COLUMNS.forEach((column, index) => {
    if (!column.total) return;
    const letter = columnLetter(index + 1);
    const range = `${letter}${firstBodyRow}:${letter}${lastBodyRow}`;
    const result =
      column.total === "count"
        ? rows.length
        : money(rows.reduce((sum, row) => sum + Number(column.value(row) ?? 0), 0));
    const cell = totals.getCell(index + 1);
    cell.value = { formula: `SUBTOTAL(${column.total === "count" ? 103 : 109},${range})`, result };
    cell.numFmt = column.numFmt ?? WHOLE;
    cell.font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 10 };
    cell.alignment = { horizontal: column.center ? "center" : "right", vertical: "middle" };
    cell.border = { bottom: { style: "thin", color: { argb: HOUSE_XLSX_COLORS.deep } } };
  });

  const header = sheet.getRow(headerRowNumber);
  header.height = 34;
  COLUMNS.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.header;
    houseHeaderStyle(cell, { size: 9, center: true });
  });

  rows.forEach((row, rowIndex) => {
    const line = sheet.getRow(firstBodyRow + rowIndex);
    COLUMNS.forEach((column, index) => {
      const cell = line.getCell(index + 1);
      cell.value = column.value(row);
      houseBodyStyle(cell, { zebra: rowIndex % 2 === 1, size: 9 });
      if (column.numFmt) cell.numFmt = column.numFmt;
      cell.alignment = {
        vertical: "top",
        wrapText: column.wrap === true,
        horizontal: column.center ? "center" : column.numFmt && column.numFmt !== DATE && column.numFmt !== DATE_TIME ? "right" : "left",
        ...(column.rtl ? { readingOrder: "rtl" as const } : {}),
      };
      if (column.details && !row.detailsCopied) cell.font = { italic: true, color: { argb: HOUSE_XLSX_COLORS.muted }, name: HOUSE_XLSX_FONT, size: 8 };
    });
    if (row.returnedOn) line.getCell(columnOf("Returned on")).font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.flag }, name: HOUSE_XLSX_FONT, size: 9 };
  });

  sheet.autoFilter = { from: { row: headerRowNumber, column: 1 }, to: { row: lastBodyRow, column: COLUMNS.length } };
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: headerRowNumber, showGridLines: false, activeCell: `B${firstBodyRow}` }];
  sheet.pageSetup.printTitlesRow = `${headerRowNumber}:${headerRowNumber}`;

  writeSummarySheet(workbook, rows, period, input.generatedAtIso);
  return workbook;
}

type Group = { label: string; orders: number; units: number; value: number; returns: number };

/** The orders the summary counts: every one but those canceled on Easy Orders. Pure. */
export function liveExportRows<Row extends Pick<SatoslimOrderExportRow, "status">>(rows: readonly Row[]): Row[] {
  const canceled = statusLabel("canceled");
  return rows.filter((row) => row.status !== canceled);
}

/** Phoenix's replacement is made up to 7 days after its buyer's order (the bot's window), so the export reads this
 * many days past the period's end to find the replacements that belong to it — the dashboard's summary does the same. */
export const SATOSLIM_REPLACEMENT_LOOKAHEAD_DAYS = 8;

/** The order number of the replacement a chat made, from `answers.easy_orders.replacement.order_number`. Pure. */
export function replacementNumberOf(answers: unknown): number | null {
  const replacement = (answers as { easy_orders?: { replacement?: { order_number?: unknown } | null } } | null)?.easy_orders?.replacement;
  if (!replacement || typeof replacement !== "object") return null;
  const text = String(replacement.order_number ?? "").trim();
  return /^[0-9]+$/.test(text) ? Number(text) : null;
}

/**
 * 🔴 THE EXPORT DATES A REPLACEMENT ON ITS BUYER'S DAY, as every Satoslim figure does (owner, 10 Dec 2026; the export
 * was left on the replacement's own day until the 19 Dec 2026 audit). True when the order counts in [startIso, endIso):
 * a replacement by its buyer's order time (`buyerTimes`, replacement number → that time), any other order by its own.
 * Pure.
 */
export function countsInExportPeriod(
  order: { order_number: number; ordered_at: string },
  buyerTimes: ReadonlyMap<number, string>,
  startIso: string,
  endIso: string,
): boolean {
  const at = Date.parse(buyerTimes.get(order.order_number) ?? order.ordered_at);
  return Number.isFinite(at) && at >= Date.parse(startIso) && at < Date.parse(endIso);
}

function groupBy(rows: readonly SatoslimOrderExportRow[], keyOf: (row: SatoslimOrderExportRow) => string): Group[] {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const label = keyOf(row) || "Not given";
    const group = groups.get(label) ?? { label, orders: 0, units: 0, value: 0, returns: 0 };
    group.orders += 1;
    group.units += row.units;
    group.value += row.productsValue;
    if (row.returnedOn) group.returns += 1;
    groups.set(label, group);
  }
  return [...groups.values()].sort((a, b) => b.orders - a.orders || a.label.localeCompare(b.label));
}

function writeSummarySheet(workbook: ExcelJS.Workbook, rows: readonly SatoslimOrderExportRow[], period: string, generatedAtIso: string) {
  const sheet = workbook.addWorksheet("Summary", { views: [{ showGridLines: false }] });
  [26, 12, 14, 18, 12].forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  let rowNumber = writeHouseMasthead(workbook, sheet, {
    title: "Satoslim orders — summary",
    subtitle: `The period ${period} by WhatsApp status, Easy Orders status, governorate and source. Value is the products' value, without shipping. Canceled orders are left out of every block but Easy Orders status, as on the dashboard and in the emails.`,
    provenance: [`Generated ${houseGeneratedAt(generatedAtIso)}`],
    columns: 5,
  });

  const block = (title: string, groups: Group[]) => {
    rowNumber += 1;
    const header = sheet.getRow(rowNumber);
    [title, "Orders", "Satoslim boxes", "Products value (EGP)", "Returns"].forEach((text, index) => {
      const cell = header.getCell(index + 1);
      cell.value = text;
      houseHeaderStyle(cell, { size: 9, center: index > 0 });
    });
    header.height = 22;
    groups.forEach((group, index) => {
      rowNumber += 1;
      const line = sheet.getRow(rowNumber);
      [group.label, group.orders, group.units, money(group.value), group.returns].forEach((value, column) => {
        const cell = line.getCell(column + 1);
        cell.value = value;
        houseBodyStyle(cell, { zebra: index % 2 === 1, size: 9 });
        if (column > 0) {
          cell.numFmt = column === 3 ? EGP : WHOLE;
          cell.alignment = { horizontal: "right", vertical: "middle" };
        }
      });
    });
    rowNumber += 1;
  };

  // 🔴 Every Satoslim figure counts the LIVE orders (19 Dec 2026 audit: this sheet said 232 orders for 12–18 Dec where
  // the dashboard and the weekly email said 219, the 13 canceled ones apart). Only the Easy Orders status block lists
  // every order, canceled included.
  const live = liveExportRows(rows);
  block("WhatsApp status", groupBy(live, (row) => row.whatsAppStatus));
  block("Easy Orders status", groupBy(rows, (row) => row.status));
  block("Governorate", groupBy(live, (row) => row.governorate ?? ""));
  block("Source", groupBy(live, (row) => row.trafficSource));
}
