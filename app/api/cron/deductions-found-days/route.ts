import { NextResponse } from "next/server";

import { FOUND_DAYS_JOB_SLUG, refreshFoundDays } from "@/lib/daily-deductions/found-days.ts";
import { cairoTodayIso } from "@/lib/daily-deductions/range.ts";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Every morning at 08:33 Cairo: runs the Daily Deductions module's six checks over the days no published salary covers yet
// and keeps what they found, so Fino can tell a person which days HR has not decided on. Reads, writes its own table
// only, charges nothing and tells nobody. cron-job.org cuts the request at 30 s; the server finishes the work and the
// dead-man's switch is the witness (docs/observability.md).
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/deductions-found-days");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch(FOUND_DAYS_JOB_SLUG, async () => {
      const run = await refreshFoundDays({ todayIso: cairoTodayIso() });
      // A check that failed keeps its last result; the run is still red, so somebody looks at why.
      if (run.failed.length) throw new Error(run.failed.join(" | "));
      return run;
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("The morning run of the deduction checks failed", { error, labels: { event: "cron_failed", job: "deductions-found-days" } });
    return NextResponse.json({ error: clientSafeErrorMessage(error, "The deduction checks failed."), success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
