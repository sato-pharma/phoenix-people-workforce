// Recruitment / ATS — durable inbound-CV intake worker.
//
// Drains ats_inbound_intake_queue: claim a ready row (one at a time, so only the in-flight row is
// ever 'processing'), re-materialize the bytes the enqueue step deliberately did NOT carry
// (WhatsApp: download media by id; email: re-fetch by UID), then run the existing ingestInboundCv.
// Success -> done. A thrown/transient failure -> retry with backoff, or dead-letter after
// max_attempts (with an alert), instead of the pre-queue behavior where any failure vanished.
//
// `reclaim: true` is passed to ingestInboundCv: the queue's SKIP-LOCKED claim is the single-flight
// authority here, so the event's own idempotency claim must let a retry re-run a prior failed
// attempt rather than dedupe it away.

import { logError, logWarning } from "@/lib/observability/log";
import { formatCoveringMessage } from "@/lib/recruitment/candidate-source-context";
import { clearWhatsAppMessages, sweepOldWhatsAppMessages } from "@/lib/recruitment/inbound/whatsapp-message-buffer";
import { downloadWhatsAppMedia, WhatsAppMediaTooLargeError } from "@/lib/recruitment/inbound/whatsapp-media";
import { applyPendingClassification, sweepFinishedClassifications } from "@/lib/recruitment/inbound/whatsapp-classify-session";
import { resumeInterruptedConversations } from "@/lib/recruitment/inbound/whatsapp-form-session";
import { keepScreeningFormReady } from "@/lib/recruitment/inbound/whatsapp-form-publish";
import { isScreeningFormEnabled } from "@/lib/recruitment/recruitment-settings-db";
import { askForWorkingEmail } from "@/lib/recruitment/inbound/whatsapp-email-check";
import { newerCvTakesTheChat, settleFileAfterAnsweredChat } from "@/lib/recruitment/inbound/whatsapp-answered-chat";
import { decideWhatsAppCvFollowUps } from "@/lib/recruitment/inbound/whatsapp-cv-follow-ups";
import { applyPendingExtraAnswers } from "@/lib/recruitment/inbound/whatsapp-screening-questions-session";
import {
  candidateDisplayName,
  mirrorWhatsAppEventToOwner,
} from "@/lib/recruitment/inbound/whatsapp-conversation-mirror";
import { isWhatsAppAutoReplyEnabled, sendWhatsAppCvAcknowledgement } from "@/lib/recruitment/inbound/whatsapp-reply";
import { handleUnreadableWhatsAppCv } from "@/lib/recruitment/inbound/whatsapp-unreadable-cv";
import { fetchAndParseEmailMessagesByUid } from "@/lib/recruitment/inbound/email-poller";
import { isLinkedInPaymentFailure, raiseLinkedInPaymentAlert } from "@/lib/recruitment/inbound/linkedin-payment-alert";
import { fetchCvFromUrl } from "@/lib/recruitment/inbound/cv-link";
import { metaFetchWithin } from "@/lib/recruitment/inbound/facebook-lead-graph";
import { ingestFacebookLead } from "@/lib/recruitment/inbound/facebook-lead-intake";
import { mirrorCandidateCvsToDrive } from "@/lib/recruitment/drive-cv-mirror";
import {
  candidateAlreadyFiled,
  ingestInboundCv,
  maxInboundCvBytes,
  type InboundCvIntakeResult,
} from "@/lib/recruitment/inbound/cv-intake-service";
import { notifyInboundIntakeDeadLetter } from "@/lib/recruitment/inbound/recruitment-notify";
import type { MetaFetch } from "@/lib/satoslim-orders/meta/health";
import {
  buildWhatsAppIntakeInput,
  isWhatsAppImportSender,
  parseWhatsAppImportSenders,
  type ParsedWhatsAppMessage,
} from "@/lib/recruitment/inbound/whatsapp-payload-parser";
import {
  claimNextInbound,
  markInboundDone,
  markInboundFailure,
  releaseInboundUntried,
  shouldDeadLetter,
  type EmailQueuePayload,
  type InboundQueueRow,
  type WhatsAppQueuePayload,
} from "@/lib/recruitment/inbound/intake-queue";

