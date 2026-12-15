import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { completeCustomersFromCrmProof } from "@/lib/marketing-requests/crm-doctor-completion";
import { runMarketingListCheck } from "@/lib/marketing-requests/crm-list-check";
import { validatePharmaciesOnRecord } from "@/lib/marketing-requests/pharmacy-on-record-service";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** What the completions may spend after the list check; whoever is left waits for the next hour. */
const COMPLETION_BUDGET_MS = 45_000;
/** And what the pharmacies may spend after them. */
const PHARMACY_BUDGET_MS = 30_000;

/**
 * Then the customers whose doctor is validated in Phoenix CRM take his location and photo by themselves
 * (owner, 2026-12-15). It runs after the list check and apart from it: a fault here is logged and never
 * costs the check its heartbeat.
 */
async function completeWaitingCustomers() {
  try {
    const outcomes = await completeCustomersFromCrmProof({ timeBudgetMs: COMPLETION_BUDGET_MS });
    for (const row of outcomes) {
      if (row.result !== "completed") console.info(`[marketing-crm-completion] ${row.customerCode} ${row.result}: ${row.reason}`);
    }
    return { completed: outcomes.filter((row) => row.result === "completed").length, notCompleted: outcomes.filter((row) => row.result !== "completed").length };
  } catch (error) {
    logError("Marketing customers could not be completed from Phoenix CRM", {
      error,
      labels: { event: "cron_failed", job: "marketing-crm-completion" },
    });
    return null;
  }
}

/**
 * Last, the pharmacies: one with a location and an Ibn Sina or POS code Phoenix recognises is validated,
 * and the customers waiting only for it are released (owner, 2026-12-15). After the customers, because a
 * link is released only once its customer holds his half.
 */
async function settlePharmaciesOnRecord() {
  try {
    const outcomes = await validatePharmaciesOnRecord({ timeBudgetMs: PHARMACY_BUDGET_MS });
    return {
      linksReleased: outcomes.reduce((sum, row) => sum + row.releasedLinkIds.length, 0),
      locationsFilled: outcomes.filter((row) => row.locationFrom !== null).length,
      validated: outcomes.filter((row) => row.markedValidated).length,
    };
  } catch (error) {
    logError("Marketing pharmacies could not be validated on their record", {
      error,
      labels: { event: "cron_failed", job: "marketing-pharmacy-on-record" },
    });
    return null;
  }
}

/**
 * Re-checks every validated marketing customer against the reps' Phoenix CRM lists (owner, 2026-11-03).
 *
 * Hourly because ten different paths write a rep's list, and a full pass over fewer than 120 customers
 * is cheap: this covers all ten with no hook in any of them, and a doctor who leaves a list is seen the
 * same hour. It sends nothing to anyone, writes nothing to Phoenix CRM and never blocks a request.
 *
 * cron-job.org cuts a request at 30 seconds. The work goes on after that; the heartbeat, not the
 * scheduler's colour, is the truth (docs/observability.md).
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/marketing-list-check");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-marketing-list-check", () => runMarketingListCheck());
    const completion = await completeWaitingCustomers();
    const pharmacies = await settlePharmaciesOnRecord();
    return NextResponse.json({ checks: result.checks, completion, customers: result.customers, pharmacies, success: true });
  } catch (error) {
    logError("Marketing list check failed", {
      error,
      labels: { event: "cron_failed", job: "marketing-list-check" },
    });
    const message = clientSafeErrorMessage(error, "Marketing list check failed.");
    return NextResponse.json({ error: "marketing_list_check_failed", message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
