import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { SUPPORT_WATCH_JOB_SLUG, runSupportWatch } from "@/lib/support-bot/watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Phoenix Support's watch (owner, 6 Dec 2026 — Phase 3), four times an hour. Each fire looks at the app's
 * error table for a screen that is failing for several different people and, when one is, PROPOSES an
 * outage notice to the Super Admin — nothing reaches an employee without his tap. Each fire also offers
 * again the replies Telegram did not take, for an hour after each was first sent (owner, 8 Dec 2026:
 * "make Phoenix Support send a lost reply again later"; resend.ts), and the messages the bot started itself
 * that Telegram did not take ("make Phoenix Support send its own lost messages again too";
 * resend-outreach.ts). The first fire of each
 * Cairo hour also reminds people of a request returned to them a day ago and sends a new joiner their
 * next guide page (09:00 to 17:00, never on a Friday), and on its day sends the weekly report.
 *
 * Safe to fire twice: an hour's work is claimed once (`watch_state`), and every message the bot starts,
 * and every lost reply it offers again, is claimed before it is sent. `?dryRun=1` reports what would be done and sends nothing.
 * A part that failed makes the whole fire fail, so the dead man's switch sees it.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/phoenix-support-watch");
  if (denied) return denied;
  try {
    const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
    const result = await withDeadMansSwitch(SUPPORT_WATCH_JOB_SLUG, async () => {
      const outcome = await runSupportWatch({ dryRun });
      if (outcome.failed.length > 0) throw new Error(`The Phoenix Support watch could not finish: ${outcome.failed.join(", ")}.`);
      return outcome;
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("The Phoenix Support watch failed", {
      error: supportLoggable(error),
      labels: { event: "cron_failed", job: SUPPORT_WATCH_JOB_SLUG },
    });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Phoenix Support watch failed.", { report: false }) }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
