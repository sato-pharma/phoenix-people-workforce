import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { DOWNLOAD_NO_STORE_HEADERS } from "@/lib/http/download-headers";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";
import { readSatoslimOrdersForExport } from "@/lib/satoslim-orders/orders-export";
import { buildSatoslimOrdersExport } from "@/lib/satoslim-orders/orders-workbook";
import { returnDateOf } from "@/lib/satoslim-orders/returns-sheet";
import { cairoToday, SATOSLIM_STORE_FLOOR } from "@/lib/satoslim-orders/summary-shape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * A period may reach back to the store's floor and no further: "Since the store opened" (2025-01-01 to today, about
 * 20,000 orders on 8 Dec 2026) must export — a 400-day cap refused it. Anything that starts earlier holds no order.
 */

/**
 * Every Satoslim order placed in a period (?from=YYYY-MM-DD&to=YYYY-MM-DD, the dashboard's own range; today when
 * absent) as the house-identity Excel file: buyer, phone, address, items, money, payment, source and return, with
 * a filter on every column, and what each buyer told the WhatsApp bot beside Easy Orders' own status. It carries the buyer's personal details, so it is the Satoslim dashboard's seats only
 * (canViewSatoslimDashboard) and every export is audited with its period and row count.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!canViewSatoslimDashboard(access.role, access.hrId)) {
      return NextResponse.json({ success: false, error: "Only the Satoslim dashboard's seats may export the orders." }, { status: 403 });
    }
    const url = new URL(request.url);
    const to = returnDateOf(url.searchParams.get("to") ?? "") ?? cairoToday();
    const from = returnDateOf(url.searchParams.get("from") ?? "") ?? to;
    if (from > to) return NextResponse.json({ success: false, error: "The period starts after it ends." }, { status: 400 });
    if (from < SATOSLIM_STORE_FLOOR) {
      return NextResponse.json({ success: false, error: `Choose a period that starts on ${SATOSLIM_STORE_FLOOR} or later.` }, { status: 400 });
    }

    const rows = await readSatoslimOrdersForExport(from, to);
    const generatedAtIso = new Date().toISOString();
    const buffer = await buildSatoslimOrdersExport(rows, { from, to, generatedAtIso }).xlsx.writeBuffer();
    await writeAuditLog({
      actorLoginId: access.loginId ?? access.hrId ?? null,
      entityType: "satoslim_orders_export",
      entityId: null,
      newValues: { from, to, rows: rows.length },
      summary: `Exported ${rows.length} Satoslim orders with the buyers' details (${from} to ${to}).`,
    });
    return new NextResponse(buffer, {
      headers: {
        ...DOWNLOAD_NO_STORE_HEADERS,
        "Content-Disposition": `attachment; filename="satoslim-orders-${from}-to-${to}.xlsx"`,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (error) {
    logError("Satoslim orders export failed", { labels: { event: "satoslim_orders_export_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The orders could not be exported.") }, { status: 500 });
  }
}
