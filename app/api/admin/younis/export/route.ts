/**
 * GET /api/admin/younis/export?seat=&month= — Younis as Excel.
 *
 * The same gate, the same loader and the same rows as the screen: the file is a second rendering of one report,
 * never a second query, so the page and the sheet always say the same thing.
 */

import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { cairoTodayIso } from "@/lib/crm/dates";
import { resolveFieldActivityAccess } from "@/lib/field-activity/access";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";
import { resolveYounisQuery, younisFileName } from "@/lib/younis/rules";
import { loadYounisReport } from "@/lib/younis/server";
import { buildYounisWorkbook } from "@/lib/younis/workbook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    // The coarse gate, named where a reviewer looks for it; the module gate and the org-tree scope follow, and the
    // loader looks the territory up in the viewer's own list again.
    await assertPermission(access, "double_visit_analytics", "read");
    const resolved = await resolveFieldActivityAccess(access);
    if (!resolved) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:younis" });

    const url = new URL(request.url);
    const parsed = resolveYounisQuery({ month: url.searchParams.get("month"), seat: url.searchParams.get("seat") }, cairoTodayIso());
    if (!parsed.ok) return NextResponse.json({ error: "bad_request", message: parsed.reason, success: false }, { status: 400 });

    const report = await loadYounisReport(resolved, parsed.query);
    if (!report) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });

    const buffer = await buildYounisWorkbook(report, new Date().toISOString());

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: report.territory.seatId,
      entityType: "younis_export",
      summary: `Exported Younis for ${report.territory.repNames} (${report.territory.territory}), ${report.month.month}: ${report.rows.length} doctors`,
    });

    const fileName = younisFileName(report.territory.repNames, report.territory.territory, report.month.month);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="younis.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      status: 200,
    });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { error: "rate_limited", message: error.message, success: false },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    if (isForbiddenError(error)) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
    return NextResponse.json(
      { error: "younis_export_failed", message: clientSafeErrorMessage(error, "The Younis sheet could not be made."), success: false },
      { status: 500 },
    );
  }
}
