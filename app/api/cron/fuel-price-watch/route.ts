import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { checkFuelPrice } from "@/lib/outstation/fuel-price-watch";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const JOB_SLUG = "phoenix-fuel-price-watch";

/**
 * Daily, 09:13 Cairo: what petrol costs today, and one notice to the Super Admin when it changes (owner,
 * 2026-12-23). The rules are in src/lib/outstation/fuel-price-watch.ts. It never changes a per-km rate.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success for a run that
 * read no price. `?dryRun=1` reads and answers, with nothing stored, nobody told and no ping.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/fuel-price-watch");
  if (denied) return denied;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const check = await checkFuelPrice({ dryRun });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, check.outcome, check.detail);
    return NextResponse.json({ dryRun, success: true, ...check });
  } catch (error) {
    logError("Fuel price watch failed", { error, labels: { event: "cron_failed", job: "fuel-price-watch" } });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "watch_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
