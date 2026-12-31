import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { checkLookalikeDomains } from "@/lib/security/lookalike-watch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_SLUG = "phoenix-lookalike-domains";

/**
 * Weekly, Sunday 09:29 Cairo: has anybody registered a web address spelled almost like satopharma.com (owner,
 * 2026-12-26), and when does satopharma.com itself run out. The rules are in src/lib/security/lookalike-watch.ts
 * and company-address.ts.
 *
 * The switch is pinged directly, never through withDeadMansSwitch, which would report success for a week the
 * name services did not answer. `?dryRun=1` reads and answers, with nothing stored, nobody told and no ping.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/lookalike-domains");
  if (denied) return denied;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const check = await checkLookalikeDomains({ dryRun });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, check.outcome, check.detail);
    return NextResponse.json({ dryRun, success: true, ...check });
  } catch (error) {
    logError("Lookalike address watch failed", { error, labels: { event: "cron_failed", job: "lookalike-domains" } });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "watch_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
