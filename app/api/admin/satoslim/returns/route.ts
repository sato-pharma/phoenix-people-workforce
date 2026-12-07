import { NextResponse } from "next/server";

import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";
import { RETURNS_UPLOAD_MAX_BYTES, saveReturnsSheet } from "@/lib/satoslim-orders/returns";
import { returnDateOf } from "@/lib/satoslim-orders/returns-sheet";
import { cairoToday } from "@/lib/satoslim-orders/summary-shape";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Loads the agency's daily Satoslim returns sheet (المرتجعات). Multipart { file (.xlsx or .csv), date? }.
 * The four Satoslim dashboard seats only (CEO, Super Admin, Finance Manager, Marketing Manager).
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    if (!canViewSatoslimDashboard(access.role, access.hrId)) {
      return NextResponse.json({ success: false, error: "Only the Satoslim dashboard's seats may load returns." }, { status: 403 });
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: "Choose the returns sheet first." }, { status: 400 });
    if (file.size > RETURNS_UPLOAD_MAX_BYTES) {
      return NextResponse.json({ success: false, error: "The sheet is larger than 5 MB." }, { status: 413 });
    }
    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      return NextResponse.json({ success: false, error: "Load an Excel (.xlsx) or CSV file." }, { status: 400 });
    }
    const pickedDate = returnDateOf(String(form.get("date") ?? ""));
    const result = await saveReturnsSheet({
      bytes: Buffer.from(await file.arrayBuffer()),
      fileName: file.name,
      defaultDate: pickedDate ?? cairoToday(),
      uploadedByHrId: access.hrId,
    });
    if (result.saved === 0) {
      return NextResponse.json(
        { success: false, error: "No order numbers were found in the sheet. It needs a column headed رقم الطلب (or Order).", skipped: result.skipped },
        { status: 422 },
      );
    }
    await writeAuditLog({
      actorLoginId: access.loginId ?? access.hrId ?? null,
      entityType: "satoslim_returns_upload",
      entityId: null,
      newValues: { fileName: file.name, saved: result.saved, matched: result.matched, skipped: result.skipped.length },
      summary: `Loaded ${result.saved} Satoslim returns from ${file.name}.`,
    });
    return NextResponse.json({
      success: true,
      saved: result.saved,
      matched: result.matched,
      orderColumn: result.orderColumn,
      skipped: result.skipped.slice(0, 20),
    });
  } catch (error) {
    logError("Satoslim returns upload failed", { labels: { event: "satoslim_returns_upload_failed" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The returns sheet could not be loaded.") }, { status: 500 });
  }
}