const DEFAULT_MAX_ITEMS_PER_RUN = 10;
/** All the time one drain may spend waiting for Meta's leads, so a slow Meta never holds up a CV. */
const FACEBOOK_BUDGET_MS = 45_000;

function maxItemsPerRun(): number {
  const raw = Number(process.env.RECRUITMENT_INBOUND_QUEUE_MAX_PER_RUN);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_MAX_ITEMS_PER_RUN;
}

// Signals ingestInboundCv came back with a non-throwing 'error' outcome (e.g. a storage upload that
// its own try/catch swallowed). Turned into a throw here so the queue treats it as retryable.
class IntakeErrorOutcome extends Error {
  constructor(channel: string) {
    super(`${channel} CV intake returned an error outcome.`);
    this.name = "IntakeErrorOutcome";
  }
}

async function processWhatsAppRow(payload: WhatsAppQueuePayload, row: InboundQueueRow): Promise<InboundCvIntakeResult> {
  // A document/image with a failed media download now THROWS -> retried, never silently recorded
  // as ignored_no_attachment (the pre-queue bug that lost CVs on a transient Meta 5xx). An
  // oversized file is different: it will never be a valid CV, so it's terminal (ignored), not a
  // retry — the size guard rejects it before the bytes are even pulled into memory.
  let downloaded: { bytes: Buffer; mimeType: string };
  try {
    downloaded = await downloadWhatsAppMedia(payload.mediaId, { maxBytes: maxInboundCvBytes() });
  } catch (error) {
    if (error instanceof WhatsAppMediaTooLargeError) {
      // Terminal, and until 2026-08-29 also SILENT in both directions: the applicant sent their CV
      // and heard nothing, and nobody was told. Tell them how to make it smaller, and page a human.
      await handleUnreadableWhatsAppCv({
        caption: payload.caption,
        cause: "too_large",
        contactName: payload.contactName,
        deliveredToPhoneNumberId: payload.deliveredToPhoneNumberId,
        filename: payload.filename,
        historical: payload.historical === true,
        importSenders: parseWhatsAppImportSenders(process.env.RECRUITMENT_WHATSAPP_IMPORT_SENDERS),
        maxBytes: maxInboundCvBytes(),
        userId: payload.userId ?? null,
        username: payload.username ?? null,
        waId: payload.from,
        wamid: payload.wamid,
      });
      return { outcome: "ignored_unsupported_attachment" };
    }
    throw error;
  }

  const message: ParsedWhatsAppMessage = {
    contactName: payload.contactName,
    deliveredToDisplayNumber: payload.deliveredToDisplayNumber,
    deliveredToPhoneNumberId: payload.deliveredToPhoneNumberId,
    document: { caption: payload.caption, filename: payload.filename, mediaId: payload.mediaId, mimeType: downloaded.mimeType },
    formResponseJson: null,
    forwarded: payload.forwarded,
    from: payload.from,
    historical: payload.historical === true,
    // A queued row is always a CV document, never a tap on a menu — interactive replies are handled
    // in the webhook and never enqueued.
    interactiveReplyId: null,
    messageType: payload.messageType,
    // Not carried on the queue payload, and nothing downstream of here reads it — the CV path takes
    // its dates from the intake event's own timestamps. Adding it to the payload would change the
    // shape of rows already queued, for a field only the video inbox needs.
    sentAt: null,
    text: null,
    // Set for a WhatsApp username sender, whose `from` is null; their identity is then read from the
    // CV (buildWhatsAppIntakeInput). Rows enqueued by an older build carry neither key.
    userId: payload.userId ?? null,
    username: payload.username ?? null,
    // A queued row is a CV by construction: a video is captured in the webhook and never enqueued,
    // so this can only be null. Stated rather than left to inference, so that a video somehow
    // reaching this function would be a visible contradiction rather than a silent CV.
    video: null,
    wamid: payload.wamid,
  };

  const importSenders = parseWhatsAppImportSenders(process.env.RECRUITMENT_WHATSAPP_IMPORT_SENDERS);
  const input = buildWhatsAppIntakeInput(
    message,
    { bytes: downloaded.bytes, fileName: payload.filename ?? "cv", mimeType: downloaded.mimeType },
    { importSenders },
  );
  if (payload.sourceContext) {
    input.rawMetadata = { ...(input.rawMetadata ?? {}), sourceContext: payload.sourceContext };
    // The same words, formatted for the extraction model rather than for the screen — this is how
    // WhatsApp answers "which job are they applying for". The caption is already filename-filtered
    // by assembleWhatsAppSourceContext, so a silent send contributes nothing instead of asking the
    // model to read a career out of "Cv.pdf".
    input.coverMessage = formatCoveringMessage({
      body: payload.sourceContext.caption,
      messages: payload.sourceContext.firstMessages,
    });
  }

  // Resolved BEFORE the ingest, not after, because intake now needs it: it is what separates a
  // member of the public answering the advert (alert a human immediately) from the owner forwarding
  // his own pile off the advertised handset (the 18:00 digest). The gates below read the same value.
  const isImport = isWhatsAppImportSender(payload.from, importSenders);
  const bulkArrival = isImport || payload.historical === true;

  const result = await ingestInboundCv({ channel: "whatsapp", ...input, bulkArrival, reclaim: true });
  if (result.outcome === "error") throw new IntakeErrorOutcome("WhatsApp");
  // An earlier attempt filed this CV and stopped. The record it made is what the rest of this goes on with.
  if (result.outcome === "ignored_duplicate") result.candidateId = await candidateAlreadyFiled("whatsapp", payload.wamid);

  // Which follow-ups this CV earns. A username sender with no phone number gets the owner's mirror and
  // nothing keyed on, or sent to, a number — see whatsapp-cv-follow-ups.ts.
  const followUps = decideWhatsAppCvFollowUps({
    hasPhone: payload.from !== null,
    historical: payload.historical === true,
    isImport,
    matchReason: result.matchReason,
    outcome: result.outcome,
  });

  // Consume the sender's buffered messages once a direct applicant's CV produced/matched a
  // candidate, so a later CV from the same number doesn't re-inherit stale context.
  if (followUps.clearBuffer && payload.from) {
    await clearWhatsAppMessages(payload.from).catch(() => {});
  }

  // The applicant can finish tapping their three answers before the CV finishes processing — the
  // conversation runs in seconds, the worker runs on a cron tick. When that happens the answers are
  // already stored against their number with no candidate to write them to, so they are applied
  // here, the moment the candidate exists. Best-effort and flag-gated.
  //
  // A username sender's conversation is keyed on their user id, exactly as the webhook opened it.
  const waId = payload.from ?? payload.userId ?? null;
  let unsettled: unknown = null;
  if (followUps.applyAnswers && waId && result.candidateId) {
    let settled = false;
    try {
      // Sent after they had answered everything: it opened no conversation, so whose it is decides.
      settled =
        payload.historical !== true &&
        (await settleFileAfterAnsweredChat({
          candidateId: result.candidateId,
          contactName: payload.contactName,
          cvWamid: payload.wamid,
          lastTry: shouldDeadLetter(row.attempts, row.max_attempts),
          phoneNumberId: payload.deliveredToPhoneNumberId,
          queuedAt: row.created_at,
          senderPhone: payload.from ? `+${payload.from}` : null,
          sentAt: payload.sentAt ?? null,
          waId,
        }));
    } catch (error) {
      unsettled = error;
    }
    if (!settled && !unsettled) {
      if (payload.historical !== true) {
        await newerCvTakesTheChat({ candidateId: result.candidateId, contactName: payload.contactName, cvWamid: payload.wamid, waId }).catch(() => {});
      }
      await applyPendingClassification({ candidateId: result.candidateId, waId }).catch(() => {});
      // Same race, for the admin-defined extra questions that can finish after the fixed six.
      await applyPendingExtraAnswers({ candidateId: result.candidateId, waId }).catch(() => {});
    }
  }

  // The address on the CV cannot receive mail: ask for a working one while they are here. Not on a retry that is
  // still settling whose file this is, and never on a history replay. Never throws.
  if (followUps.applyAnswers && waId && result.candidateId && !unsettled && payload.historical !== true) {
    await askForWorkingEmail({ candidateId: result.candidateId, phoneNumberId: payload.deliveredToPhoneNumberId, waId });
  }

  // File the CV into the owner's Google Drive, under the region/area folders that mirror the
  // recruitment shelf. Runs AFTER applyPendingClassification above, deliberately: when an applicant
  // finished their answers before the worker ran, the folder is already known and the file goes
  // straight to its real home instead of to the holding folder and then moving.
  //
  // Unlike the Telegram mirror below, this is NOT gated on a direct applicant or a new candidate.
  // The owner asked for every CV to be in the cabinet, and filing costs nobody a notification — a
  // forwarded CV and a history replay are CVs he wants filed just the same. Best-effort: it never
  // throws, and a Drive outage leaves the CV captured exactly as before.
  await mirrorCandidateCvsToDrive(result.candidateId);

  // Show the owner who just wrote in. The advertised number is moving to the Cloud API line, which
  // cannot be opened on a phone and never will be — so without this he would gain the automation
  // and lose sight of the conversation. Telegram is the replacement handset: he already carries it
  // and already gets Phoenix alerts there.
  //
  // Same gate as the acknowledgement below, for the same reasons: an import sender is a forwarder
  // and not the applicant, a match already applied, and a coexistence history replay would mirror
  // months of past CVs in one burst the moment the handset is linked.
  if (followUps.mirrorToOwner) {
    await mirrorWhatsAppEventToOwner({
      candidateName: await candidateDisplayName(result.candidateId),
      contactName: payload.contactName,
      filename: payload.filename,
      kind: "cv_received",
      note:
        [payload.sourceContext?.caption, ...(payload.sourceContext?.firstMessages ?? [])]
          .filter((line): line is string => typeof line === "string" && line.trim().length > 0)
          .join("\n") || null,
      username: payload.username ?? null,
      waId: payload.from,
    }).catch(() => {});
  }

  // Acknowledge a genuinely NEW direct applicant (flag-gated; strict no-op when off). Never on an
  // import (that's a forwarder, not the applicant), never on a match (they already applied), and
  // never on a coexistence history replay — thanking someone for a CV they sent two months ago,
  // the instant the handset is linked, would message every past applicant at once. And never to a
  // username sender with no phone number (owner decision, 15 Sep 2026).
  // Best-effort — an acknowledgement must never affect the CV that was already captured.
  if (followUps.acknowledge && isWhatsAppAutoReplyEnabled() && payload.from) {
    await sendWhatsAppCvAcknowledgement({ phoneNumberId: payload.deliveredToPhoneNumberId, toWaId: payload.from }).catch(() => {});
  }

  // The attachment arrived, was downloaded, was read — and produced no candidate. Measured on
  // production 2026-08-29: four members of the public reached this since 25 July and every one of
  // them got total silence, which is the shape the owner described as "the CV is not recognised".
  // The verdict is only reachable here, after the read, which is why this lives in the worker and
  // not beside the text-only branch in the webhook. Never throws; guards live in the handler.
  if (result.outcome === "ignored_unsupported_attachment") {
    await handleUnreadableWhatsAppCv({
      caption: payload.caption,
      cause: "not_recognised",
      contactName: payload.contactName,
      deliveredToPhoneNumberId: payload.deliveredToPhoneNumberId,
      filename: payload.filename,
      historical: payload.historical === true,
      importSenders,
      maxBytes: maxInboundCvBytes(),
      userId: payload.userId ?? null,
      username: payload.username ?? null,
      waId: payload.from,
      wamid: payload.wamid,
    });
  }

  // Last, so nothing above is lost or done twice. The row is tried again and finds its CV filed; after the last
  // try it is closed all the same, because "a CV was lost" would be untrue.
  if (unsettled) {
    if (!shouldDeadLetter(row.attempts, row.max_attempts)) throw unsettled;
    logError("A file sent after a finished WhatsApp chat could not be matched to its answers", {
      error: unsettled,
      labels: { event: "whatsapp_answered_chat_file_failed", wamid: payload.wamid },
    });
  }
  return result;
}

