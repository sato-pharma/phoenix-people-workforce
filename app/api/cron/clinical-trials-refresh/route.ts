import { NextResponse } from "next/server";

import { refreshClinicalTrials } from "@/lib/clinical-trials/service";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_SLUG = "phoenix-clinical-trials-refresh";

/**
 * Weekly, Sunday 08:53 Cairo: reads ClinicalTrials.gov for every product on the Clinical Trials list (owner,
 * 2026-12-22) and stores what is running, what is new and what changed status. Tells nobody: the screen marks it.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success on a run that
 * read nothing. One product that could not be read, or a week that found no trial at all, pings fail.
 * `?dryRun=1` reads and reports, with no write and no ping.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/clinical-trials-refresh");
  if (denied) return denied;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const result = await refreshClinicalTrials({ dryRun });
    if (dryRun) return NextResponse.json({ dryRun: true, success: true, ...result });
    const healthy = result.failed.length === 0 && result.trials > 0;
    const missed = result.failed.map((item) => `${item.product} (${item.reason})`).join(", ");
    const detail = `${result.checked} products read, ${result.trials} trials, ${result.changed} changed status.${missed ? ` Not read: ${missed}.` : ""}`;
    await pingDeadMansSwitch(JOB_SLUG, healthy ? "success" : "fail", detail);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Clinical trials refresh failed", { error, labels: { event: "cron_failed", job: "clinical-trials-refresh" } });
    await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "refresh_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
