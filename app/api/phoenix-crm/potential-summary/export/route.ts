import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { notFoundError } from "@/lib/http/api-errors";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { listedCustomers, NOT_VISITED_TEXT, rangeLabel, rangeView, rangeViewText, readRangeListChoice, readRangeQuery, readRangeSummaryChoice } from "@/lib/phoenix-crm/potential-ranges-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { leftOutSight, loadPotentialRangeCustomers, loadPotentialRangeFile } from "@/lib/phoenix-crm/server/potential-ranges";
import { buildRangeCustomersWorkbook, buildRangeSummaryWorkbook } from "@/lib/phoenix-crm/server/potential-ranges-workbook";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// GET = the Potential summary as an Excel file (owner, 27 Dec 2026: "build 1 and 2"). An address with a range is the list
// of customers behind that figure; one without is the summary at the step the reader is on. Both are written from the
// screens' own loaders, which refuse anybody the CEO did not name and give a reader his own territories alone. The rate
// limit runs before the load, and the taking of the file is recorded, because it names reps.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:phoenix-crm:potential-summary" });

    const viewer = await resolvePhoenixCrmViewer(access);
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const query = readRangeQuery(params);
    const names = loadPeopleNames([viewer.hrId]).then((held) => nameOf(held, viewer.hrId));
    names.catch(() => undefined);
    const generated = new Date().toISOString();

    let buffer: Buffer;
    let taken: string;
    if (query.range) {
      const page = await loadPotentialRangeCustomers(viewer, query);
      if (!page) throw notFoundError("There is nothing to download here. Go back and open the list again.");
      const choice = readRangeListChoice(params);
      buffer = await buildRangeCustomersWorkbook(page, choice, leftOutSight(viewer), await names, generated);
      taken = `${listedCustomers(page, choice).length} customers of ${page.who.name}, ${page.product ?? "every product"}, ${rangeLabel(page.range)} Rx${choice.notVisited ? `, ${NOT_VISITED_TEXT.toLowerCase()}` : ""}`;
    } else {
      const file = await loadPotentialRangeFile(viewer, readRangeSummaryChoice(params));
      buffer = await buildRangeSummaryWorkbook(file, await names, generated);
      taken = `the summary, ${rangeViewText(rangeView(file.page, file.choice))}, ${file.customers.length} customers`;
    }

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: null,
      entityType: "phoenix_crm_potential_summary_export",
      summary: `Exported the Potential summary (${taken})`,
    });

    return new NextResponse(buffer as unknown as ArrayBuffer, {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="potential-summary-${viewer.cairoToday}.xlsx"`,
        "content-type": XLSX,
      },
      status: 200,
    });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { error: "rate_limited", message: error.message },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    return phoenixCrmFailure(error, "Could not build the Potential summary file.");
  }
}
