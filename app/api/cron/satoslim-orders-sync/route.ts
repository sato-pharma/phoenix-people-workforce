import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { runSatoslimOrdersSync } from "@/lib/satoslim-orders/sync";
import { SYNC_READS_PER_RUN } from "@/lib/satoslim-orders/sync-plan";
import { flagUndeliveredSatoslimConfirmations } from "@/lib/satoslim-orders/whatsapp/delivery";
import { writeSatoslimChatsToEasyOrders } from "@/lib/satoslim-orders/whatsapp/easy-orders-writes";
import { remindSilentSatoslimBuyers } from "@/lib/satoslim-orders/whatsapp/reminder";
import { sendSatoslimToSecondPhones } from "@/lib/satoslim-orders/whatsapp/second-phone";
import { startSatoslimConfirmations } from "@/lib/satoslim-orders/whatsapp/start";
import { ungreetedRecentSatoslimOrders } from "@/lib/satoslim-orders/whatsapp/store";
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
 * Before the reads, the WhatsApp buyers' decisions and offers are written to Easy Orders (status + private notes,
 * src/lib/satoslim-orders/whatsapp/easy-orders-writes.ts), at most 12 calls; the reads get what is left of the 30.
 *
 * With no EASY_ORDERS_API_KEY the run answers { ran: false } and reads nothing.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-orders-sync");
  if (denied) return denied;
  try {
    // What the WhatsApp buyers said reaches the agency's store first. A failure here never stops the sync.
    const easyOrders = await writeSatoslimChatsToEasyOrders().catch((error: unknown) => {
      logError("Satoslim Easy Orders writes failed", { labels: { event: "satoslim_easy_orders_writes_failed" }, error });
      return null;
    });
    const readsLeft = Math.max(1, SYNC_READS_PER_RUN - (easyOrders?.ran ? easyOrders.calls : 0));
    const result = await withDeadMansSwitch("phoenix-satoslim-orders-sync", () => runSatoslimOrdersSync(readsLeft));
    if (!result.ran) return NextResponse.json({ success: true, ran: false, reason: result.reason, easyOrders });
    const { freshOrders, ...summary } = result;
    // 🔴 A new order is new to Phoenix for ONE run. If that run's WhatsApp step throws (Meta down for a minute), or the
    // sync's state does not save, the order is held and never offered again, so the buyer is never greeted. Every run
    // therefore also offers the orders of the greeting window that nobody has claimed; the claim keeps it to one
    // message an order. A failed read here costs only the retry, never this run's own new orders.
    const waiting = await ungreetedRecentSatoslimOrders(new Date()).catch((error: unknown) => {
      logError("Satoslim orders still waiting for their WhatsApp message could not be read", { labels: { event: "satoslim_whatsapp_waiting_read_failed" }, error });
      return [];
    });
    const freshIds = new Set(freshOrders.map((order) => order.easy_orders_id));
    const toGreet = [...freshOrders, ...waiting.filter((order) => !freshIds.has(order.easy_orders_id))];
    // The buyer's WhatsApp confirmation (OFF until the Super Admin switches it on). A WhatsApp failure never marks
    // the sync itself as failed: the orders are already saved.
    const whatsapp = await startSatoslimConfirmations(toGreet).catch((error: unknown) => {
      logError("Satoslim WhatsApp confirmations failed", { labels: { event: "satoslim_whatsapp_start_failed" }, error });
      return null;
    });
    // One reminder to a buyer who never answered (its own switch, OFF by default). Never fails the sync either.
    const reminders = await remindSilentSatoslimBuyers().catch((error: unknown) => {
      logError("Satoslim WhatsApp reminders failed", { labels: { event: "satoslim_whatsapp_reminder_failed" }, error });
      return null;
    });
    // 🔴 A confirmation Meta accepted and then refused (no payment method, a number off WhatsApp) is marked "Not
    // delivered" and the Super Admin is told by Telegram (whatsapp/delivery.ts). Until 19 Dec 2026 those chats read
    // "sent" and "No reply" for three days while 96 buyers got nothing. Never throws.
    const undelivered = await flagUndeliveredSatoslimConfirmations();
    // 🔴 A buyer whose first number cannot take WhatsApp is tried ONCE on the second phone they typed at checkout
    // (whatsapp/second-phone.ts, 23 Dec 2026): right after the mark, so it is before the next run writes the note
    // asking the store's team to phone them. Never fails the sync.
    const secondPhones = await sendSatoslimToSecondPhones().catch((error: unknown) => {
      logError("Satoslim second-phone confirmations failed", { labels: { event: "satoslim_whatsapp_second_phone_failed" }, error });
      return null;
    });
    return NextResponse.json({ success: true, ...summary, easyOrders, freshOrders: freshOrders.length, reminders, secondPhones, undelivered, whatsapp });
  } catch (error) {
    logError("Satoslim orders sync failed", { labels: { event: "cron_failed", job: "satoslim-orders-sync" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Satoslim orders sync failed.") }, { status: 500 });
  }
}

export const POST = GET;
