// Recruitment — sending interview feedback to a rejected candidate (owner, 2026-12-28).
//
// ONE PERSON, ONE PRESS. Nothing here runs by itself, there is no list and no batch, and the standing
// rule holds: a rejection notice is never sent automatically. Phoenix prepares the message for the
// interview somebody opened, and that person sends it.
//
//   * E-MAIL is sent from Phoenix, in the SATO letter, and the history says `sent` or `failed`.
//   * WHATSAPP opens the chat with the message written; the person presses Send there, so the history
//     says `opened`, never `sent`.
//
// THE GATE: the calendar's owners alone — the Super Admin, HR Operations and Talent Acquisition (owner,
// 2026-12-28: "not automated, HR or Talent Acquisition manual press and send"). Editor access to the
// calendar, which books and invites, does not send this.

import { createHash } from "node:crypto";

import { systemEmail } from "@/config/system-settings";
import { recordManualEmailSendAudit } from "@/lib/email/email-composer-service";
import type { SendPhoenixEmailResult } from "@/lib/email/send-phoenix-email";
import { hrIdForStorage } from "@/lib/hr-id";
import { isQueuedForRetry, sendDurableEmail } from "@/lib/notifications/durable-email";
import { emailNotificationsEnabled } from "@/lib/notifications/email";
import { recruitmentDb } from "@/lib/recruitment/db";
import {
  getInterviewBooking,
  loadPeople,
  personName,
  maySendInterviewFeedback,
  type InterviewCalendarCaller,
} from "@/lib/recruitment/interview-calendar";
import type { InterviewBooking } from "@/lib/recruitment/interview-calendar-types";
import {
  buildInterviewFeedbackMessage,
  INTERVIEW_FEEDBACK_KIND,
  interviewFeedbackTemplateFor,
  isInterviewFeedbackTemplate,
  isInterviewFeedbackTitle,
  lastInterviewFeedback,
  type InterviewFeedbackLogEntry,
  type InterviewFeedbackMessage,
  type InterviewFeedbackPlan,
} from "@/lib/recruitment/interview-feedback";
import { renderInterviewFeedbackEmail } from "@/lib/recruitment/interview-feedback-email";
import { INTERVIEW_FEEDBACK_TABLE, loadInterviewFeedbackRows } from "@/lib/recruitment/interview-feedback-log";
import type { InvitationChannel } from "@/lib/recruitment/interview-invitation";
import { candidateContact } from "@/lib/recruitment/interview-invitations";
import { satoEmailFrom } from "@/lib/sato-email/service";

const NOT_FOR_THIS_ONE = "Feedback is for a candidate who came to the interview and was not selected. This one is not, so nothing was sent.";

async function loadLog(booking: InterviewBooking): Promise<InterviewFeedbackLogEntry[]> {
  const ref = { candidate_id: booking.candidateId, id: booking.id, starts_at: booking.startsAt };
  const rows = (await loadInterviewFeedbackRows([ref])).get(booking.id) ?? [];
  const people = await loadPeople(rows.map((row) => row.sent_by_hr_id));
  return rows.map((row) => ({
    channel: row.channel as InvitationChannel,
    createdAt: row.created_at,
    destination: row.destination,
    detail: row.detail,
    id: row.id,
    sentByName: personName(people, row.sent_by_hr_id),
    status: row.status as InterviewFeedbackLogEntry["status"],
  }));
}

async function prepare(caller: InterviewCalendarCaller, bookingId: string): Promise<{ booking: InterviewBooking; plan: InterviewFeedbackPlan }> {
  const booking = await getInterviewBooking(caller, bookingId);
  if (!maySendInterviewFeedback(caller)) throw new Error("Forbidden: only HR and Talent Acquisition send interview feedback.");
  // The booking carries `feedback` only for a rejected candidate who came (interviewFeedbackProblem).
  if (!booking.feedback) throw new Error(NOT_FOR_THIS_ONE);
  const { contact, dial } = await candidateContact(booking);
  return {
    booking,
    plan: {
      bookingId: booking.id,
      email: contact.email,
      candidateName: booking.candidateName,
      log: await loadLog(booking),
      template: interviewFeedbackTemplateFor(booking.jobTitle ?? booking.candidateJobTitle),
      whatsappDial: dial,
      whatsappDisplay: contact.whatsappDisplay,
      whatsappSource: contact.whatsappSource,
    },
  };
}

/** What the feedback window shows: the ready message's facts, who can be reached, and what went before. */
export async function getInterviewFeedbackPlan(caller: InterviewCalendarCaller, bookingId: string): Promise<InterviewFeedbackPlan> {
  return (await prepare(caller, bookingId)).plan;
}

async function writeLog(
  caller: InterviewCalendarCaller,
  bookingId: string,
  entry: { channel: InvitationChannel; status: "sent" | "opened" | "failed"; destination: string | null; detail: string | null },
): Promise<void> {
  const { error } = await recruitmentDb().from(INTERVIEW_FEEDBACK_TABLE).insert({
    booking_id: bookingId,
    channel: entry.channel,
    destination: entry.destination,
    detail: entry.detail,
    kind: INTERVIEW_FEEDBACK_KIND,
    recipient: "candidate",
    sent_by_hr_id: hrIdForStorage(caller.access.hrId),
    status: entry.status,
  });
  // The message has already gone (or been opened); a failed history line must not read as a failed
  // send, which the person would answer by sending it again.
  if (error) console.error("interview_feedback_log_failed", error.message);
}

