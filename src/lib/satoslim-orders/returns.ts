import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import { statusLabel } from "./normalize";
import { parseReturnsRows, type ReturnsParse } from "./returns-sheet";
import { sheetRowsOf, type SatoslimReturnExportRow } from "./returns-workbook";

/**
 * Loading the agency's daily returns sheet into satoslim_order_returns (see returns-sheet.ts for how the sheet is
 * read). A re-upload of the same order updates its row, so loading a sheet twice changes nothing.
 */

export const RETURNS_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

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

/**
 * The returns Phoenix holds whose return day falls in [from, to], newest first, each with its order as Phoenix holds
 * it (none yet when the order history has not reached that number) and the uploader's NAME, never an HR id.
 */
export async function readSatoslimReturnsForExport(from: string, to: string): Promise<SatoslimReturnExportRow[]> {
  const supabase = getSupabaseAdmin();
  type ReturnRecord = {
    order_number: number;
    returned_on: string;
    reason: string | null;
    source_file: string | null;
    uploaded_by_hr_id: string | null;
    uploaded_at: string | null;
  };
  const returns = await fetchAllRows<ReturnRecord>(
    () =>
      supabase
        .from("satoslim_order_returns")
        .select("order_number, returned_on, reason, source_file, uploaded_by_hr_id, uploaded_at")
        .gte("returned_on", from)
        .lte("returned_on", to),
    "order_number",
  );
  returns.sort((a, b) => b.returned_on.localeCompare(a.returned_on) || b.order_number - a.order_number);
  if (returns.length === 0) return [];

  type OrderRecord = { order_number: number; ordered_at: string; governorate: string | null; status: string; units: number; products_value: number | string };
  const orders = new Map<number, OrderRecord>();
  const numbers = returns.map((row) => row.order_number);
  for (let start = 0; start < numbers.length; start += 200) {
    const { data, error } = await supabase
      .from("satoslim_online_orders")
      .select("order_number, ordered_at, governorate, status, units, products_value")
      .in("order_number", numbers.slice(start, start + 200));
    if (error) throw new Error(`The Satoslim orders could not be read: ${error.message}`);
    for (const order of (data ?? []) as OrderRecord[]) orders.set(order.order_number, order);
  }
  const names = await namesByHrId(returns.map((row) => row.uploaded_by_hr_id));
  const cairoDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" });

  return returns.map((row) => {
    const order = orders.get(row.order_number);
    return {
      orderNumber: row.order_number,
      returnedOn: row.returned_on,
      reason: row.reason,
      orderedOn: order ? cairoDay.format(new Date(order.ordered_at)) : null,
      governorate: order?.governorate ?? null,
      status: order ? statusLabel(order.status) : null,
      units: order ? order.units : null,
      productsValue: order ? Number(order.products_value) : null,
      uploadedBy: row.uploaded_by_hr_id ? (names.get(row.uploaded_by_hr_id) ?? null) : null,
      uploadedAt: row.uploaded_at,
      sourceFile: row.source_file,
    };
  });
}
