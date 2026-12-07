import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runSatoslimMetaHealthCheck } from "@/lib/satoslim-orders/meta/health";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Satoslim on Meta — the hourly "Meta account health" check (owner, 7 Dec 2026).
 *
 * Reads, READ-ONLY, what Meta says about Satoslim's three ad accounts (status and disable reason), the ads Meta holds
 * as rejected with Meta's own feedback, and the follower counts of the page and the Instagram account; keeps the
 * reading for the Satoslim dashboard; and tells the Super Admin by Telegram only when something CHANGED. Never email.
 * See src/lib/satoslim-orders/meta/health.ts.
 *
 * With no META_MARKETING_ACCESS_TOKEN the run answers { ran: false, reason: "not connected" } and reads nothing.
 * A Meta failure is a reading, not an error: the heartbeat goes red only when Phoenix's own database fails.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-meta-health");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-meta-health", () => runSatoslimMetaHealthCheck());
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim Meta health check failed", { labels: { event: "cron_failed", job: "satoslim-meta-health" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Satoslim Meta health check failed.") }, { status: 500 });
  }
}

export const POST = GET;
