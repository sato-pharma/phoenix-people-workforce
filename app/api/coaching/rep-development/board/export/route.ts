import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { boardWorkbookFileName, buildFieldCoachingBoardWorkbook } from "@/lib/coaching/rep-development/board-workbook";
import { getFieldCoachingBoard, RepDevelopmentError } from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Field coaching board as an Excel file (owner, 20 Dec 2026: "add an Excel export to the Field
// coaching board"). The SAME read as the board (`getFieldCoachingBoard`), with the board's own
// `?month=YYYY-MM&line=&region=`, so the file is the month on screen: canOpenFieldCoachingBoard and the
// reps the viewer may read are asked inside it, and a District Manager gets a 403 here as there.

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "read");
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:coaching:board" });
    const params = new URL(request.url).searchParams;
    const view = await getFieldCoachingBoard(access, {
      line: params.get("line") ?? undefined,
      month: params.get("month") ?? undefined,
      region: params.get("region") ?? undefined,
    });
    const buffer = await buildFieldCoachingBoardWorkbook(view, { generatedAtIso: new Date().toISOString(), role: access.role });

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: null,
      entityType: "rep_development_board_export",
      summary: `Exported the Field coaching board (${view.monthLabel}, ${view.line ?? "every line"}, ${view.region ?? "every region"}, ${view.rows.length} coaches)`,
    });

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="${boardWorkbookFileName(view)}"`,
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      status: 200,
    });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { error: error.message },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden.", { report: false }) }, { status: 403 });
    }
    if (error instanceof RepDevelopmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: clientSafeErrorMessage(error, "The Field coaching board could not be exported.") }, { status: 500 });
  }
}
