// Recruitment / ATS — one Facebook lead becomes one candidate.
//
// The person has no CV yet, which is the whole difference from the other channels: they are a candidate
// from their ANSWERS. A CV they email later joins the record by its address; one sent on WhatsApp carries
// no address, so it makes a second record that the duplicate check pairs with this one. Run by the durable intake worker, so
// a Meta hiccup is retried and a lead is never lost or doubled: the intake event's unique key is the
// lead's own id.
//
// 🔴 NOTHING IS SENT TO THE APPLICANT FROM HERE. No WhatsApp, no email.

import { systemAccessContext } from "@/lib/auth/permissions";
import { logWarning } from "@/lib/observability/log";
import { candidateRegionCodes } from "@/lib/recruitment/candidate-region";
import { createCandidate, getCandidate, updateCandidate } from "@/lib/recruitment/candidates";
import {
  claimIntakeEvent,
  finalizeIntakeEvent,
  type InboundCvIntakeResult,
} from "@/lib/recruitment/inbound/cv-intake-service";
import { readFacebookForm, readFacebookLead, readFacebookPage } from "@/lib/recruitment/inbound/facebook-lead-graph";
import {
  facebookLeadsConfig,
  formPurposeUnclear,
  isHiringForm,
  isMetaTestLead,
  readFacebookApplicant,
  type FacebookApplicant,
  type FacebookForm,
  type FacebookLead,
} from "@/lib/recruitment/inbound/facebook-lead-parse";
import type { FacebookQueuePayload } from "@/lib/recruitment/inbound/intake-queue";
import { notifyFacebookApplicant, notifyFacebookFormUnclear } from "@/lib/recruitment/inbound/recruitment-notify";
import { applyFormAnswers } from "@/lib/recruitment/inbound/website-apply";
import { areaNamesForRegion } from "@/lib/recruitment/inbound/whatsapp-classify-session";
import { listActiveScreeningQuestions } from "@/lib/recruitment/inbound/whatsapp-screening-questions-session";
import type { Candidate, UpdateCandidateInput } from "@/lib/recruitment/types";
import type { MetaFetch } from "@/lib/satoslim-orders/meta/health";

/** Somebody who gave a number but no name still has to be found on a list. */
function displayName(applicant: FacebookApplicant): string {
  if (applicant.fullName) return applicant.fullName;
  const digits = (applicant.phone ?? applicant.whatsapp ?? "").replace(/\D/g, "");
  return digits ? `Facebook applicant ${digits.slice(-4)}` : `Facebook applicant ${applicant.email ?? ""}`.trim();
}

/** What the form says about the person, for the columns that are still empty. Never an overwrite. */
export function facebookGapFill(candidate: Candidate, applicant: FacebookApplicant): UpdateCandidateInput {
  const patch: UpdateCandidateInput = {};
  if (!candidate.phone && applicant.phone) patch.phone = applicant.phone;
  if (!candidate.whatsapp && applicant.whatsapp) patch.whatsapp = applicant.whatsapp;
  if (!candidate.address && applicant.residence) patch.address = applicant.residence;
  if (!candidate.currentEmployer && applicant.currentEmployer) patch.currentEmployer = applicant.currentEmployer;
  if (!candidate.currentJobTitle && applicant.currentJobTitle) patch.currentJobTitle = applicant.currentJobTitle;
  return patch;
}

/** The answers with no place of their own, as a note on a new record. */
export function facebookAnswerNote(formName: string, applicant: FacebookApplicant): string | null {
  if (applicant.unfiled.length === 0) return null;
  return [`Answers on the Facebook form "${formName}":`, ...applicant.unfiled.map((item) => `${item.label}: ${item.value}`)].join("\n");
}

/** What is kept with the arrival: every answer, and which advert it was. */
export function facebookArrivalMetadata(lead: FacebookLead, form: FacebookForm, applicant: FacebookApplicant): Record<string, unknown> {
  return {
    adName: lead.adName,
    adSetName: lead.adSetName,
    campaignName: lead.campaignName,
    formId: form.id,
    leadCreatedAt: lead.createdAt,
    platform: lead.platform,
    sourceContext: { answers: applicant.answers, formName: form.name },
  };
}

async function readApplicant(lead: FacebookLead, form: FacebookForm): Promise<FacebookApplicant> {
  const areaNames = (await Promise.all(candidateRegionCodes.map((code) => areaNamesForRegion(code)))).flat();
  // The role decides which of our own questions apply, so the form is read once for the role first.
  const role = readFacebookApplicant({ areaNames, form, lead }).roleFamily;
  return readFacebookApplicant({ areaNames, form, lead, screening: await listActiveScreeningQuestions(role) });
}

async function recordIgnored(lead: FacebookLead, subject: string): Promise<InboundCvIntakeResult> {
  // The form's name and nothing about the person: they did not apply to work here.
  const claim = await claimIntakeEvent({
    attachment: null,
    candidate: { fullName: "" },
    channel: "facebook",
    providerMessageId: lead.id,
    reclaim: true,
    senderIdentifier: "facebook",
    subject,
  });
  if (!claim) return { outcome: "ignored_duplicate" };
  await finalizeIntakeEvent(claim.eventId, { outcome: "ignored_no_attachment" });
  return { outcome: "ignored_no_attachment" };
}

