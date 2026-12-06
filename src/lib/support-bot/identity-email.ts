// Phoenix Support — the identity code, by email.
//
// A person who writes to the Phoenix Support bot from a Telegram account the desk does not know yet proves
// who they are with six digits sent to their OWN WORK ADDRESS. The bot makes the code, keeps it and checks
// it; this file only posts it. It is the one email Phoenix Support sends (docs/phoenix-support.md).
//
// WHO: the work address handed in, and nobody else. It must be the address the employee directory holds
// for that HR id, or nothing is sent: the Recipient Assurance Guard, given a known address that belongs to
// somebody else, would ADD the person's own address beside it, and a code is never sent to two people.
// No subject employee is named anywhere in the send, because a named subject copies that person's direct
// manager (email.ts enrichRecipientsWithManagerCc) and a credential is never copied. `recipientHrId`
// still reaches the guard, the last check before the provider. The address is deliberately NOT declared
// as a candidate address: that declaration is what lets an address outside the directory through.
// HOW: email only, through createSystemNotification like every other notice. The code is a credential
// (`credentialEmail: "support_identity_code"`): sealed while it waits in the outbox, removed from the
// stored copies, never mirrored to anybody's Telegram, and it rides in `metrics` alone, so the title,
// the message, the event key and the metadata kept on notification_events hold no digit of it.
// MODULE: `support_identity`, not `support_requests`. That one is a subject-employee module (system.ts,
// employeeSubjectWorkflowModules) whose emails must name a subject, and its two bot notices are pinned
// never-email (operator-watch-channel-guard.ts). This module's policy row is email-only and bypasses
// quiet hours: a code that lives for minutes is dead after an hour's hold, and a held email is kept
// whole in notification_deliveries.
// TEMPLATE: `support_identity_code`, its own key. The pin below is vetoed like every account-access key
// (migratedTemplateKeyForNotification); the send is routed by isSupportIdentityCodeNotification, which
// reads the credential stamp. The digits reach the body through {{detailsTable}} and nothing else.

import { EMAIL_TEMPLATE_KEYS } from "@/lib/email-templates/service";
import { pickDeliverableEmail } from "@/lib/email/email-safety";
import { resolveAssuranceDirectory } from "@/lib/email/recipient-assurance";
import { outboxDedupeDigest } from "@/lib/notifications/credential-seal";
import { createSystemNotification } from "@/lib/notifications/system";
import { logError, logWarning } from "@/lib/observability/log";
import { supportLoggable, supportLoggableText } from "@/lib/support-bot/loggable";

/** The label the six digits travel under. The template renders it through {{detailsTable}}. */
export const SUPPORT_IDENTITY_CODE_METRIC_LABEL = "Your code";
export const SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT = "Your Phoenix Support code";

const SIX_DIGITS = /^\d{6}$/;
const ONE_ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** The email's one paragraph. Pure, so the wording is tested without a database. */
export function supportIdentityCodeEmailSummary(minutes: number): string {
  const lifetime = minutes === 1 ? "1 minute" : `${minutes} minutes`;
  return `You asked Phoenix Support on Telegram to confirm who you are. Send this code to the Phoenix Support bot. It works for ${lifetime} and only once.`;
}

type CleanIdentityCodeInput = { code: string; hrId: string; minutes: number; workEmail: string };

/** The input as it may be sent, or the reason it may not. Pure. */
export function cleanSupportIdentityCodeInput(input: { code: string; hrId: string; minutes: number; workEmail: string }):
  | { ok: true; value: CleanIdentityCodeInput }
  | { ok: false; reason: "code_not_six_digits" | "hr_id_missing" | "minutes_not_positive" | "work_email_not_deliverable" } {
  const code = String(input?.code ?? "").trim();
  if (!SIX_DIGITS.test(code)) return { ok: false, reason: "code_not_six_digits" };
  const hrId = String(input?.hrId ?? "").trim().toUpperCase();
  if (!hrId) return { ok: false, reason: "hr_id_missing" };
  const minutes = Math.floor(Number(input?.minutes));
  if (!Number.isFinite(minutes) || minutes < 1) return { ok: false, reason: "minutes_not_positive" };
  const workEmail = pickDeliverableEmail(input?.workEmail)?.toLowerCase() ?? "";
  if (!workEmail || !ONE_ADDRESS.test(workEmail)) return { ok: false, reason: "work_email_not_deliverable" };
  return { ok: true, value: { code, hrId, minutes, workEmail } };
}

