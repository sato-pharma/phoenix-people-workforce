import { NextResponse } from "next/server";

import { judgeEvidenceCopy, runEvidenceOffsiteCopy } from "@/lib/offsite-copy/evidence-offsite-copy";
import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { refuseOnPageServer } from "@/lib/platform/worker-only-route";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_SLUG = "phoenix-evidence-offsite-copy";

/**
 * Hourly, on the worker: copy the evidence files Cloudflare R2 does not hold yet (owner, 14 Dec 2026).
 * What it copies and why it never deletes: src/lib/offsite-copy/evidence-offsite-copy.ts.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success on a run
 * that copied nothing because R2 is not set up. `?dryRun=1` lists both sides, copies nothing, pings nothing.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/evidence-offsite-copy");
  if (denied) return denied;
  const wrongProcess = refuseOnPageServer("cron/evidence-offsite-copy");
  if (wrongProcess) return wrongProcess;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const read = await runEvidenceOffsiteCopy({ dryRun });
    const verdict = judgeEvidenceCopy(read, Date.now());
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, verdict.outcome, verdict.detail);
    const failed = read.kind === "ran" ? read.failed.length : 0;
    return NextResponse.json({ dryRun, failed, success: verdict.outcome === "success", ...verdict });
  } catch (error) {
    logError("Evidence off-site copy failed", { error, labels: { event: "cron_failed", job: "evidence-offsite-copy" } });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "copy_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
