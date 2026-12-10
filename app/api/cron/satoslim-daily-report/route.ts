import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { sendSatoslimDailyReport, sendSatoslimPeriodReport } from "@/lib/satoslim-orders/daily-report";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Satoslim daily email — 08:30 Cairo, yesterday's online orders and returns with the month so far, to the
 * CEO, copied to the Finance and Admin Manager, the Marketing Manager, Ahmed Amin and the HR Manager (owner, 6 and
 * 10 Dec 2026). One email a day:
 * the send carries the idempotency key satoslim-daily-report:<date>. See src/lib/satoslim-orders/daily-report.ts.
 * The same run sends the weekly email on a Saturday and the monthly one on the 1st (owner, 10 Dec 2026), each once by
 * its own key; one failing never stops the others, and any failure still fails the run so the job monitor turns red.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-daily-report");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-daily-report", async () => {
      const now = new Date();
      const settled = await Promise.allSettled([
        sendSatoslimDailyReport(now),
        sendSatoslimPeriodReport("weekly", now),
        sendSatoslimPeriodReport("monthly", now),
      ]);
      const failed = settled.filter((s): s is PromiseRejectedResult => s.status === "rejected");
      if (failed.length > 0) throw failed[0].reason;
      const [daily, weekly, monthly] = settled.map((s) => (s as PromiseFulfilledResult<unknown>).value);
      return { daily, weekly, monthly };
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim daily report failed", { labels: { event: "cron_failed", job: "satoslim-daily-report" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Satoslim daily report failed.") }, { status: 500 });
  }
}

export const POST = GET;
