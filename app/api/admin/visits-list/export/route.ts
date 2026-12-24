/**
 * GET /api/admin/visits-list/export?person=&from=&to=&brick=&list= — the Visits Report as Excel.
 *
 * The same gate, the same loader and the same rows as the screen: the sheet is a second rendering of
 * one report, never a second query, so the page and the file always say the same thing.
 */

import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { buildPhoenixTableWorkbook } from "@/lib/export/table-workbook";
import { resolveVisitsReportAccess, younisGrant } from "@/lib/field-activity/access";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";
import {
  countsSentence,
  resolveVisitsReportQuery,
  shortDate,
  uncountedSentence,
  VISITS_REPORT_COLUMNS,
  visitsReportExportRows,
  visitsReportFileName,
} from "@/lib/visits-list/rules";
import { visitsReportPersonLine } from "@/lib/visits-list/people";
import { loadVisitsReport } from "@/lib/visits-list/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    // The coarse gate, named where a reviewer looks for it; the module gate and the org-tree scope
    // follow, and the loader asks the scope again for the one person. A Medical Rep's grant is his own crm_visits
    // read, and the only person his scope opens is himself.
    await assertPermission(access, younisGrant(access.role), "read");
    const resolved = await resolveVisitsReportAccess(access);
    if (!resolved) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:visits-list" });

    const url = new URL(request.url);
    const parsed = resolveVisitsReportQuery({
      brick: url.searchParams.get("brick"),
      from: url.searchParams.get("from"),
      list: url.searchParams.get("list"),
      person: url.searchParams.get("person"),
      to: url.searchParams.get("to"),
    });
    if (!parsed.ok) return NextResponse.json({ error: "bad_request", message: parsed.reason, success: false }, { status: 400 });

    const report = await loadVisitsReport(resolved, parsed.query);
    if (!report) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });

    const filters = [report.brickLabel ? `Brick ${report.brickLabel}` : "Every brick", report.query.list ? `${report.query.list} only` : null]
      .filter(Boolean)
      .join(" · ");
    const buffer = await buildPhoenixTableWorkbook({
      columns: VISITS_REPORT_COLUMNS,
      rows: visitsReportExportRows(report.rows),
      sheetName: "Visits",
      subtitle: [
        visitsReportPersonLine(report.person),
        `${shortDate(report.query.fromIso)} to ${shortDate(report.query.toIso)} · ${filters}`,
        // Three figures apart, never one total (the AM · PM · Pharmacies golden rule).
        countsSentence(report.counts),
        uncountedSentence(report.rows),
      ]
        .filter(Boolean)
        .join("   |   "),
      title: `${report.person.name} — visits`,
    });

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: report.person.hrId,
      entityType: "visits_list_export",
      summary: `Exported the visits of ${report.person.name}, ${report.query.fromIso} to ${report.query.toIso} (${filters}): ${countsSentence(report.counts)}`,
    });

    const fileName = visitsReportFileName(report.person.name, report.query, report.brickLabel);
    return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="visits.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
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
      { error: "visits_list_export_failed", message: clientSafeErrorMessage(error, "The visits report could not be made."), success: false },
      { status: 500 },
    );
  }
}