export type InterviewFeedbackRequest = { title: unknown; template: unknown; withPraise: unknown; again?: unknown };

function messageFor(plan: InterviewFeedbackPlan, input: InterviewFeedbackRequest): InterviewFeedbackMessage {
  if (!isInterviewFeedbackTitle(input.title)) throw new Error("Choose the title.");
  if (!isInterviewFeedbackTemplate(input.template)) throw new Error("Choose the template.");
  if (typeof input.withPraise !== "boolean") throw new Error("Say whether to keep the praise.");
  // A second one goes only when the sender said so after being shown the first: two people can have
  // the same interview open.
  if (input.again !== true && lastInterviewFeedback(plan.log)) {
    throw new Error("Feedback already went to this candidate. Close this and open it again to see when.");
  }
  return buildInterviewFeedbackMessage({ candidateName: plan.candidateName, template: input.template, title: input.title, withPraise: input.withPraise });
}

/** The person opened the WhatsApp chat. Phoenix cannot know it was sent, so "opened" is all it says. */
export async function recordInterviewFeedbackWhatsApp(
  caller: InterviewCalendarCaller,
  bookingId: string,
  input: InterviewFeedbackRequest,
): Promise<InterviewFeedbackLogEntry[]> {
  const { booking, plan } = await prepare(caller, bookingId);
  if (!plan.whatsappDisplay) throw new Error(`${booking.candidateName} has no WhatsApp number on file.`);
  messageFor(plan, input);
  await writeLog(caller, bookingId, { channel: "whatsapp", destination: plan.whatsappDisplay, detail: null, status: "opened" });
  return loadLog(booking);
}

/** E-mail the feedback from Phoenix and write down what the mail provider answered. */
export async function emailInterviewFeedback(
  caller: InterviewCalendarCaller,
  bookingId: string,
  input: InterviewFeedbackRequest,
): Promise<{ status: "sent" | "failed"; message: string; log: InterviewFeedbackLogEntry[] }> {
  const { booking, plan } = await prepare(caller, bookingId);
  const to = plan.email;
  if (!to) throw new Error(`${booking.candidateName} has no e-mail address on file.`);
  const message = messageFor(plan, input);
  const rendered = renderInterviewFeedbackEmail(message);

  const failed = async (detail: string, words: string) => {
    await writeLog(caller, bookingId, { channel: "email", destination: to, detail, status: "failed" });
    return { log: await loadLog(booking), message: words, status: "failed" as const };
  };
  if (!emailNotificationsEnabled()) {
    return failed("E-mail sending is switched off in Phoenix.", "E-mail sending is switched off in Phoenix, so nothing was sent.");
  }

  // A one-minute bucket: a double press is one e-mail.
  const minute = Math.floor(Date.now() / 60_000);
  const idempotencyKey = `interview-feedback-${createHash("sha256").update(`${bookingId}|${to.toLowerCase()}|${minute}`).digest("hex").slice(0, 40)}`;
  let outcome: SendPhoenixEmailResult;
  try {
    outcome = await sendDurableEmail(
      {
        input: {
          externalRecipients: [to],
          from: satoEmailFrom(systemEmail.satoComposerFromEmail),
          html: rendered.html,
          idempotencyKey,
          replyTo: systemEmail.satoComposerReplyToEmail,
          subject: message.subject,
          text: rendered.text,
          to: [to],
        },
        sender: "phoenix",
      },
      {
        dedupeKey: `recruitment:interview_feedback:${bookingId}:${idempotencyKey}`,
        // If the provider fails now, the outbox sends it a few minutes later — after reading that the
        // candidate is still rejected — and writes the "sent" line itself.
        followUp: { bookingId, destination: to, kind: "interview_feedback", sentByHrId: hrIdForStorage(caller.access.hrId) ?? null },
        supersedeKey: `interview_feedback:${bookingId}:${to.toLowerCase()}`,
      },
    );
  } catch (error) {
    const detail = (error instanceof Error ? error.message : String(error)).slice(0, 300);
    return failed(
      detail,
      isQueuedForRetry(error)
        ? `The e-mail could not be sent yet: ${detail}. Phoenix will send it again by itself in a few minutes.`
        : `The e-mail could not be sent: ${detail}`,
    );
  }
  if ("skipped" in outcome && outcome.skipped) {
    return failed(
      outcome.reason,
      isQueuedForRetry(outcome.reason)
        ? `The e-mail was not sent yet: ${outcome.reason}. Phoenix will send it again by itself in a few minutes.`
        : `The e-mail was not sent: ${outcome.reason}`,
    );
  }

  await writeLog(caller, bookingId, { channel: "email", destination: to, detail: null, status: "sent" });
  await recordManualEmailSendAudit({
    actor: caller.access.loginId ?? caller.access.hrId ?? null,
    bcc: [],
    cc: [],
    clientRequestId: idempotencyKey,
    externalJustification: "Interview feedback sent from the Interview Calendar",
    externalRecipients: [to],
    providerMessageId: "id" in outcome ? outcome.id ?? null : null,
    status: "sent",
    subject: message.subject,
    templateKey: "interview_feedback",
    to: [to],
  }).catch((auditError) => console.error("interview_feedback_audit_failed", auditError));
  return { log: await loadLog(booking), message: `E-mail sent to ${to}.`, status: "sent" };
}
