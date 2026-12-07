import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { DOWNLOAD_NO_STORE_HEADERS } from "@/lib/http/download-headers";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";
import { readSatoslimReturnsForExport } from "@/lib/satoslim-orders/returns";
import { returnDateOf } from "@/lib/satoslim-orders/returns-sheet";
import { buildSatoslimReturnsExport } from "@/lib/satoslim-orders/returns-workbook";
import { cairoToday } from "@/lib/satoslim-orders/summary-shape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Satoslim returns Phoenix holds for a period (?from=YYYY-MM-DD&to=YYYY-MM-DD, the dashboard's own range;
 * today when absent), as an Excel file whose first three columns are the template's, so it loads back unchanged.
 * Confidential product: the Satoslim dashboard's seats only (canViewSatoslimDashboard), and every export is audited.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!canViewSatoslimDashboard(access.role, access.hrId)) {
      return NextResponse.json({ success: false, error: "Only the Satoslim dashboard's seats may export the returns." }, { status: 403 });
    }
    const url = new URL(request.url);
    const today = cairoToday();
    const to = returnDateOf(url.searchParams.get("to") ?? "") ?? today;
    const from = returnDateOf(url.searchParams.get("from") ?? "") ?? to;
    if (from > to) return NextResponse.json({ success: false, error: "The period starts after it ends." }, { status: 400 });

    const rows = await readSatoslimReturnsForExport(from, to);
    const buffer = await buildSatoslimReturnsExport(rows, { from, to }).xlsx.writeBuffer();
    await writeAuditLog({
      actorLoginId: access.loginId ?? access.hrId ?? null,
      entityType: "satoslim_returns_export",
      entityId: null,
      newValues: { from, to, rows: rows.length },
      summary: `Exported ${rows.length} Satoslim returns (${from} to ${to}).`,
    });
    return new NextResponse(buffer, {
      headers: {
        ...DOWNLOAD_NO_STORE_HEADERS,
        "Content-Disposition": `attachment; filename="satoslim-returns-${from}-to-${to}.xlsx"`,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (error) {
    logError("Satoslim returns export failed", { labels: { event: "satoslim_returns_export_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The returns could not be exported.") }, { status: 500 });
  }
}
