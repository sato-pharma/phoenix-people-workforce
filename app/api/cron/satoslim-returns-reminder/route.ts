import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { sendSatoslimReturnsReminder } from "@/lib/satoslim-orders/returns-reminder";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Satoslim returns reminder — 11:00 Cairo every day, to Ahmed Amin, copied to the Finance and Admin Manager
 * (owner, 22 Dec 2026): if there are returns, upload them to Phoenix today. One email a day by the idempotency key
 * satoslim-returns-reminder:<date>. See src/lib/satoslim-orders/returns-reminder.ts.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-returns-reminder");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-returns-reminder", () => sendSatoslimReturnsReminder());
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim returns reminder failed", { labels: { event: "cron_failed", job: "satoslim-returns-reminder" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Satoslim returns reminder failed.") }, { status: 500 });
  }
}

export const POST = GET;
