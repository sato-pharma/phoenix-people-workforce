import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { sendSatoslimDailyReport } from "@/lib/satoslim-orders/daily-report";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Satoslim daily email — 08:30 Cairo, yesterday's online orders and returns with the month so far, to the
 * CEO, copied to the Finance and Admin Manager, the Marketing Manager, Ahmed Amin and the HR Manager (owner, 6 and
 * 10 Dec 2026). One email a day:
 * the send carries the idempotency key satoslim-daily-report:<date>. See src/lib/satoslim-orders/daily-report.ts.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-daily-report");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-daily-report", () => sendSatoslimDailyReport());
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim daily report failed", { labels: { event: "cron_failed", job: "satoslim-daily-report" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Satoslim daily report failed.") }, { status: 500 });
  }
}

export const POST = GET;
