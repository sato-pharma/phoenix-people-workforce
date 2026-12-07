import ExcelJS from "exceljs";

import { csvToRows } from "./returns-sheet";

/**
 * The two Satoslim returns workbooks on the dashboard (owner, 7 Dec 2026: "make the return have download and
 * export template"):
 *
 *   - the TEMPLATE the agency fills in each day: one header row the returns reader (returns-sheet.ts) knows, so a
 *     filled template always loads; and
 *   - the EXPORT of the returns Phoenix holds for a period, whose first three columns are the template's own, so an
 *     exported sheet can be loaded again unchanged.
 *
 * Pure (exceljs only, no server import) so the tests build both and read them back through the real reader.
 */

/** The cells of a loaded sheet's first worksheet (or a CSV), as the returns reader takes them. */
export async function sheetRowsOf(bytes: Buffer, fileName: string): Promise<unknown[][]> {
  if (/\.csv$/i.test(fileName)) return csvToRows(bytes.toString("utf8"));
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const rows: unknown[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    rows.push(
      values.map((value) => {
        if (value && typeof value === "object" && !(value instanceof Date)) {
          const cell = value as { result?: unknown; text?: unknown; richText?: Array<{ text: string }> };
          if (cell.result !== undefined) return cell.result;
          if (Array.isArray(cell.richText)) return cell.richText.map((part) => part.text).join("");
          if (cell.text !== undefined) return cell.text;
        }
        return value;
      }),
    );
  });
  return rows;
}

/** The template's headers, in the reader's words: رقم الطلب is the order column, التاريخ the date, السبب the reason. */
export const SATOSLIM_RETURNS_TEMPLATE_HEADERS = ["رقم الطلب (Order number)", "التاريخ (Returned on)", "السبب (Reason)"] as const;

export type SatoslimReturnExportRow = {
  orderNumber: number;
  returnedOn: string;
  reason: string | null;
  /** The order as Phoenix holds it; null when the order number names an order Phoenix has not copied yet. */
  orderedOn: string | null;
  governorate: string | null;
  status: string | null;
  units: number | null;
  productsValue: number | null;
  uploadedBy: string | null;
  uploadedAt: string | null;
  sourceFile: string | null;
};

const EXPORT_HEADERS = [
  ...SATOSLIM_RETURNS_TEMPLATE_HEADERS,
  "Ordered on",
  "Governorate",
  "Order status",
  "Boxes",
  "Value (EGP, without shipping)",
  "Loaded by",
  "Loaded at (Cairo)",
  "Sheet",
] as const;

const INK = "FF0F1B2D";
const RULE = "FF94A3B8";

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: INK } };
  row.alignment = { vertical: "middle", wrapText: true };
  row.height = 30;
  row.eachCell((cell) => {
    cell.border = { bottom: { style: "medium", color: { argb: INK } } };
  });
}

function newWorkbook() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date();
  return workbook;
}

/** The blank sheet the agency fills: the header row, nothing else, so no sample row is ever loaded as a return. */
export function buildSatoslimReturnsTemplate(): ExcelJS.Workbook {
  const workbook = newWorkbook();
  const sheet = workbook.addWorksheet("المرتجعات", { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { key: "order", width: 24 },
    { key: "date", width: 22, style: { numFmt: "dd/mm/yyyy" } },
    { key: "reason", width: 44 },
  ];
  styleHeader(sheet.addRow([...SATOSLIM_RETURNS_TEMPLATE_HEADERS]));

  const help = workbook.addWorksheet("طريقة الملء", { views: [{ rightToLeft: true }] });
  help.columns = [{ width: 100 }];
  [
    "طريقة ملء شيت المرتجعات — ساتوسليم",
    "١. اكتب في الشيت الأول (المرتجعات) سطراً واحداً لكل طلب مرتجع.",
    "٢. رقم الطلب: رقم الطلب كما يظهر في Easy Orders (أرقام فقط). هذا العمود مطلوب.",
    "٣. التاريخ: يوم الارتجاع، مثل 05/12/2026. لو تركته فارغاً يُحسب بالتاريخ الذي تختاره عند الرفع.",
    "٤. السبب: اختياري.",
    "٥. لا تغيّر عناوين الأعمدة. رفع نفس الشيت مرتين لا يكرر شيئاً.",
    "",
    "How to fill the Satoslim returns sheet: one row per returned order on the first sheet. The order number is required;",
    "the date (day first, 05/12/2026) and the reason are optional. Keep the header row as it is. Loading a sheet twice changes nothing.",
  ].forEach((line, index) => {
    const row = help.addRow([line]);
    if (index === 0) row.font = { bold: true, size: 13, color: { argb: INK } };
    row.alignment = { wrapText: true, vertical: "top" };
  });
  return workbook;
}

const cairoDateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** "2026-12-05" → a spreadsheet date (UTC midnight, so Excel shows the same day everywhere). */
function sheetDate(iso: string | null): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  return new Date(`${iso}T00:00:00Z`);
}

/** The returns Phoenix holds for a period. Columns 1–3 are the template's, so the file loads back unchanged. */
export function buildSatoslimReturnsExport(rows: readonly SatoslimReturnExportRow[], period: { from: string; to: string }): ExcelJS.Workbook {
  const workbook = newWorkbook();
  const sheet = workbook.addWorksheet("Satoslim returns", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = [
    { key: "order", width: 18 },
    { key: "returned", width: 18, style: { numFmt: "dd/mm/yyyy" } },
    { key: "reason", width: 36 },
    { key: "ordered", width: 16, style: { numFmt: "dd/mm/yyyy" } },
    { key: "governorate", width: 18 },
    { key: "status", width: 16 },
    { key: "units", width: 10, style: { numFmt: "#,##0" } },
    { key: "value", width: 18, style: { numFmt: "#,##0.00" } },
    { key: "by", width: 26 },
    { key: "at", width: 22 },
    { key: "file", width: 30 },
  ];
  styleHeader(sheet.addRow([...EXPORT_HEADERS]));
  for (const row of rows) {
    const line = sheet.addRow([
      row.orderNumber,
      sheetDate(row.returnedOn),
      row.reason ?? "",
      sheetDate(row.orderedOn),
      row.governorate ?? (row.orderedOn ? "" : "Not in Phoenix yet"),
      row.status ?? "",
      row.units,
      row.productsValue,
      row.uploadedBy ?? "",
      row.uploadedAt ? cairoDateTime.format(new Date(row.uploadedAt)) : "",
      row.sourceFile ?? "",
    ]);
    line.alignment = { vertical: "top", wrapText: true };
    line.eachCell((cell) => {
      cell.border = { bottom: { style: "hair", color: { argb: RULE } } };
    });
  }
  const matched = rows.filter((row) => row.orderedOn !== null);
  // The total sits under the figures, never in column 1: an exported sheet loaded again must not report the
  // total line as a row with no order number.
  const total = sheet.addRow([
    null,
    null,
    null,
    null,
    null,
    `${rows.length} returns, ${period.from} to ${period.to}`,
    matched.reduce((sum, row) => sum + (row.units ?? 0), 0),
    matched.reduce((sum, row) => sum + (row.productsValue ?? 0), 0),
  ]);
  total.font = { bold: true, color: { argb: INK } };
  total.eachCell((cell) => {
    cell.border = { top: { style: "medium", color: { argb: INK } } };
  });
  return workbook;
}
