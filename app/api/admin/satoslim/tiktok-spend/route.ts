import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canSeeSatoslimAdSpend } from "@/lib/satoslim-orders/access";
import { tiktokReportSavedWords } from "@/lib/satoslim-orders/tiktok/report-shape";
import { saveTikTokReportFile, tiktokConnection, TIKTOK_REPORT_MAX_BYTES } from "@/lib/satoslim-orders/tiktok/spend";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Loads a report exported in TikTok Ads Manager: what each campaign spent each day. Multipart { file (.xlsx or .csv),
 * pounds? }. The Super Admin only, and only while Phoenix does not read the TikTok ad account itself: after that a file
 * would put the account's own days over TikTok's hours.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    if (!canSeeSatoslimAdSpend(access.role)) {
      return NextResponse.json({ success: false, error: "Only the Super Admin may load what the TikTok ads cost." }, { status: 403 });
    }
    if (tiktokConnection()) {
      return NextResponse.json({ success: false, error: "Phoenix reads the TikTok ad account itself now, so no file is needed." }, { status: 409 });
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ success: false, error: "Choose the TikTok report first." }, { status: 400 });
    if (file.size > TIKTOK_REPORT_MAX_BYTES) return NextResponse.json({ success: false, error: "The file is larger than 5 MB." }, { status: 413 });
    if (!/\.(xlsx|csv)$/i.test(file.name)) return NextResponse.json({ success: false, error: "Load an Excel (.xlsx) or CSV file." }, { status: 400 });

    const saved = await saveTikTokReportFile({ bytes: Buffer.from(await file.arrayBuffer()), fileName: file.name, pounds: form.get("pounds") === "yes" });
    if (!saved.ok) return NextResponse.json({ success: false, error: saved.reason }, { status: 422 });
    const { report } = saved;
    await writeAuditLog({
      actorLoginId: access.loginId ?? access.hrId ?? null,
      entityType: "satoslim_tiktok_spend_upload",
      entityId: null,
      newValues: { campaigns: report.campaigns, fileName: file.name, from: report.from, spend: report.spend, to: report.to },
      summary: `Loaded what the Satoslim TikTok ads cost from ${report.from} to ${report.to}, from ${file.name}.`,
    });
    return NextResponse.json({ success: true, message: tiktokReportSavedWords(report) });
  } catch (error) {
    logError("Satoslim TikTok report upload failed", { labels: { event: "satoslim_tiktok_report_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The TikTok report could not be loaded.") }, { status: 500 });
  }
}
