import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { DOWNLOAD_NO_STORE_HEADERS } from "@/lib/http/download-headers";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canSeeSatoslimAdSpend } from "@/lib/satoslim-orders/access";
import { loadAdCosts } from "@/lib/satoslim-orders/meta/ad-spend";
import { buildSatoslimAdCostsExport } from "@/lib/satoslim-orders/meta/ad-spend-workbook";
import { returnDateOf } from "@/lib/satoslim-orders/returns-sheet";
import { cairoToday } from "@/lib/satoslim-orders/summary-shape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * What the Meta ads cost in a period (?from=YYYY-MM-DD&to=YYYY-MM-DD, the dashboard's own range; today when absent), as
 * an Excel file: every campaign and every day. The Super Admin's alone, like the section it comes from
 * (canSeeSatoslimAdSpend), and every export is audited. It holds no buyer's details.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!canSeeSatoslimAdSpend(access.role)) {
      return NextResponse.json({ success: false, error: "Only the Super Admin may export what the ads cost." }, { status: 403 });
    }
    const url = new URL(request.url);
    const to = returnDateOf(url.searchParams.get("to") ?? "") ?? cairoToday();
    const from = returnDateOf(url.searchParams.get("from") ?? "") ?? to;
    if (from > to) return NextResponse.json({ success: false, error: "The period starts after it ends." }, { status: 400 });

    const costs = await loadAdCosts(from, to);
    if (costs.from === null || costs.to === null) {
      return NextResponse.json({ success: false, error: "Phoenix holds none of Meta's spend for these days." }, { status: 404 });
    }
    const buffer = await buildSatoslimAdCostsExport(costs, { from, generatedAtIso: new Date().toISOString(), to }).xlsx.writeBuffer();
    await writeAuditLog({
      actorLoginId: access.loginId ?? access.hrId ?? null,
      entityType: "satoslim_ad_costs_export",
      entityId: null,
      newValues: { campaigns: costs.campaigns.length, from: costs.from, to: costs.to },
      summary: `Exported what Satoslim's Meta ads cost: ${costs.campaigns.length} campaigns (${costs.from} to ${costs.to}).`,
    });
    return new NextResponse(buffer, {
      headers: {
        ...DOWNLOAD_NO_STORE_HEADERS,
        "Content-Disposition": `attachment; filename="satoslim-ad-costs-${costs.from}-to-${costs.to}.xlsx"`,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (error) {
    logError("Satoslim ad costs export failed", { labels: { event: "satoslim_ad_costs_export_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "What the ads cost could not be exported.") }, { status: 500 });
  }
}
