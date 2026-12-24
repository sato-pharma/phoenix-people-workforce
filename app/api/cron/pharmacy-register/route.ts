import { NextResponse } from "next/server";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { pingDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runPharmacyRegister } from "@/lib/pharmacy-register/server/register-run";
import { refuseOnPageServer } from "@/lib/platform/worker-only-route";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_SLUG = "phoenix-pharmacy-register";

/**
 * 03:17 Cairo, nightly, on the worker (owner, 24 Dec 2026: "auto generate a code for it"). A pharmacy new to a second
 * distributor gets its Sato code, a new code joins its pharmacy, and the pairs Phoenix is not certain of are put on the
 * Pharmacy Master's list. It reads about 110,000 rows and compares them for some 15 seconds, which the page server must
 * never carry.
 *
 * It tells nobody and writes only the pharmacy register. `?dryRun=1` counts and writes nothing.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/pharmacy-register");
  if (denied) return denied;
  const wrongProcess = refuseOnPageServer("cron/pharmacy-register");
  if (wrongProcess) return wrongProcess;
  const dryRun = new URL(request.url).searchParams.get("dryRun") === "1";
  try {
    const result = await runPharmacyRegister({ dryRun });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "success", result.detail);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Pharmacy register run failed", { error, labels: { event: "cron_failed", job: "pharmacy-register" } });
    if (!dryRun) await pingDeadMansSwitch(JOB_SLUG, "fail", describeThrown(error));
    return NextResponse.json({ error: "pharmacy_register_failed", success: false }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
