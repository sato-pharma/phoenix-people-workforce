import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { answerNowThenFinish } from "@/lib/http/answer-now";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { resolveRobotSweepConfig, runRobotSweepPass } from "@/lib/mailbox-offboarding/robot/sweep-hook";
import { createTurbifyConsoleDriver } from "@/lib/mailbox-offboarding/robot/turbify-console";
import { defaultJoinerSweepDeps } from "@/lib/new-hire-mailbox/robot/sweep-deps";
import { mailboxRobotsRunFailure } from "@/lib/new-hire-mailbox/robot/robots-run-verdict";
import { runJoinerSweepPass } from "@/lib/new-hire-mailbox/robot/sweep-hook";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError, logInfo } from "@/lib/observability/log";
import { claimJobLease, newJobLeaseHolderId, type JobLeaseRpcClient } from "@/lib/platform/job-lease";
import { refuseUnlessRobot } from "@/lib/platform/worker-only-route";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { runMailboxWatchPass, shareConsoleSession } from "@/lib/turbify/mailbox-watch-pass";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The heartbeat this job reports to, declared in JOB_SCHEDULES since the job was armed — see below. */
const JOB_SLUG = "phoenix-mailbox-robots";
const JOB = "cron/mailbox-robots";
/** One run at a time across every replica, held for at most an hour if a run dies holding it. */
const LEASE_KEY = "mailbox-robots";
const LEASE_TTL_SECONDS = 3600;

/**
 * The two Turbify mailbox robots — the leaver revocation robot and the joiner provisioning robot —
 * on the ROBOT SERVICE, `phoenix-workforce-robot` (audit REC-075).
 *
 * Until the robot service existed they rode the daily mailbox-offboarding sweep on the website, so a
 * Chromium opened beside the pages employees were using. Once PHOENIX_ROBOT_SERVICE_URL is set on the
 * website that sweep skips them, and this route runs them instead, on its own cron-job.org job at
 * 08:20 Cairo — five minutes after the sweep has brought the leavers' register up to date.
 *
 * In this order: the cron bearer; 503 `wrong_process` anywhere but the robot service (so a scheduler
 * pointed at the website or the worker can never open a robot browser there); then a 202 at once,
 * because the scheduler hangs up at 30 seconds and a live robot pass takes minutes. Then a job lease,
 * so a re-fire or a second replica never drives the same mailboxes twice, then the two passes. Each
 * pass is off by default and dry-run by default once enabled, and never throws (sweep-hook.ts) — so
 * the heartbeat reads each pass's REPORT, and a pass that could not run, refused the whole run or
 * failed a mailbox turns it red (`mailboxRobotsRunFailure`). The sweep-hook files' "must not turn
 * that switch red" is about the LEAVER SWEEP's switch; this heartbeat belongs to the robots alone.
 *
 * Between them, on one shared sign-in, the mailbox watch reads the whole mailbox list and
 * posts it to the website, which tells the Super Admin about a current employee who has none, and once a
 * week which leavers' mailboxes are due for deletion (24 Dec 2026). Nothing here deletes a mailbox. The
 * watch only reads, so it runs live even while that robot is on a dry run.
 *
 * The heartbeat `phoenix-mailbox-robots` has been declared in JOB_SCHEDULES since 14 Nov 2026, the
 * change that armed this job. It was left out until then on purpose: a declared job that cannot
 * report is paged as stranded, and this one could not report before the service existed.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, JOB);
  if (denied) return denied;
  const wrongProcess = refuseUnlessRobot(JOB);
  if (wrongProcess) return wrongProcess;
  return answerNowThenFinish(request, JOB_SLUG, () => runRobots());
}

async function runRobots(): Promise<Response> {
  const holder = newJobLeaseHolderId();
  const client = () => getSupabaseAdmin() as unknown as JobLeaseRpcClient;
  try {
    const lease = await claimJobLease(client(), { holder, jobKey: LEASE_KEY, ttlSeconds: LEASE_TTL_SECONDS });
    if (!lease.held) {
      // Another run is still driving the mailboxes. Not a failure of this job, so no heartbeat:
      // the run that holds the lease reports.
      logInfo("Mailbox robots skipped — another run holds the lease", {
        labels: { event: "mailbox_robots_lease_held_elsewhere", job: "mailbox-robots" },
      });
      return NextResponse.json({ ran: false, reason: "held_elsewhere", success: true });
    }
    try {
      const { robot, watch } = await runOnOneSignIn();
      const joiner = await runJoinerSweepPass(defaultJoinerSweepDeps());
      // 🔴 THE PASSES NEVER THROW, SO THEIR REPORTS ARE THE ONLY PLACE A FAILURE SHOWS. Until 4 Dec
      // 2026 this pinged "success" unconditionally, and the heartbeat read green on all 23 mornings
      // the new-hire robot could not sign in to Turbify (robots-run-verdict.ts).
      const failure = mailboxRobotsRunFailure(robot, joiner, watch);
      if (failure) {
        await pingDeadMansSwitch(JOB_SLUG, "fail", failure);
        return NextResponse.json({ failure, joiner, ran: true, robot, success: false, watch });
      }
      await pingDeadMansSwitch(JOB_SLUG, "success");
      return NextResponse.json({ joiner, ran: true, robot, success: true, watch });
    } finally {
      // Released by re-claiming for one second, so the next run is never held back by an hour-long
      // lease this finished run no longer needs. Best-effort: an unreleased lease simply expires.
      await claimJobLease(client(), { holder, jobKey: LEASE_KEY, ttlSeconds: 1 }).catch(() => undefined);
    }
  } catch (error) {
    await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    logError("Mailbox robots run failed", {
      error,
      labels: { event: "cron_failed", job: "mailbox-robots" },
    });
    const message = clientSafeErrorMessage(error, "The mailbox robots could not be run.");
    return NextResponse.json({ error: "mailbox_robots_failed", message }, { status: 500 });
  }
}

/** The leavers' robot, then the watch. The browser is closed before the new-hire robot opens its own. */
async function runOnOneSignIn() {
  const session = shareConsoleSession(createTurbifyConsoleDriver);
  try {
    const robot = await runRobotSweepPass({ createDriver: session.borrow });
    const watch = await runMailboxWatchPass({ enabled: resolveRobotSweepConfig().enabled, openConsole: session.borrow });
    return { robot, watch };
  } finally {
    await session.end();
  }
}
