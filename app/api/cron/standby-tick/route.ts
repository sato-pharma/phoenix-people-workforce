import { after, NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { readJobHeartbeats } from "@/lib/observability/job-heartbeat";
import { fireCronRouteOnLoopback } from "@/lib/observability/job-refire";
import { JOB_HEARTBEAT_SWEEP_SLUG } from "@/lib/observability/job-schedule";
import { logError, logWarning } from "@/lib/observability/log";
import { decideStandbyAction, STANDBY_SWEEP_PATH, STANDBY_TICK_SLUG } from "@/lib/observability/standby-scheduler";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * The standby tick, called every 10 minutes by the Cloudflare Worker in cloudflare/standby-scheduler/
 * (owner, 15 Dec 2026). It answers at once: it reads one heartbeat row, and only when the heartbeat
 * sweep is overdue (cron-job.org missed it) does it start the sweep, after the answer, on loopback.
 * The decision and why it never doubles an alert: src/lib/observability/standby-scheduler.ts.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/standby-tick");
  if (denied) return denied;
  try {
    const sweep = (await readJobHeartbeats()).find((row) => row.slug === JOB_HEARTBEAT_SWEEP_SLUG) ?? null;
    const decision = decideStandbyAction(sweep?.lastSuccessAt ?? null, Date.now());
    if (decision.action === "fire_sweep") {
      logWarning("Standby tick: the heartbeat sweep is overdue, starting it from Cloudflare", {
        error: new Error(decision.reason),
        labels: { event: "standby_fired_sweep", job: STANDBY_TICK_SLUG },
      });
      after(async () => {
        try {
          await fireCronRouteOnLoopback(STANDBY_SWEEP_PATH);
        } catch (error) {
          logError("The standby tick could not run the heartbeat sweep", {
            error,
            labels: { event: "standby_sweep_failed", job: STANDBY_TICK_SLUG },
          });
        }
      });
    }
    await pingDeadMansSwitch(STANDBY_TICK_SLUG, "success", decision.action === "fire_sweep" ? decision.reason : undefined);
    return NextResponse.json({ success: true, ...decision });
  } catch (error) {
    logError("Standby tick failed", { error, labels: { event: "cron_failed", job: "standby-tick" } });
    await pingDeadMansSwitch(STANDBY_TICK_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "standby_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
