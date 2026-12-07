import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { DOWNLOAD_NO_STORE_HEADERS } from "@/lib/http/download-headers";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";
import { buildSatoslimReturnsTemplate } from "@/lib/satoslim-orders/returns-workbook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The blank Satoslim returns sheet (المرتجعات) the agency fills each day — its header row is the one the returns
 * reader knows, so a filled copy always loads. The Satoslim dashboard's seats only (canViewSatoslimDashboard).
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    if (!canViewSatoslimDashboard(access.role, access.hrId)) {
      return NextResponse.json({ success: false, error: "Only the Satoslim dashboard's seats may download this." }, { status: 403 });
    }
    const buffer = await buildSatoslimReturnsTemplate().xlsx.writeBuffer();
    return new NextResponse(buffer, {
      headers: {
        ...DOWNLOAD_NO_STORE_HEADERS,
        "Content-Disposition": 'attachment; filename="satoslim-returns-template.xlsx"',
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (error) {
    logError("Satoslim returns template failed", { labels: { event: "satoslim_returns_template_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The template could not be made.") }, { status: 500 });
  }
}