/** Exported, with the mailbox read as a parameter, for its test. */
export async function processEmailRow(
  payload: EmailQueuePayload,
  readMail: typeof fetchAndParseEmailMessagesByUid = fetchAndParseEmailMessagesByUid,
): Promise<InboundCvIntakeResult> {
  // One email can carry several CVs (agency/referral) — each usable attachment becomes its own
  // candidate. Empty => the message no longer exists (deleted / UIDVALIDITY changed): terminal.
  const inputs = await readMail(payload.mailboxLabel, payload.folderPath, payload.uid);
  if (inputs.length === 0) return { outcome: "ignored_no_attachment" };

  // The poll queues a failed LinkedIn payment only when it could not tell the Super Admin. Thrown, so the
  // queue tries again until he is told.
  const [{ senderIdentifier: from, subject }] = inputs;
  if (
    isLinkedInPaymentFailure({ folderPath: payload.folderPath, from, subject }) &&
    !(await raiseLinkedInPaymentAlert({ mailboxLabel: payload.mailboxLabel, subject }))
  ) {
    throw new Error("The Super Admin could not be told about a failed LinkedIn payment.");
  }

  // Each attachment has its own provider_message_id, so ingestInboundCv dedupes them independently;
  // a mid-batch failure re-queues the whole row and the already-done attachments no-op on retry.
  let last: InboundCvIntakeResult = { outcome: "ignored_no_attachment" };
  for (const input of inputs) {
    // CV-as-link (E3): no attachment, but an allowlisted share link was found in the body — fetch
    // it (size/type/redirect-guarded) and treat it as the CV.
    //
    // A FAILED fetch no longer falls through silently. It used to land as ignored_no_attachment,
    // which is the outcome a newsletter gets, so four real applicants were filed as "not an
    // application" with nothing recorded anywhere. The reason now travels with the input and the
    // event is finalized as a held-back attachment instead — see ingestInboundCv.
    let finalInput = input;
    const cvLinkUrl = (input.rawMetadata as { cvLinkUrl?: string } | undefined)?.cvLinkUrl;
    if (!input.attachment && typeof cvLinkUrl === "string") {
      const fetched = await fetchCvFromUrl(cvLinkUrl, maxInboundCvBytes());
      finalInput = fetched.ok
        ? { ...input, attachment: { bytes: fetched.bytes, fileName: fetched.fileName, mimeType: fetched.mimeType } }
        : { ...input, linkFetchFailure: fetched.reason };
    }
    // No bulkArrival: email has no forwarding-handset equivalent — a CV in the careers inbox came
    // from the applicant or an agency acting for one, so it alerts. Measured 2026-08-29 at 2-8 a
    // day over the last three weeks, the one 135-message day being a deliberate one-off backfill.
    const result = await ingestInboundCv({ channel: "email", ...finalInput, reclaim: true });
    if (result.outcome === "error") throw new IntakeErrorOutcome("Email");
    // The Drive cabinet is not WhatsApp's — the owner asked for every CV in it, and a CV that
    // arrived in the careers inbox is one. An email applicant never answers the three WhatsApp
    // questions, so unless a recruiter has filed them by hand this lands in the holding folder,
    // which is the honest place for a CV nobody has classified. Best-effort, like the WhatsApp side.
    await mirrorCandidateCvsToDrive(result.candidateId);
    last = result;
  }
  return last;
}

