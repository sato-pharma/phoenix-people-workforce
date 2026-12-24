/**
 * GET /api/admin/younis/export?seat=&month= — Younis as Excel.
 * GET /api/admin/younis/export?seats=a,b,c&month= — the team file: one sheet per rep, each tab named with the rep.
 *
 * The same gate, the same loader and the same rows as the screen: the file is a second rendering of one report,
 * never a second query, so the page and the sheet always say the same thing.
 */

import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { cairoTodayIso } from "@/lib/crm/dates";
import { resolveYounisAccess, younisGrant } from "@/lib/field-activity/access";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";
import { resolveYounisQuery, resolveYounisTeamQuery, younisFileName, younisTeamFileName } from "@/lib/younis/rules";
import { loadYounisReport, loadYounisReports, type YounisReport } from "@/lib/younis/server";
import { buildYounisTeamWorkbook, buildYounisWorkbook } from "@/lib/younis/workbook";

function xlsx(buffer: Buffer, fileName: string): NextResponse {
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="younis.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
    status: 200,
  });
}

/** The team file's name: the region (or area) every chosen rep shares, else "Team". */
function teamGroup(reports: readonly YounisReport[]): string {
  const one = (values: Array<string | null>) => (new Set(values).size === 1 ? values[0] : null);
  const region = one(reports.map((report) => report.territory.regionName));
  const area = one(reports.map((report) => report.territory.areaName));
  return area ?? region ?? "Team";
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    // The coarse gate, named where a reviewer looks for it; the module gate and the org-tree scope follow, and the
    // loader looks the territory up in the viewer's own list again. A Medical Rep's grant is his own crm_visits read
    // (`younisGrant`), and the only territory in his list is his own.
    await assertPermission(access, younisGrant(access.role), "read");
    const resolved = await resolveYounisAccess(access);
    if (!resolved) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:younis" });

    const url = new URL(request.url);
    if (url.searchParams.has("seats")) {
      const team = resolveYounisTeamQuery({ month: url.searchParams.get("month"), seats: url.searchParams.get("seats") }, cairoTodayIso());
      if (!team.ok) return NextResponse.json({ error: "bad_request", message: team.reason, success: false }, { status: 400 });
      // Every seat is looked up in the viewer's own list; one outside it refuses the whole file.
      const reports = await loadYounisReports(resolved, team.seatIds, team.month);
      if (!reports) return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
      const buffer = await buildYounisTeamWorkbook(reports, new Date().toISOString());
      await writeAuditLog({
        actorLoginId: access.loginId ?? null,
        entityId: reports.map((report) => report.territory.seatId).join(","),
        entityType: "younis_export",
        summary: `Exported Younis for ${reports.length} reps (${reports.map((report) => report.territory.repNames).join(", ")}), ${team.month}`,
      });
      const only = reports.length === 1 ? reports[0] : undefined;
      const fileName = only
        ? younisFileName(only.territory.repNames, only.territory.territory, team.month)
        : younisTeamFileName(teamGroup(reports), reports.length, team.month);
      return xlsx(buffer, fileName);
    }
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

    return xlsx(buffer, younisFileName(report.territory.repNames, report.territory.territory, report.month.month));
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
