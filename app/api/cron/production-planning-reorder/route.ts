import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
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
 * failure in either is caught on its own so one cannot silence the other: until 24 Dec 2026 a failed
 * reorder sweep answered 500 before the expiry sweep was ever asked, and that morning it was not.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/production-planning-reorder");
  if (denied) return denied;

  let reorder: Awaited<ReturnType<typeof runProductionPlanningReorderSweep>> | { error: string };
  try {
    reorder = await withDeadMansSwitch("phoenix-production-planning-reorder", () => runProductionPlanningReorderSweep());
  } catch (error) {
    logError("Production planner reorder sweep failed", {
      labels: { event: "cron_failed", job: "production-planning-reorder" },
      error,
    });
    reorder = { error: clientSafeErrorMessage(error, "Production planner reorder sweep failed.") };
  }

  // Asked whatever the reorder sweep came to. An expiry failure is reported and never a 500: the
  // reorder email may already have gone, and a 500 is what a scheduler tries again.
  let expiry: Awaited<ReturnType<typeof runProductionPlanningExpirySweep>> | { error: string };
  try {
    expiry = await runProductionPlanningExpirySweep();
  } catch (error) {
    logError("Production planner expiry sweep failed", {
      labels: { event: "cron_partial_failed", job: "production-planning-reorder" },
      error,
    });
    expiry = { error: clientSafeErrorMessage(error, "Production planner expiry sweep failed.") };
  }

  if ("error" in reorder) {
    return NextResponse.json({ error: "production_planning_reorder_failed", expiry, message: reorder.error }, { status: 500 });
  }
  return NextResponse.json({
    success: true,
    alarms: reorder.alarms,
    dryRun: reorder.dryRun,
    emailQueued: reorder.emailQueued,
    emailSent: reorder.emailSent,
    emailSkippedReason: reorder.emailSkippedReason,
    evaluatedOn: reorder.evaluatedOn,
    recorded: reorder.recorded,
    skipped: reorder.skipped,
    warnings: reorder.warnings,
    expiry,
  });
}

export async function POST(request: Request) {
  return GET(request);
}