export type InboundDrainOutcome = {
  id: string;
  channel: string;
  status: "done" | "retry" | "dead";
  outcome?: string;
  error?: string;
};

export type InboundDrainResult = { processed: number; results: InboundDrainOutcome[] };

/**
 * Drain up to `maxItems` ready queue rows, one claim at a time. Bounded per run so the route stays
 * well under its Cloud Run timeout; a backlog drains across successive cron ticks.
 */
export async function drainInboundIntake(maxItems: number = maxItemsPerRun()): Promise<InboundDrainResult> {
  const results: InboundDrainOutcome[] = [];

  // Retention sweep of the WhatsApp text buffer runs here (once per tick) rather than on the
  // webhook hot path — best-effort, never blocks the drain.
  await sweepOldWhatsAppMessages().catch(() => {});

  // An answer that was saved while the server restarted, so nothing followed it: the conversation is
  // carried on. First, because the sweep below closes the same conversation without a word. Same contract
  // as the sweep above: once per tick, best-effort, never blocks the drain.
  await resumeInterruptedConversations().catch(() => {});

  // Conversations that answered every question but never reached finishSession. Nothing else in the
  // system closes one, and an open row swallowed every later CV from that number until the re-ask
  // landed. Same contract.
  await sweepFinishedClassifications().catch(() => {});

  // The one-page form: after a design change it is published here, so that no applicant waits for it.
  await isScreeningFormEnabled()
    .then((enabled) => (enabled ? keepScreeningFormReady() : undefined))
    .catch(() => {});

  const facebookSpentAt = Date.now() + FACEBOOK_BUDGET_MS;
  const facebookFetch = metaFetchWithin(FACEBOOK_BUDGET_MS);
  for (let i = 0; i < maxItems; i += 1) {
    const [row] = await claimNextInbound(1);
    if (!row) break;

    // This run's time for Meta is used up: a lead claimed now would fail without Meta being asked, and lose
    // one of its attempts for nothing. It goes back as it was and is tried on a later run.
    if (row.payload.kind === "facebook" && Date.now() >= facebookSpentAt) {
      await releaseInboundUntried(row).catch(() => {});
      continue;
    }

    try {
      const result = await processRow(row, facebookFetch);
      await markInboundDone(row.id);
      results.push({ channel: row.channel, id: row.id, outcome: result.outcome, status: "done" });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const disposition = await markInboundFailure(row, message).catch(() => "retry" as const);
      if (disposition === "dead") {
        logError("Inbound CV intake dead-lettered after retries", {
          error,
          labels: { channel: row.channel, event: "inbound_intake_dead_letter", provider_message_id: row.provider_message_id },
        });
        await notifyInboundIntakeDeadLetter({
          channel: row.channel,
          error: message,
          providerMessageId: row.provider_message_id,
        }).catch(() => {});
      } else {
        logWarning("Inbound CV intake attempt failed; will retry", {
          error,
          labels: { attempts: row.attempts, channel: row.channel, event: "inbound_intake_retry", provider_message_id: row.provider_message_id },
        });
      }
      results.push({ channel: row.channel, error: message, id: row.id, status: disposition });
    }
  }

  return { processed: results.length, results };
}

function processRow(row: InboundQueueRow, facebookFetch: MetaFetch): Promise<InboundCvIntakeResult> {
  switch (row.payload.kind) {
    case "whatsapp":
      return processWhatsAppRow(row.payload, row);
    case "facebook":
      return ingestFacebookLead(row.payload, facebookFetch);
    default:
      return processEmailRow(row.payload);
  }
}
