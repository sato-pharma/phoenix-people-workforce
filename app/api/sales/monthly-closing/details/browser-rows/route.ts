import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import {
  CLOSING_DETAILS_BROWSER_COLUMNS,
  type ClosingDetailsBrowserRowsPayload,
  projectClosingDetailRow,
} from "@/lib/export/closing-details-browser-rows";
import { assertExportRateLimit } from "@/lib/http/assert-export-rate-limit";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isApiRateLimitError } from "@/lib/security/api-rate-limit";
import { loadDistributorNameIndex, nameClosingDetailDistributors } from "@/lib/sales/closing-details-distributor-names";
import { canOpenClosingDetailsPage } from "@/lib/sales/closing-details-page-access";
import { gateClosingDetailsPeriod } from "@/lib/sales/closing-details-publication-gate";
import { withoutMaskedSourceRows } from "@/lib/sales/closing-source-mask";
import { loadMonthlyClosingDetails } from "@/lib/sales/monthly-closing-details";
import { listMonthlyClosingLines, listMonthlyClosingPeriods } from "@/lib/sales/monthly-distributor-import";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Monthly Closing → Details → "Filter in browser": every row of one line and month, for the browser
// to load into DuckDB-WASM and filter there without a round trip per filter.
//
// 🔒 THE ROWS ARE THE DETAILS TAB'S OWN — NOT A NEW COMPUTATION. Same chain as
// /api/sales/monthly-closing/details, minus the paging: the publication gate, then
// loadMonthlyClosingDetails (the closing engine's row loader: scope, the confidential lock, the
// store split and Main Stores, every figure priced and resolved there), then the distributor names,
// then the source mask on the way out. Nothing here filters, sums or prices; projectClosingDetailRow
// only lays the fields out in a fixed order. The browser may filter and sort them and nothing else
// (src/lib/export/browser-filter.ts), so every figure it shows equals the one the closing produced.
//
// It is a download of the whole month, so it asks what the Details tab's Export XLSX asks —
// sales:export and the export rate limit — and it is open only to the readers of the page that
// carries the panel (canOpenClosingDetailsPage: Super Admin, CEO, SFE Manager, Finance Manager).

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "export");
    if (!canOpenClosingDetailsPage(access.role)) {
      return NextResponse.json({ success: false, error: "Forbidden." }, { status: 403 });
    }
    await assertExportRateLimit({ actor: access.loginId ?? access.hrId, request, scope: "export:sales:monthly-closing-browser-rows" });

    const { searchParams } = new URL(request.url);
    const [availableLines, availablePeriods] = await Promise.all([
      listMonthlyClosingLines(),
      listMonthlyClosingPeriods(),
    ]);
    const requestedLine = searchParams.get("line");
    const requestedPeriod = searchParams.get("period");
    // A line or month the closing does not offer is REFUSED, never traded for another: the loader
    // falls back to the first one silently, which would load a different month under this label.
    if (!requestedLine || !availableLines.includes(requestedLine)) {
      return NextResponse.json({ success: false, error: "Pick a line the closing offers." }, { status: 400 });
    }
    if (!requestedPeriod || !availablePeriods.includes(requestedPeriod)) {
      return NextResponse.json({ success: false, error: "Pick a month the closing offers." }, { status: 400 });
    }

    const gate = await gateClosingDetailsPeriod({
      access,
      line: requestedLine,
      requestedPeriod,
      availableLines,
      includeConfidential: false,
    });
    if (gate.kind === "refused") {
      return NextResponse.json({ success: false, error: gate.error }, { status: 403 });
    }

    const [details, distributorNames] = await Promise.all([
      loadMonthlyClosingDetails({
        access,
        line: requestedLine,
        period: gate.kind === "published" ? gate.period : requestedPeriod,
        availableLines,
        availablePeriods: gate.kind === "published" ? gate.publishedPeriods : availablePeriods,
        includeConfidential: false,
        unpaged: true,
      }),
      loadDistributorNameIndex(),
    ]);

    if (details.outOfScope) {
      return NextResponse.json({ success: false, error: "Forbidden: this line is outside your access." }, { status: 403 });
    }
    if (!details.line || !details.period) {
      return NextResponse.json({ success: false, error: "No validated Monthly Closing data for this month." }, { status: 404 });
    }

    // Names go on AFTER the loader returns, exactly as the Details route does; the mask stays as the
    // guard on the way out, so no reader who may not see a masked source ever receives its rows.
    const named = nameClosingDetailDistributors(details, distributorNames, access);
    const rows = withoutMaskedSourceRows(named.rows, access);

    const payload: ClosingDetailsBrowserRowsPayload = {
      line: details.line,
      period: details.period,
      columns: CLOSING_DETAILS_BROWSER_COLUMNS,
      rows: rows.map(projectClosingDetailRow),
    };
    return NextResponse.json({ success: true, data: payload }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { success: false, error: "Too many downloads in a minute. Wait a moment and load again." },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    if (isForbiddenError(error)) {
      return NextResponse.json(
        { success: false, error: clientSafeErrorMessage(error, "Forbidden.") },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { success: false, error: clientSafeErrorMessage(error, "Failed to load the Monthly Closing rows.") },
      { status: 500 },
    );
  }
}
