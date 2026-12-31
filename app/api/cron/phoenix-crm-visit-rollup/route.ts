import { NextResponse } from "next/server";

import { afterResponse } from "@/lib/http/after-response";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError, logInfo } from "@/lib/observability/log";
import { runCommentReadingFire } from "@/lib/phoenix-crm/server/comment-reading";
import { runIntegrityRejudge } from "@/lib/phoenix-crm/server/location-integrity";
import { runHeldSignboardRecheck } from "@/lib/phoenix-crm/server/signboard-holds";
import { runSignWinsSweep } from "@/lib/phoenix-crm/server/sign-wins";
import { runPhoenixCrmVisitRollup } from "@/lib/phoenix-crm/server/visit-rollup";
import { VISIT_ROLLUP_JOB_SLUG } from "@/lib/phoenix-crm/visit-rollup-rules";
import { runCommentSafetyScan } from "@/lib/report-it/comment-finds";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/phoenix-crm-visit-rollup");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch(VISIT_ROLLUP_JOB_SLUG, () => runPhoenixCrmVisitRollup());
    // The hourly re-read of places the door held on their signboard (owner, 2026-10-17: "Hold; re-read;
    // else you decide"). It rides this hourly fire rather than a cron of its own, and runs AFTER the
    // reply: it can take most of a minute, and neither the scheduler's timeout nor the roll-up's
    // dead-man's switch is ever made to wait on it. Its failure is logged and never fails the roll-up.
    await afterResponse("phoenix_crm_held_signboard_recheck", async () => {
      const recheck = await runHeldSignboardRecheck();
      logInfo("Phoenix CRM held signboards re-read", {
        labels: { event: "phoenix_crm_held_signboard_recheck" },
        context: { ...recheck },
      });
    });
    // The sign wins (owner, 23 Nov 2026; sign-wins-rules.ts): a place only Google held whose sign names
    // the customer is approved by the system. The door does it at the save; this hourly pass meets the
    // ones the door left for a reason that has since gone. Same terms: after the reply, never failing the roll-up.
    await afterResponse("phoenix_crm_sign_wins_sweep", async () => {
      const sweep = await runSignWinsSweep();
      logInfo("Phoenix CRM sign-wins sweep", {
        labels: { event: "phoenix_crm_sign_wins_sweep" },
        context: { ...sweep },
      });
    });
    // The hourly read of new visit comments (owner, 2026-11-03: "build 3"), on the same terms: after the
    // reply, no cron of its own, and its failure is logged and never fails the roll-up.
    await afterResponse("phoenix_crm_comment_reading", async () => {
      const reading = await runCommentReadingFire();
      logInfo("Phoenix CRM visit comments read", {
        labels: { event: "phoenix_crm_comment_reading" },
        context: { ...reading },
      });
    });
    // The side effects reps write in their comments, for the Report It desk (owner, 31 Dec 2026), on the same
    // terms: after the reply, and never failing the roll-up. Plain rules, no model.
    await afterResponse("report_it_comment_scan", async () => {
      const scan = await runCommentSafetyScan();
      logInfo("Report It visit comments read", {
        labels: { event: "report_it_comment_scan" },
        context: { ...scan },
      });
    });
    // The captures whose location check could not read its whole history (owner, 23 Dec 2026: "the stored
    // queue version"), judged again on the same terms: after the reply, and never failing the roll-up.
    await afterResponse("phoenix_crm_integrity_rejudge", async () => {
      const rejudge = await runIntegrityRejudge();
      logInfo("Phoenix CRM waiting captures judged again", {
        labels: { event: "phoenix_crm_integrity_rejudge" },
        context: { ...rejudge },
      });
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Phoenix CRM visit rollup failed", {
      error,
      labels: { event: "cron_failed", job: "phoenix-crm-visit-rollup" },
    });
    return NextResponse.json(
      { success: false, error: clientSafeErrorMessage(error, "Phoenix CRM visit rollup failed.") },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
