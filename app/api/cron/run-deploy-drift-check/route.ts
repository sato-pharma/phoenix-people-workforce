import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { dispatchGithubWorkflow } from "@/lib/observability/dispatch-github-workflow";
import { logError } from "@/lib/observability/log";
import { SYNTHETIC_DISPATCH_FAILURE_PREFIX } from "@/lib/observability/synthetic-dispatch-reasons";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Declared in src/lib/observability/job-schedule.ts: every 30 minutes, at :09 and :39. */
const JOB_SLUG = "phoenix-run-deploy-drift-check";

/** The workflow this route starts. Its ONE clock is this route; it carries no `schedule:` of its own. */
const WORKFLOW_FILE = "deploy-drift-check.yml";

/**
 * Start the deploy drift check on GitHub every 30 minutes, on a clock that keeps time.
 *
 * The workflow used to rely on its own `schedule:` (every 30 minutes), and GitHub started it 53 times in
 * 20 days instead of about 1,000: a median gap of 8.7 hours and a longest of 25. The GitHub watch holds
 * this check to 6 hours, so it raised "Deploy drift check overdue" over and over (last on 10 Dec 2026)
 * while every run that did start succeeded. cron-job.org fires on time, so the clock moves here, exactly
 * as the synthetic journeys' did (owner, 2026-10-14: one clock, never a second `schedule:` leg).
 *
 * The switch is pinged from the dispatch's own answer, never through withDeadMansSwitch: a refused or
 * unset dispatch answers HTTP 200 with `{ dispatched: false }`, and the wrapper would record that as a
 * success. See app/api/cron/run-synthetic-journeys/route.ts for the full reasoning.
 *
 * IF PRODUCTION IS DOWN this route cannot run, so the drift check stops with it. That is covered from
 * outside: the synthetic journeys' and the notification outbox's checks on Healthchecks.io go red the
 * same hour, and the GitHub watch reports this check overdue once production is back.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/run-deploy-drift-check");
  if (denied) return denied;
  try {
    const result = await dispatchGithubWorkflow(WORKFLOW_FILE);
    await pingDeadMansSwitch(
      JOB_SLUG,
      result.dispatched ? "success" : "fail",
      result.dispatched ? undefined : `${SYNTHETIC_DISPATCH_FAILURE_PREFIX}${result.reason}`,
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Deploy drift check dispatch failed", {
      labels: { event: "deploy_drift_dispatch_failed" },
      error,
    });
    await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ success: false, error: "dispatch_failed" }, { status: 500 });
  }
}
