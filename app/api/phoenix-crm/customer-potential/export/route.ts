import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { readPotentialQuery } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { periodOf, periodText } from "@/lib/phoenix-crm/potential-progress-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { buildPotentialBoardWorkbook } from "@/lib/phoenix-crm/server/customer-potential-workbook";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadPotentialWorkbook } from "@/lib/phoenix-crm/server/potential-dashboard";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// GET = the Customer potential board as one workbook (owner, 13 Dec 2026): a sheet per line, a column per product,
// and a sheet of pharmacies with their customers' potentials added up. Built from the SAME loader as the screen, so
// the file never holds a customer the screen would not show this reader; the loader refuses anybody the owner did
// not name. Everything chosen on the screen arrives in the address and the file follows it (27 Dec 2026). The rate
// limit runs before the load, and the taking of the file is recorded, because it names reps.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:phoenix-crm:customer-potential" });

    const viewer = await resolvePhoenixCrmViewer(access);
    const query = readPotentialQuery(Object.fromEntries(new URL(request.url).searchParams));
    const view = await loadPotentialWorkbook(viewer, query);
    const period = periodOf(query, viewer.cairoToday);
    const names = await loadPeopleNames([viewer.hrId]);
    const buffer = await buildPotentialBoardWorkbook(view, nameOf(names, viewer.hrId), new Date().toISOString(), { period, today: viewer.cairoToday });

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: null,
      entityType: "phoenix_crm_customer_potential_export",
      summary: `Exported the Customer potential board (${view.customers.length} customers, ${view.pharmacies.length} pharmacies; daily progress ${period ? periodText(period) : "since the start"}; ${view.scopeText} Chosen: ${view.chosenText})`,
    });

    return new NextResponse(buffer as unknown as ArrayBuffer, {
      headers: {
        "cache-control": "no-store",
        "content-disposition": `attachment; filename="customer-potential-${viewer.cairoToday}.xlsx"`,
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
    return phoenixCrmFailure(error, "Could not build the customer potential workbook.");
  }
}
