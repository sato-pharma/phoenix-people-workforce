import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runBothPlannerAlarms } from "@/lib/production-planning/alarm-email";
import { runProductionPlanningExpirySweep } from "@/lib/production-planning/expiry-sweep";
import { runProductionPlanningReorderSweep } from "@/lib/production-planning/reorder-sweep";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * The Ivyronc reorder alarm — every morning, the materials whose cover has fallen to about one run.
 *
 * It exists because the imported material takes about six months to arrive and the owner said
 * plainly that he would otherwise forget. It reads the same engine the planner screen reads, so the
 * email cannot disagree with the page.
 *
 * SILENT UNTIL HE ARMS IT. Four independent switches, each fail-safe on its own, and none of them a
 * default: `alarm_enabled`, `alarm_dry_run`, the template's `is_active` (it ships inactive) and
 * `EMAIL_NOTIFICATIONS_ENABLED`. Merging this route is what starts the clock on the SWEEP, not on
 * the sending — the sending is the owner's click in the module's Settings tab.
 *
 * A disabled pass answers `skipped: "disabled"` rather than `alarms: 0`, because "0 sent" and
 * "switched off" were indistinguishable during a 13-day outbox freeze. A dry-run pass writes the
 * rows a real pass would and sends nothing.
 *
 * 06:10 Cairo, a minute nothing else in the account uses, so a red execution here is unambiguous
 * about which job produced it — and early enough that the answer is waiting before the office opens.
 *
 * ── TWO sweeps on one schedule since Guamusin ───────────────────────────────────────────────────
 *
 * The EXPIRY sweep runs here too, with its own independent pair of arming flags. It is not a second
 * cron-job.org job because adding one is the owner's own click in a console, and this pass already
 * happens; the two verdicts also belong together — "order more of this" and "use THIS batch first"
 * are different answers about the same morning's stock. Each reports separately below, and a
 * failure in either is caught on its own so one cannot silence the other.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/production-planning-reorder");
  if (denied) return denied;
  // Both always run: on 24 Dec 2026 a reorder email the provider did not answer took the expiry
  // sweep with it.
  const run = await runBothPlannerAlarms({
    expiry: () => runProductionPlanningExpirySweep(),
    reorder: () =>
      withDeadMansSwitch("phoenix-production-planning-reorder", () => runProductionPlanningReorderSweep()),
  });

  let expiry: Awaited<ReturnType<typeof runProductionPlanningExpirySweep>> | { error: string };
  if (run.expiry.ok) {
    expiry = run.expiry.result;
  } else {
    // Reported, never a 500: the reorder email may already have gone out.
    logError("Production planner expiry sweep failed", {
      labels: { event: "cron_partial_failed", job: "production-planning-reorder" },
      error: run.expiry.error,
    });
    expiry = { error: clientSafeErrorMessage(run.expiry.error, "Production planner expiry sweep failed.") };
  }

  if (!run.reorder.ok) {
    logError("Production planner reorder sweep failed", {
      labels: { event: "cron_failed", job: "production-planning-reorder" },
      error: run.reorder.error,
    });
    const message = clientSafeErrorMessage(run.reorder.error, "Production planner reorder sweep failed.");
    return NextResponse.json({ error: "production_planning_reorder_failed", expiry, message }, { status: 500 });
  }

  const result = run.reorder.result;
  return NextResponse.json({
    success: true,
    alarms: result.alarms,
    dryRun: result.dryRun,
    emailSent: result.emailSent,
    emailSkippedReason: result.emailSkippedReason,
    evaluatedOn: result.evaluatedOn,
    recorded: result.recorded,
    skipped: result.skipped,
    warnings: result.warnings,
    expiry,
  });
}

export async function POST(request: Request) {
  return GET(request);
}
