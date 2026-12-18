import { NextResponse } from "next/server";

import { validateDirectOrderVenuesOnRecord } from "@/lib/direct-orders/venue-record-validation-service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { completeCustomersFromCrmProof } from "@/lib/marketing-requests/crm-doctor-completion";
import { runMarketingListCheck } from "@/lib/marketing-requests/crm-list-check";
import { validatePharmaciesOnRecord } from "@/lib/marketing-requests/pharmacy-on-record-service";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { assertCronAuthorized } from "@/lib/security/cron-auth";
import { refreshDistributorAddressPins } from "@/lib/venues/distributor-address-pin-service";
import { checkSearchedPlaces, refreshDistributorShopLocations, searchDistributorShops } from "@/lib/venues/distributor-shop-location-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** What the completions may spend after the list check; whoever is left waits for the next hour. */
const COMPLETION_BUDGET_MS = 45_000;
/** And what the pharmacies may spend after them, and the Direct Orders venues after those. */
const PHARMACY_BUDGET_MS = 30_000;
const VENUE_BUDGET_MS = 30_000;
/**
 * How many pharmacies nobody has placed may be asked of Google by their sheet address each hour. An answer
 * is kept, a "no" included, so the few hundred waiting are asked once each and the hour then costs nothing.
 */
const PHARMACY_PIN_LOOKUPS = 5;
const VENUE_PIN_LOOKUPS = 10;
/** And how many points near their 30th day are read again. */
const PIN_REFRESHES = 10;
/**
 * The distributor shops a rep can be offered, each hour: points read again before their 30 days are up, new and
 * changed sheet rows searched (free without a limit), and the searched places whose name is checked, inside the
 * month's own free allowance (`FREE_LOOKUPS_A_MONTH`).
 */
const SHOP_REFRESHES = 20;
const SHOP_SEARCHES = 60;
const SHOP_SUGGESTIONS = 20;
const SHOP_LISTINGS = 10;
const SHOP_BUDGET_MS = 8_000;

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
 * Then the pharmacies: one with a location and an Ibn Sina or POS code Phoenix recognises is validated,
 * and the customers waiting only for it are released (owner, 2026-12-15). After the customers, because a
 * link is released only once its customer holds his half.
 */
async function settlePharmaciesOnRecord() {
  try {
    const outcomes = await validatePharmaciesOnRecord({ maxPinLookups: PHARMACY_PIN_LOOKUPS, timeBudgetMs: PHARMACY_BUDGET_MS });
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
 * Last, the Direct Orders venues: one whose customer is already validated in Phoenix CRM or in Marketing, or
 * whose Ibn Sina or POS code and location are on file, is validated there too (owner, 2026-12-15). After the
 * pharmacies, so a location this same run gave Marketing is found here.
 */
async function settleDirectOrderVenues() {
  try {
    const outcomes = await validateDirectOrderVenuesOnRecord({ maxPinLookups: VENUE_PIN_LOOKUPS, timeBudgetMs: VENUE_BUDGET_MS });
    return {
      located: outcomes.filter((row) => row.ground === "location").length,
      validated: outcomes.filter((row) => row.ground !== "location").length,
    };
  } catch (error) {
    logError("Direct-order venues could not be validated on their record", {
      error,
      labels: { event: "cron_failed", job: "direct-order-venue-on-record" },
    });
    return null;
  }
}

/** A point read from Google may be kept 30 days: the oldest are read again, and their copies move with them. */
async function refreshPins() {
  try {
    return await refreshDistributorAddressPins({ limit: PIN_REFRESHES });
  } catch (error) {
    logError("The sheet-address points could not be read again", {
      error,
      labels: { event: "cron_failed", job: "distributor-address-pin-refresh" },
    });
    return null;
  }
}

/**
 * The Ibn Sina and Pharma Overseas pharmacies placed from their sheet row, for the list a rep chooses from on
 * Customer potential (owner, 17 Dec 2026). The old points first: one past its 30 days is no longer offered.
 */
async function placeDistributorShops() {
  try {
    const run = { parallel: 4, timeBudgetMs: SHOP_BUDGET_MS };
    const refreshed = await refreshDistributorShopLocations({ limit: SHOP_REFRESHES });
    const searched = await searchDistributorShops({ ...run, limit: SHOP_SEARCHES });
    const suggested = await checkSearchedPlaces("suggestions", { ...run, limit: SHOP_SUGGESTIONS });
    const listed = await checkSearchedPlaces("listing", { ...run, limit: SHOP_LISTINGS });
    return { listed, refreshed, searched, suggested };
  } catch (error) {
    logError("The distributor shops could not be placed", {
      error,
      labels: { event: "cron_failed", job: "distributor-shop-locations" },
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
    const directOrderVenues = await settleDirectOrderVenues();
    const pins = await refreshPins();
    const distributorShops = await placeDistributorShops();
    return NextResponse.json({ checks: result.checks, completion, customers: result.customers, directOrderVenues, distributorShops, pharmacies, pins, success: true });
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
