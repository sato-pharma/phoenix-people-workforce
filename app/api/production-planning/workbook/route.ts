import { NextResponse } from "next/server";

import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { resolveAccessContext } from "@/lib/auth/server";
import { productionPlanningErrorResponse } from "@/lib/production-planning/http";
import {
  buildProductionHistoryWorkbook,
  productionHistoryWorkbookFilename,
} from "@/lib/production-planning/history-workbook";
import { getProductionHistory, getProductionPlanningWorkspace } from "@/lib/production-planning/service";
import {
  coerceProductionPlanningLanguage,
  productionPlanningStrings,
} from "@/lib/production-planning/strings";
import {
  buildProductionPlanningWorkbook,
  PRODUCTION_PLANNING_WORKBOOK_MEDIA_TYPE,
  productionPlanningWorkbookFilename,
} from "@/lib/production-planning/workbook";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET — the plan as a working Excel model, built fresh on every request. With `kind=history`, the
 * production history instead: figures only, no model (src/lib/production-planning/history-workbook.ts).
 *
 * The owner asked for the formulas, not the answers, so this is not a printout: the yellow cells are
 * his inputs and every other cell is a live formula over them (src/lib/production-planning/workbook.ts).
 *
 * The plan is recomputed here through the same service the screen reads, from the same four query
 * parameters, so the file cannot answer a different question from the page that offered it. The gate
 * is `resolveProductionPlanningLevel` inside the service — the module's five named people — and it
 * admits READ as well as full control: the Finance Manager's whole use of this module is to take the
 * cost away in a spreadsheet.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const url = new URL(request.url);
    // `kind=history` — what each production found, used and left, with the stock movements and the
    // disposals around it (owner, 2026-12-06). One production when `runId` is given: its closing
    // sheet. Read-level like the plan below, gated inside the service, and under the same limit.
    if (url.searchParams.get("kind") === "history") {
      const history = await getProductionHistory(access, {
        productId: url.searchParams.get("productId"),
        runId: url.searchParams.get("runId"),
        lang: url.searchParams.get("lang") ?? undefined,
      });
      await assertExportRateLimit({
        actor: access.loginId ?? access.hrId,
        request,
        scope: "export:production-planning:workbook",
      });
      const built = await buildProductionHistoryWorkbook(history, { lang: url.searchParams.get("lang") ?? undefined });
      return new NextResponse(built.buffer as unknown as BodyInit, {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Disposition": `attachment; filename="${productionHistoryWorkbookFilename(history)}"`,
          "Content-Type": PRODUCTION_PLANNING_WORKBOOK_MEDIA_TYPE,
          "X-Phoenix-Productions": String(built.stats.productions),
        },
      });
    }
    const workspace = await getProductionPlanningWorkspace(access, {
      productId: url.searchParams.get("productId"),
      mode: url.searchParams.get("mode") ?? undefined,
      requestedQty: url.searchParams.get("requestedQty") ?? undefined,
      sampleUnits: url.searchParams.get("sampleUnits") ?? undefined,
      overridePct: url.searchParams.get("overridePct") ?? undefined,
      // The sheet's header sentence is built server-side, so the language has to arrive with the
      // request — otherwise an English screen offers an Arabic-titled file.
      lang: url.searchParams.get("lang") ?? undefined,
    });
    if (!workspace.plan) {
      // In the language the download was asked for, like every other message this module shows.
      const strings = productionPlanningStrings(coerceProductionPlanningLanguage(url.searchParams.get("lang")));
      return NextResponse.json({ message: strings.errors.noProductToPlan }, { status: 400 });
    }
    await assertExportRateLimit({
      actor: access.loginId ?? access.hrId,
      request,
      scope: "export:production-planning:workbook",
    });

    const { buffer, stats } = await buildProductionPlanningWorkbook(workspace, {
      actorName: access.loginId ?? access.hrId ?? null,
      lang: url.searchParams.get("lang") ?? undefined,
    });
    return new NextResponse(buffer as unknown as BodyInit, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="${productionPlanningWorkbookFilename(workspace.plan)}"`,
        "Content-Type": PRODUCTION_PLANNING_WORKBOOK_MEDIA_TYPE,
        "X-Phoenix-Materials": String(stats.materials),
      },
    });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { message: error.message },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    return productionPlanningErrorResponse(error, "Could not build the workbook.");
  }
}
