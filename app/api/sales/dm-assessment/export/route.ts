import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { resolveMarketingExporterName } from "@/lib/marketing-requests/roi-report-service";
import { ONE_CLOSING_MONTH_MESSAGE, windowNeedsOneMonth } from "@/lib/sales/closing-consolidated";
import { buildDmAssessmentPage } from "@/lib/sales/dm-assessment/service";
import { buildDmAssessmentWorkbook, dmAssessmentFileName } from "@/lib/sales/dm-assessment/workbook";
import { resolveVsTargetBound } from "@/lib/sales/vs-target-scope";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const oneMonthOnly = () => NextResponse.json({ error: "forbidden", message: ONE_CLOSING_MONTH_MESSAGE, success: false }, { status: 403 });

/**
 * DM Assessment's Excel file — the same DM and window as the screen. GET, so the page's Export link is
 * a plain download; it mutates nothing. The gate is the page's own: `sales:read` and a company-wide
 * sales bound, because the file names every rep of the district with their figures. The payload comes
 * from `buildDmAssessmentPage`, the function the screen renders, so the file repeats the screen.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "read");
    const bound = await resolveVsTargetBound(access);
    if (bound.kind !== "company") {
      return NextResponse.json(
        { error: "forbidden", message: "DM Assessment is for company-wide sales viewers.", success: false },
        { status: 403 },
      );
    }
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:sales:dm-assessment" });

    const params = new URL(request.url).searchParams;
    // One month, never several, for the SFE Manager (owner, 2026-12-31) — asked before anything is read.
    if (windowNeedsOneMonth(access.role, params.get("from"), params.get("to"))) return oneMonthOnly();
    const [page, generatedBy] = await Promise.all([
      buildDmAssessmentPage({ access, dm: params.get("dm"), from: params.get("from"), to: params.get("to") }),
      resolveMarketingExporterName(access),
    ]);
    if (!page.ok) {
      return NextResponse.json({ error: "not_found", message: page.message, success: false }, { status: 404 });
    }
    // A month outside the history opens the whole window instead, so the window that was READ is asked too.
    if (windowNeedsOneMonth(access.role, page.payload.from, page.payload.to)) return oneMonthOnly();

    const generatedAt = new Date().toISOString();
    const buffer = await buildDmAssessmentWorkbook({ payload: page.payload, generatedAt, generatedBy });
    return new NextResponse(buffer, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="${dmAssessmentFileName(page.payload)}"`,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      status: 200,
    });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json({ error: "rate_limited", message: "Too many exports. Try again shortly.", success: false }, { status: 429 });
    }
    const apiError = toApiError(error, "DM Assessment export failed.");
    const status = isForbiddenError(error) ? 403 : apiError.status;
    return NextResponse.json({ error: status === 403 ? "forbidden" : apiError.code, message: apiError.message, success: false }, { status });
  }
}