export async function ingestFacebookLead(payload: FacebookQueuePayload, fetcher?: MetaFetch): Promise<InboundCvIntakeResult> {
  const config = facebookLeadsConfig();
  if (!config) throw new Error("Facebook lead forms are not connected: the access token or Page id is missing.");
  if (payload.pageId !== config.pageId) throw new Error("This lead belongs to a Facebook Page Phoenix is not connected to.");

  const page = await readFacebookPage(config, fetcher);
  const lead = await readFacebookLead(payload.leadId, page, fetcher);
  const formId = lead.formId ?? payload.formId;
  if (!formId) throw new Error("Meta did not say which form this lead came from.");
  const form = await readFacebookForm(formId, page, fetcher);

  if (isMetaTestLead(lead)) return recordIgnored(lead, `Test lead: ${form.name}`);
  if (!isHiringForm(form)) {
    const ignored = await recordIgnored(lead, `Not a hiring form: ${form.name}`);
    if (formPurposeUnclear(form)) {
      await notifyFacebookFormUnclear(form).catch((error) => {
        logWarning("The notice about an unclear Facebook form could not be sent", {
          error,
          labels: { event: "facebook_form_unclear_notice_failed", form_id: form.id },
        });
      });
    }
    return ignored;
  }

  const applicant = await readApplicant(lead, form);
  const reachable = Boolean(applicant.phone || applicant.whatsapp || applicant.email);
  const fullName = displayName(applicant);
  const claim = await claimIntakeEvent({
    attachment: null,
    candidate: { email: applicant.email, fullName, phone: applicant.phone },
    channel: "facebook",
    // Where a tracked advert's PX- code is read from: the names given to the advert and the form.
    coverMessage: [lead.adName, lead.adSetName, lead.campaignName].filter(Boolean).join("\n") || null,
    providerMessageId: lead.id,
    rawMetadata: facebookArrivalMetadata(lead, form, applicant),
    reclaim: true,
    senderDisplayName: applicant.fullName,
    // 🔴 Never their phone number: a sender that is a number IS a WhatsApp sender to everything that reads
    // this column, and the bot would hold that person's conversation to this record.
    senderIdentifier: applicant.email ?? "facebook",
    subject: form.name,
  });
  if (!claim) return { outcome: "ignored_duplicate" };

  if (!reachable) {
    await finalizeIntakeEvent(claim.eventId, {
      errorMessage: "The Facebook form gave no phone number and no email, so there is no way to reach this person.",
      outcome: "ignored_unsupported_attachment",
    });
    return { outcome: "ignored_unsupported_attachment" };
  }

  let candidateId: string | null = claim.claimedCandidateId;
  let matchReason = claim.claimedMatchReason;
  try {
    // A retry carries on with the candidate the first attempt made; it never makes a second one.
    const prior = candidateId ? await getCandidate(candidateId) : null;
    const saved = prior
      ? { candidate: prior, created: !matchReason, matchReason }
      : await createCandidate(
          {
            address: applicant.residence,
            currentEmployer: applicant.currentEmployer,
            currentJobTitle: applicant.currentJobTitle,
            email: applicant.email,
            fullName,
            notes: facebookAnswerNote(form.name, applicant),
            phone: applicant.phone ?? applicant.whatsapp,
            source: "facebook",
            whatsapp: applicant.whatsapp,
          },
          systemAccessContext,
        );
    const { candidate, created } = saved;
    candidateId = candidate.id;
    matchReason = saved.matchReason;
    if (!created) {
      const patch = facebookGapFill(candidate, applicant);
      if (Object.keys(patch).length > 0) await updateCandidate(candidate.id, patch);
    }

    await applyFormAnswers(candidate.id, applicant, { placedBy: "facebook", roleFamily: applicant.roleFamily });

    const outcome = created ? ("candidate_created" as const) : ("candidate_matched" as const);
    await finalizeIntakeEvent(claim.eventId, {
      candidateId: candidate.id,
      errorMessage: null,
      matchReason: matchReason ?? null,
      outcome,
    });
    // After the answers, so the alert already knows who may be told about this person.
    await notifyFacebookApplicant({
      candidateId: candidate.id,
      created,
      formName: form.name,
      fullName: candidate.fullName,
      jobTitle: applicant.jobTitle,
      matchReason,
    }).catch((error) => {
      logWarning("The Facebook applicant alert could not be sent", {
        error,
        labels: { candidate_id: candidate.id, event: "facebook_applicant_alert_failed" },
      });
    });
    return { candidateId: candidate.id, matchReason, outcome };
  } catch (error) {
    await finalizeIntakeEvent(claim.eventId, {
      ...(candidateId ? { candidateId } : {}),
      // Kept for the retry, which otherwise takes a person already on file for a new one.
      ...(matchReason ? { matchReason } : {}),
      errorMessage: error instanceof Error ? error.message : "The Facebook applicant could not be saved.",
      outcome: "error",
    }).catch(() => {});
    throw error;
  }
}
