import "server-only";

import ExcelJS from "exceljs";

import { getSupabaseAdmin } from "@/lib/supabase/server";

import { csvToRows, parseReturnsRows, type ReturnsParse } from "./returns-sheet";

/**
 * Loading the agency's daily returns sheet into satoslim_order_returns (see returns-sheet.ts for how the sheet is
 * read). A re-upload of the same order updates its row, so loading a sheet twice changes nothing.
 */

export const RETURNS_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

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

export type ReturnsUploadResult = ReturnsParse & { saved: number; matched: number };

export async function saveReturnsSheet(input: {
  bytes: Buffer;
  fileName: string;
  defaultDate: string;
  uploadedByHrId: string | null;
}): Promise<ReturnsUploadResult> {
  const parsed = parseReturnsRows(await sheetRowsOf(input.bytes, input.fileName), input.defaultDate);
  if (parsed.rows.length === 0) return { ...parsed, saved: 0, matched: 0 };
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const { error } = await supabase.from("satoslim_order_returns").upsert(
    parsed.rows.map((row) => ({
      order_number: row.orderNumber,
      returned_on: row.returnedOn,
      reason: row.reason,
      source_file: input.fileName.slice(0, 200),
      uploaded_by_hr_id: input.uploadedByHrId,
      uploaded_at: now,
    })),
    { onConflict: "order_number" },
  );
  if (error) throw new Error(`The returns could not be saved: ${error.message}`);
  const { count } = await supabase
    .from("satoslim_online_orders")
    .select("easy_orders_id", { count: "exact", head: true })
    .in(
      "order_number",
      parsed.rows.map((row) => row.orderNumber),
    );
  return { ...parsed, saved: parsed.rows.length, matched: count ?? 0 };
}
