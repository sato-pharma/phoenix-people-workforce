import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runSatoslimOrdersSync } from "@/lib/satoslim-orders/sync";
import { remindSilentSatoslimBuyers } from "@/lib/satoslim-orders/whatsapp/reminder";
import { startSatoslimConfirmations } from "@/lib/satoslim-orders/whatsapp/start";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Satoslim online orders — the two-minute sync from the agency's Easy Orders store (owner, 6 Dec 2026).
 *
 * Easy Orders' public API has no "list orders" call and allows 40 requests a minute, so each run reads at most
 * 30 order numbers: the new orders first, then the history backwards until it reaches order 1 (about 14 hours
 * for the 25,411 orders the store held on 6 Dec 2026). See src/lib/satoslim-orders/sync.ts.
 *
 * With no EASY_ORDERS_API_KEY the run answers { ran: false } and reads nothing.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-orders-sync");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-orders-sync", () => runSatoslimOrdersSync());
    if (!result.ran) return NextResponse.json({ success: true, ran: false, reason: result.reason });
    const { freshOrders, ...summary } = result;
    // The buyer's WhatsApp confirmation (OFF until the Super Admin switches it on). A WhatsApp failure never marks
    // the sync itself as failed: the orders are already saved.
    const whatsapp = await startSatoslimConfirmations(freshOrders).catch((error: unknown) => {
      logError("Satoslim WhatsApp confirmations failed", { labels: { event: "satoslim_whatsapp_start_failed" }, error });
      return null;
    });
    // One reminder to a buyer who never answered (its own switch, OFF by default). Never fails the sync either.
    const reminders = await remindSilentSatoslimBuyers().catch((error: unknown) => {
      logError("Satoslim WhatsApp reminders failed", { labels: { event: "satoslim_whatsapp_reminder_failed" }, error });
      return null;
    });
    return NextResponse.json({ success: true, ...summary, freshOrders: freshOrders.length, reminders, whatsapp });
  } catch (error) {
    logError("Satoslim orders sync failed", { labels: { event: "cron_failed", job: "satoslim-orders-sync" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Satoslim orders sync failed.") }, { status: 500 });
  }
}

export const POST = GET;
