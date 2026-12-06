import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { SUPPORT_DIGEST_JOB_SLUG, runSupportDigest } from "@/lib/support-bot/digest";
import { supportLoggable } from "@/lib/support-bot/loggable";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Phoenix Support's digest (owner, 6 Dec 2026), every hour on :51. Each fire asks Cairo's clock which hour
 * it is: at the hours the Super Admin set (10:00 and 16:00 until changed) it repeats the chats still
 * waiting for an answer; at the hour the night ends it lists what arrived while nothing was sent; at
 * every other hour it does nothing. Each recipient hears it in their own chat with the Phoenix Support
 * bot, else on the bell, the notification bot and the phone. Never email.
 *
 * Safe to fire twice: an hour is answered once (`digest_state`), and the notification key is per hour per
 * recipient. `?dryRun=1` reports what would be sent and sends nothing.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/phoenix-support-digest");
  if (denied) return denied;
  try {
    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const result = await withDeadMansSwitch(SUPPORT_DIGEST_JOB_SLUG, () => runSupportDigest({ dryRun }));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("The Phoenix Support digest failed", {
      error: supportLoggable(error),
      labels: { event: "cron_failed", job: SUPPORT_DIGEST_JOB_SLUG },
    });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Phoenix Support digest failed.", { report: false }) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
