import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { checkSearchConsoleIndex } from "@/lib/observability/search-console-index-watch";
import {
  notifySearchConsoleIndex,
  searchConsoleVerdictNeedsAlert,
} from "@/lib/observability/search-console-index-watch-alert";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Up to 40 inspections, four at a time, each cut at 15 seconds, after a 30-second sign-in.
export const maxDuration = 300;

const JOB_SLUG = "phoenix-search-console-index-watch";

/**
 * Weekly, Sunday 09:41 Cairo: is every open job on the satopharma.com careers page on Google (owner,
 * 2026-12-15). The verdicts and what each does are in src/lib/observability/search-console-index-watch.ts.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success on a run
 * that returned having seen nothing. Not set up pings success with that detail (dormant, not broken);
 * a refusal by Search Console pings fail. `?dryRun=1` reads Google and reports, with no alert and no ping.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/search-console-index-watch");
  if (denied) return denied;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const verdict = await checkSearchConsoleIndex();
    if (dryRun) return NextResponse.json({ dryRun: true, success: true, ...verdict });

    const alert = await notifySearchConsoleIndex(verdict);
    // A missing page nobody was told about is not a clean run of this job.
    const alertLost = searchConsoleVerdictNeedsAlert(verdict) && alert.skipped;
    await pingDeadMansSwitch(
      JOB_SLUG,
      verdict.outcome === "fail" || alertLost ? "fail" : "success",
      alertLost ? `The notice did not go out (${alert.reason}). ${verdict.detail}` : verdict.detail,
    );
    return NextResponse.json({ alert, success: true, ...verdict });
  } catch (error) {
    logError("Search Console index watch failed", {
      error,
      labels: { event: "cron_failed", job: "search-console-index-watch" },
    });
    await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "watch_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
