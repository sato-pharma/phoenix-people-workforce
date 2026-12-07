/**
 * GET /api/admin/performance-record/pdf?hrId=&from=&to= — one manager's performance record, as a PDF.
 *
 * The owner, 6 December 2026: "a separate module in the system that I choose the duration and I
 * choose the district manager or the national sales manager, and it extract the same PDF". So the
 * route does three things and no more: it reads the figures through each source screen's own function
 * (`loadPerformanceRecordInputs`), words them (`buildPerformanceRecord`, pure) and prints the paper
 * (`buildPerformanceRecordDocument`). It decides nothing about the person and writes nothing but its
 * own audit row.
 *
 * SUPER ADMIN ONLY. The permission is asserted here because the route is the security boundary; the
 * sidebar row and the page gate are only where a reader finds it.
 */

import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { todayInCairo } from "@/lib/date-only";
import { inlineLocalAssets } from "@/lib/hiring-pack/paper-artwork";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { ChromiumUnavailableError, withChromiumPage } from "@/lib/pdf/chromium";
import { buildPerformanceRecord } from "@/lib/performance-record/build";
import { PERFORMANCE_RECORD_SETTLE_SCRIPT, buildPerformanceRecordDocument } from "@/lib/performance-record/document";
import { loadPerformanceRecordInputs } from "@/lib/performance-record/load";
import { resolveRecordPeriod } from "@/lib/performance-record/period";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The reads are staged so the database is never asked for everything at once, and a whole record
// takes most of a minute before Chromium starts.
export const maxDuration = 180;

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "performance_record", "export");

    const url = new URL(request.url);
    const subjectHrId = (url.searchParams.get("hrId") ?? "").trim();
    if (!subjectHrId) {
      return NextResponse.json({ error: "bad_request", message: "Pick a manager first.", success: false }, { status: 400 });
    }
    const readOnIso = todayInCairo();
    const period = resolveRecordPeriod(url.searchParams.get("from"), url.searchParams.get("to"), readOnIso);
    if (!period.ok) {
      return NextResponse.json({ error: "bad_period", message: period.reason, success: false }, { status: 400 });
    }

    const inputs = await loadPerformanceRecordInputs({
      access,
      fromIso: period.fromIso,
      readOnIso,
      subjectHrId,
      toIso: period.toIso,
    });
    if (!inputs) {
      return NextResponse.json(
        {
          error: "not_found",
          message: "A record is written for a district manager or a national sales manager, and this person is neither.",
          success: false,
        },
        { status: 404 },
      );
    }

    const view = buildPerformanceRecord(inputs);
    // `setContent` gives the page no origin, so the chrome's `/brand/...` pictures are inlined first.
    const { html } = inlineLocalAssets(buildPerformanceRecordDocument(view));

    const pdf = await withChromiumPage(async (page) => {
      await page.setContent(html, { timeout: 30_000, waitUntil: "domcontentloaded" });
      // Chromium applies `@media screen` by default even when producing a PDF.
      await page.emulateMediaType("print");
      // The sheets are laid out again once the fonts are in: a page count measured in the fallback
      // face is the wrong one.
      await page.evaluate(PERFORMANCE_RECORD_SETTLE_SCRIPT);
      const bytes = await page.pdf({
        format: "A4",
        margin: { bottom: "0", left: "0", right: "0", top: "0" },
        preferCSSPageSize: true,
        // The frame, the band and the watermark are drawn, not typed — without this they are lost.
        printBackground: true,
        timeout: 60_000,
      });
      return Buffer.from(bytes);
    });

    await writeAuditLog({
      actorLoginId: access.loginId ?? null,
      entityId: inputs.subject.hrId,
      entityType: "performance_record_export",
      summary: `Downloaded the performance record of ${inputs.subject.name}, ${period.fromIso} to ${period.toIso}`,
    });

    return new NextResponse(pdf as unknown as BodyInit, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="performance-record.pdf"; filename*=UTF-8''${encodeURIComponent(view.fileName)}`,
        "Content-Type": "application/pdf",
      },
    });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: "forbidden", success: false }, { status: 403 });
    }
    if (error instanceof ChromiumUnavailableError) {
      return NextResponse.json(
        { error: "pdf_unavailable", message: "The PDF could not be made just now. Try again in a minute.", success: false },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: "performance_record_pdf_failed", message: clientSafeErrorMessage(error, "Unknown error"), success: false },
      { status: 500 },
    );
  }
}
