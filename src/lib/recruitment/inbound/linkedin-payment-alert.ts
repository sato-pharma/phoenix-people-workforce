/**
 * Tells the Super Admin on Telegram that a LinkedIn payment failed (owner, 24 Dec 2026: "Alert me on payments").
 * LinkedIn wrote "Your Job Views payment failed" to hr@ six times between 8 and 13 Dec 2026 and nobody was told.
 *
 * The mailbox poll calls this for LinkedIn's own mail, which it leaves out of the CV queue. When the alert cannot be
 * raised, the email is queued after all and the intake worker calls this again, with the queue's own retries.
 *
 * One alert per payment per Cairo day: on 13 Dec four of these emails came in one minute. The notice carries LinkedIn's
 * subject and no link from the email, because a sender's address can be forged. Never an email.
 */
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logWarning } from "@/lib/observability/log";
import { recruitmentDeskAlertRoles } from "@/lib/recruitment/access";
import { hrIdsForRoles } from "@/lib/recruitment/inbound/recruitment-notify";
import { cairoDateKey } from "@/lib/recruitment/inbound/whatsapp-health";

const LINKEDIN_BILLING_SENDER = "billing-noreply@linkedin.com";
const DID_NOT_GO_THROUGH = /fail|declin|unsuccessful|could(?:n.?t| not)|past due|overdue/i;

/** INBOX only: a forged one is filed as junk, and a false alarm teaches the reader to ignore the next. */
export function isLinkedInPaymentFailure(mail: { folderPath: string; from?: string | null; subject?: string | null }): boolean {
  const subject = mail.subject ?? "";
  return (
    mail.folderPath === "INBOX" &&
    mail.from?.trim().toLowerCase() === LINKEDIN_BILLING_SENDER &&
    /payment/i.test(subject) &&
    DID_NOT_GO_THROUGH.test(subject)
  );
}

/** True when the alert is on record today, raised now or earlier. False when nobody could be told. Never throws. */
export async function raiseLinkedInPaymentAlert(mail: { mailboxLabel: string; subject?: string | null }): Promise<boolean> {
  // "Reminder: Your Job Views payment failed" is the same payment.
  const subject = (mail.subject ?? "").replace(/^\s*reminder:\s*/i, "").trim();
  try {
    const recipientHrIds = await hrIdsForRoles(recruitmentDeskAlertRoles);
    if (recipientHrIds.length === 0) return false;
    const result = await createSystemNotificationForRecipients(
      {
        channels: ["in_app", "telegram"],
        eventType: "recruitment_linkedin_payment_failed",
        message: `LinkedIn wrote to ${mail.mailboxLabel}@: "${subject}". LinkedIn can stop the service until it is paid. Open LinkedIn yourself to update the card, never from a link in an email.`,
        metadata: { idempotencyKey: `linkedin-payment-failed:${subject.toLowerCase()}:${cairoDateKey(new Date())}` },
        module: "recruitment",
        priority: "high",
        title: "A LinkedIn payment failed",
      },
      recipientHrIds,
    );
    return result.eventId !== null;
  } catch (error) {
    logWarning("The LinkedIn payment alert could not be raised yet", {
      error,
      labels: { event: "linkedin_payment_alert_failed" },
    });
    return false;
  }
}
