import { isProductionRuntime } from "@/config/system-settings";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";

import { SATOSLIM_PHARMACIST_HR_IDS, type SatoslimPharmacistWork } from "../access";

/**
 * Tells the one person a pharmacist waits for (owner, 1 Jan 2027): a question rings A-9, an invoice rings OF-0001. The bell
 * and Telegram, both (owner, the same day, in place of the phone's own alert), never email, not even when Telegram fails
 * (operator-watch-channel-guard.ts). It never says who the pharmacist is or what was written: both stay on the page.
 *
 * Production only, and it never throws: the pharmacist has been answered and the list holds the message either way. A bell
 * that could not ring is an error, which the error log sends to the Super Admin.
 */
const NOTICES = {
  invoices: {
    actionUrl: "/employee-portals/satoslim/chats",
    message: "A pharmacist sent a picture on the Satoslim number. Check the invoice, then press Checked.",
    title: "A pharmacist's invoice is waiting for you",
  },
  questions: {
    actionUrl: "/employee-portals/satoslim/comments",
    message: "A pharmacist asked something on the Satoslim number. Answer from your own WhatsApp, then press Answered.",
    title: "A pharmacist is waiting for your answer",
  },
} as const satisfies Record<SatoslimPharmacistWork, { actionUrl: string; message: string; title: string }>;

export async function ringForPharmacist(work: SatoslimPharmacistWork, wamid: string): Promise<void> {
  if (!isProductionRuntime()) return;
  try {
    const { actionUrl, message, title } = NOTICES[work];
    await createSystemNotificationForRecipients(
      { actionUrl, actorId: "satoslim-pharmacists", category: "general", channels: ["in_app", "telegram"], eventType: work === "questions" ? "satoslim_pharmacist_question" : "satoslim_pharmacist_invoice", message, metadata: { idempotencyKey: `satoslim_pharmacist_${work}:${wamid}` }, module: "satoslim", priority: "normal", title },
      [...SATOSLIM_PHARMACIST_HR_IDS[work]],
    );
  } catch (error) {
    logError("A pharmacist waits and nobody could be told", { error, labels: { event: "satoslim_pharmacists_bell_failed", work } });
  }
}
