import { NextResponse } from "next/server";

import { REP_DEVELOPMENT_WEEKLY_JOB_SLUG, sendRepDevelopmentWeeklyList } from "@/lib/coaching/rep-development/notify";
import { getRepDevelopmentWaitingList } from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Rep Development's weekly list (owner, 9 Dec 2026: reminders on the bell, Telegram and email), on
 * Saturday at 09:37 Cairo, the first morning of the working week. Each District Manager with a step
 * of their own waiting gets ONE notice listing those steps. The Training Manager's list of the appraisals
 * waiting for the HR / L&D signature goes out only while the appraisal is open to that seat (closed by the
 * owner on 31 Dec 2026: rollout.ts). A Medical Rep is sent nothing.
 *
 * The Settings tab in Rep Development decides whether it goes out and on which channels: the weekly
 * list switch off, or all three channels off, sends nothing. A week with nothing waiting sends
 * nothing either, which is the job working, not failing.
 *
 * Safe to fire twice: the key is per person per ISO week, so a second fire reaches only someone the
 * first one missed.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/rep-development-weekly-list");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch(REP_DEVELOPMENT_WEEKLY_JOB_SLUG, async () =>
      sendRepDevelopmentWeeklyList(await getRepDevelopmentWaitingList()),
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Rep Development weekly list failed", {
      error,
      labels: { event: "cron_failed", job: REP_DEVELOPMENT_WEEKLY_JOB_SLUG },
    });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Rep Development weekly list failed.") }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
