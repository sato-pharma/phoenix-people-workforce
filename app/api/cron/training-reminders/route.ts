import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { runTrainingReminders } from "@/lib/training-courses/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * The training reminders, 10:00, 14:00 and 18:00 Cairo every day (owner, 27 Dec 2026): opens the course for new joiners, and
 * reminds whoever has not finished it: weekly, daily in the last week, three times a day in the last three days. Only the
 * 10:00 run speaks on an ordinary day. One send a person a run, by its key. See src/lib/training-courses/run.ts.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/training-reminders");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-training-reminders", () => runTrainingReminders());
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("The training reminders failed", { error, labels: { event: "cron_failed", job: "training-reminders" } });
    return NextResponse.json({ error: clientSafeErrorMessage(error, "The training reminders failed."), success: false }, { status: 500 });
  }
}

export const POST = GET;
