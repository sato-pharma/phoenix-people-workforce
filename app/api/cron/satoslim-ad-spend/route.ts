import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runSatoslimAdSpend } from "@/lib/satoslim-orders/meta/ad-spend";
import { runSatoslimTikTokSpend } from "@/lib/satoslim-orders/tiktok/spend";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Satoslim's ads — the hourly read of what each Meta campaign spent (owner, 22 Dec 2026), READ-ONLY, for the cost of each
 * confirmed order on the Satoslim dashboard. From 11:00 Cairo it also tells the Super Admin, by Telegram, of a campaign
 * that costs far more than usual for each confirmed order, and of an ad account Meta has not answered for in a day. Never
 * email. See src/lib/satoslim-orders/meta/ad-spend.ts.
 *
 * With no META_MARKETING_ACCESS_TOKEN the run answers { ran: false, reason: "not connected" } and reads nothing.
 * A Meta failure is recorded and shown, not an error: the heartbeat goes red only when Phoenix's own database fails.
 *
 * The same run reads what each TikTok campaign spent (owner, 23 Dec 2026), READ-ONLY, once the server holds
 * TIKTOK_MARKETING_ACCESS_TOKEN and TIKTOK_ADVERTISER_IDS: src/lib/satoslim-orders/tiktok/spend.ts. The two run apart, so
 * one's trouble never costs the other its read.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-ad-spend");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-ad-spend", async () => {
      const [meta, tiktok] = await Promise.allSettled([runSatoslimAdSpend(), runSatoslimTikTokSpend()]);
      if (meta.status === "rejected") throw meta.reason;
      if (tiktok.status === "rejected") throw tiktok.reason;
      return { ...meta.value, tiktok: tiktok.value };
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim ad spend read failed", { labels: { event: "cron_failed", job: "satoslim-ad-spend" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Satoslim ad spend read failed.") }, { status: 500 });
  }
}

export const POST = GET;
