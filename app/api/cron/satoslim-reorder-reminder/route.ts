import { NextResponse } from "next/server";

import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { withDeadMansSwitch } from "@/lib/observability/dead-mans-switch";
import { logError } from "@/lib/observability/log";
import { sendSatoslimEarlierMessages, sendSatoslimReorderReminders } from "@/lib/satoslim-orders/whatsapp/reorder";
import { assertCronAuthorized } from "@/lib/security/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Satoslim reorder reminder (owner, 31 Dec 2026): one paid WhatsApp to a buyer shortly before the boxes run out. Every
 * hour at :52 from 10:52 to 20:52 Cairo. Then the message to earlier buyers (1 Jan 2027), which takes what the reminder left
 * of the same daily cap. With both switches off, which is how they ship, a run reads one row and sends nothing. See src/lib/satoslim-orders/whatsapp/reorder.ts.
 */
export async function GET(request: Request) {
  const denied = assertCronAuthorized(request, "cron/satoslim-reorder-reminder");
  if (denied) return denied;
  try {
    const result = await withDeadMansSwitch("phoenix-satoslim-reorder-reminder", async () => ({
      ...(await sendSatoslimReorderReminders()),
      earlier: await sendSatoslimEarlierMessages(),
    }));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("Satoslim reorder reminders failed", { labels: { event: "cron_failed", job: "satoslim-reorder-reminder" }, error });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "The Satoslim reorder reminders failed.") }, { status: 500 });
  }
}

export const POST = GET;