/**
 * Emails the six-digit identity code to the person's work address. True when the notification system accepted it. Never throws.
 *
 * "Accepted" means the email was handed to the mail provider in this call. It answers false when the
 * input is not sendable, when the address is not the one the employee directory holds for that HR id,
 * when the email was refused or skipped, and when it was only queued for a later retry: a code that
 * lives for minutes is no use in a queue. One code is emailed once: a second call with the same code
 * for the same person sends nothing and answers false, so a fresh send needs a fresh code.
 */
export async function sendSupportIdentityCodeEmail(input: { code: string; hrId: string; minutes: number; workEmail: string }): Promise<boolean> {
  try {
    const clean = cleanSupportIdentityCodeInput(input);
    if (!clean.ok) {
      logWarning("Phoenix Support identity code was not emailed: the input cannot be sent", {
        labels: { event: "support_identity_code_email_refused", reason: clean.reason },
      });
      return false;
    }
    const { code, hrId, minutes, workEmail } = clean.value;
    // The same directory the Recipient Assurance Guard reads (cached, so this costs no second query).
    const directory = await resolveAssuranceDirectory();
    if (!directory.some((entry) => entry.hrId === hrId && entry.email === workEmail)) {
      logWarning("Phoenix Support identity code was not emailed: the address is not this person's work address", {
        labels: { event: "support_identity_code_email_refused", hr_id: hrId, reason: "work_email_not_this_persons" },
      });
      return false;
    }
    const result = await createSystemNotification({
      actorId: "system",
      channels: ["email"],
      email: {
        credentialEmail: "support_identity_code",
        metrics: [{ label: SUPPORT_IDENTITY_CODE_METRIC_LABEL, value: code }],
        notificationType: "password_reset",
        recipientMode: "candidate",
        recipients: [workEmail],
        subject: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
        summary: supportIdentityCodeEmailSummary(minutes),
        templateKey: EMAIL_TEMPLATE_KEYS.SUPPORT_IDENTITY_CODE,
        title: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
        tone: "neutral",
      },
      eventType: "support_identity_code_created",
      message: "Phoenix Support emailed a one-time code to your work address, so you can confirm who you are on Telegram.",
      metadata: {
        // Keyed with PHOENIX_AUTH_SECRET: a plain hash of six digits is the six digits, a million
        // guesses re-derive it, and this key is stored on notification_events as it stands.
        idempotencyKey: `support-identity-code:${hrId}:${outboxDedupeDigest(`support-identity-code:${hrId}:${code}`, "support_identity_code")}`,
        purpose: "support_identity_code",
      },
      module: "support_identity",
      priority: "high",
      recipientHrId: hrId,
      title: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
    });
    const emailed = result.deliveries.some((delivery) => delivery.channel === "email" && delivery.status === "sent" && !delivery.queuedForRetry);
    if (!emailed) {
      const email = result.deliveries.find((delivery) => delivery.channel === "email");
      logWarning("Phoenix Support identity code was not emailed", {
        labels: {
          event: "support_identity_code_email_not_sent",
          hr_id: hrId,
          queued_for_retry: Boolean(email?.queuedForRetry),
          status: email?.status ?? "no_email_delivery",
        },
        // The provider's own words can quote the address it refused.
        context: { reason: supportLoggableText(String(email?.reason ?? email?.error ?? "")) || null },
      });
    }
    return emailed;
  } catch (error) {
    logError("Phoenix Support identity code email failed", {
      labels: { event: "support_identity_code_email_failed" },
      error: supportLoggable(error),
    });
    return false;
  }
}
