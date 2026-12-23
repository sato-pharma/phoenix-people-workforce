import { NextResponse } from "next/server";

import { cairoTodayIso } from "@/lib/crm/dates";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import {
  backfillRepRanksMonth,
  backfillRepRanksPeriod,
  REP_RANKS_JOB_SLUG,
  RepRanksBackfillRefused,
  runRepRanksNightly,
} from "@/lib/rep-ranks/server/compute";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

// Phoenix Ranks, nightly at 04:17 Cairo: rebuilds every window that holds yesterday. cron-job.org
// cuts the request at 30 s; the server finishes the work and the dead-man's switch is the witness
// (docs/observability.md). `?backfill=YYYY-MM` rebuilds one past month instead, and `?backfill=YYYY-Q4`
// or `YYYY-S2` one quarter or half year — the same CRON_SECRET guard, run by hand. A period that already
// closed is final and is refused (409) unless `&force=1` is added. A `backfill` value in none of those
// shapes is refused (400) and runs nothing.
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/rep-ranks");
  if (denied) return denied;
  const params = new URL(request.url).searchParams;
  const backfill = params.get("backfill");
  const force = params.get("force") === "1";
  try {
    const todayIso = cairoTodayIso();
    if (backfill && MONTH.test(backfill)) {
      const result = await backfillRepRanksMonth({ month: backfill, todayIso, force });
      return NextResponse.json({ success: true, backfill, ...result });
    }
    if (backfill) {
      const result = await backfillRepRanksPeriod({ key: backfill, todayIso, force });
      if (result) return NextResponse.json({ success: true, backfill, ...result });
      // A value that names no period runs nothing: falling through here ran the nightly rebuild and
      // answered success, so a mistyped repair looked done.
      return NextResponse.json(
        { success: false, error: "backfill must be YYYY-MM, YYYY-Q1 to YYYY-Q4, or YYYY-S1 or YYYY-S2." },
        { status: 400 },
      );
    }
    const result = await withDeadMansSwitch(REP_RANKS_JOB_SLUG, () => runRepRanksNightly({ todayIso }));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof RepRanksBackfillRefused) {
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    }
    logError("Phoenix Ranks nightly run failed", {
      error,
      labels: { event: "cron_failed", job: "rep-ranks" },
    });
    return NextResponse.json(
      { success: false, error: clientSafeErrorMessage(error, "Phoenix Ranks run failed.") },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
