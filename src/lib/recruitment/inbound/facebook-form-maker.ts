// Recruitment / ATS — makes the Facebook hiring forms (owner, 23 Dec 2026: "AUTOMATE THAT").
//
// One lead form for each different job title among the open vacancies. A vacancy that opens under a new
// title gets its form within ten minutes; a form shows nowhere until a hiring advert is pointed at it.
//
// 🔴 A FORM IS MADE ONCE, FOR EVER. Meta offers no way to delete one, so a title is made only when the stored
// record has never seen it AND no form on the Page has that name, whoever built it. One he archives on Meta
// is never made again, and Phoenix never edits or archives any form.
// 🔴 ONE RUN AT A TIME, across every instance: two overlapping ticks would each make the same form.
// 🔴 THE RECORD IS SAVED AFTER EACH FORM, never at the end, so a run cut short forgets nothing it made.

import { logInfo, logWarning } from "@/lib/observability/log";
import { createExclusiveRunGuard, type JobLeaseRpcClient } from "@/lib/platform/job-lease";
import { recruitmentDb } from "@/lib/recruitment/db";
import {
  FACEBOOK_HIRING_FORMS_KEY,
  FACEBOOK_TERMS_REASON,
  facebookFormFields,
  facebookTermsUrl,
  hiringFormDraft,
  hiringFormName,
  jobTitleKey,
  openJobTitles,
  readFacebookHiringForms,
  type FacebookHiringFormEntry,
  type FacebookHiringForms,
} from "@/lib/recruitment/inbound/facebook-form-draft";
import {
  createFacebookForm,
  facebookLeadTermsAccepted,
  listFacebookForms,
  type FacebookPage,
} from "@/lib/recruitment/inbound/facebook-lead-graph";
import { loadSavedAudiences } from "@/lib/recruitment/inbound/whatsapp-classify-session";
import { normalizeWhatsAppNumber } from "@/lib/recruitment/outreach/job-advert";
import { NEW_CHANNEL_APPLY_WHATSAPP_NUMBER } from "@/lib/recruitment/outreach/job-post-channels";
import { setRecruitmentSetting } from "@/lib/recruitment/recruitment-settings-db";
import type { MetaFetch } from "@/lib/satoslim-orders/meta/health";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** Longer than the time one tick may spend on Meta, so a live run is never overtaken. */
const RUN_LOCK_MS = 90_000;
const RETRY_AFTER_REFUSAL_MS = 60 * 60 * 1000;
/** A vacancy on hold is not advertised, so it is not here. */
const ADVERTISED_STATUSES = ["req_open", "req_published"];

const runGuard = createExclusiveRunGuard({
  client: () => getSupabaseAdmin() as unknown as JobLeaseRpcClient,
  jobKey: "facebook-hiring-forms",
  ttlMs: RUN_LOCK_MS,
});

/** The words of whatever went wrong. A database refusal is a plain object, not an Error, and says why too. */
function whyOf(error: unknown): string {
  const message = (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && message.trim() ? message.trim() : "no reason was given.";
}

/** Null when nothing was ever made. Throws when it cannot be read: read as "none", every form would be made twice. */
export async function loadFacebookHiringForms(): Promise<FacebookHiringForms | null> {
  const { data, error } = await recruitmentDb()
    .from("ats_recruitment_settings")
    .select("value")
    .eq("key", FACEBOOK_HIRING_FORMS_KEY)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const record = readFacebookHiringForms((data as { value?: unknown }).value);
  if (!record) throw new Error("The record of the Facebook hiring forms could not be understood.");
  return record;
}

async function advertisedJobTitles(): Promise<string[]> {
  const { data, error } = await recruitmentDb()
    .from("ats_requisitions")
    .select("job_title")
    .in("status", ADVERTISED_STATUSES)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return openJobTitles(((data ?? []) as Array<{ job_title: string | null }>).map((row) => row.job_title));
}

/** Makes whatever is missing. Answers the names of the forms made in this run. */
export async function makeFacebookHiringForms(page: FacebookPage, now: Date, fetcher?: MetaFetch): Promise<string[]> {
  const run = await runGuard.enter();
  if (!run.entered) return [];
  try {
    return await makeMissingForms(page, now, fetcher);
  } finally {
    await run.release();
  }
}

async function makeMissingForms(page: FacebookPage, now: Date, fetcher?: MetaFetch): Promise<string[]> {
  const [titles, stored] = await Promise.all([advertisedJobTitles(), loadFacebookHiringForms()]);
  const forms: FacebookHiringFormEntry[] = [...(stored?.forms ?? [])];
  let saved = JSON.stringify(stored);
  const missing = () => {
    const done = new Set(forms.map((entry) => jobTitleKey(entry.jobTitle)));
    return titles.filter((title) => !done.has(jobTitleKey(title)));
  };
  const save = async (over: Partial<Pick<FacebookHiringForms, "reason" | "termsUrl" | "tryAgainAt">> = {}) => {
    const next: FacebookHiringForms = { forms, reason: null, termsUrl: null, tryAgainAt: null, waiting: missing(), ...over };
    // Read back through the same reader, so the row's own key order never looks like a change.
    const text = JSON.stringify(readFacebookHiringForms(next));
    if (text === saved) return;
    await setRecruitmentSetting(FACEBOOK_HIRING_FORMS_KEY, next, null);
    saved = text;
  };

  if (missing().length === 0) {
    if (stored) await save();
    return [];
  }
  if (stored?.tryAgainAt && now.getTime() < Date.parse(stored.tryAgainAt)) return [];

  const refused: string[] = [];
  const made: string[] = [];
  try {
    if ((await facebookLeadTermsAccepted(page, fetcher)) === false) {
      await save({ reason: FACEBOOK_TERMS_REASON, termsUrl: facebookTermsUrl(page.id) });
      return [];
    }
    // Asked here and not taken from the check before it: another run may have made one in between.
    const onPage = new Map((await listFacebookForms(page, fetcher)).map((form) => [jobTitleKey(form.name), form.id]));
    const audiences = await loadSavedAudiences();
    const whatsappNumber = normalizeWhatsAppNumber(NEW_CHANNEL_APPLY_WHATSAPP_NUMBER);
    if (!whatsappNumber) throw new Error("The WhatsApp number applicants send their CV to is not set.");

    for (const jobTitle of missing()) {
      const name = hiringFormName(jobTitle);
      const already = onPage.get(jobTitleKey(name));
      if (already) {
        forms.push({ at: now.toISOString(), formId: already, jobTitle, madeBy: "page" });
        await save();
        continue;
      }
      let formId: string;
      try {
        formId = await createFacebookForm(page, facebookFormFields(hiringFormDraft({ audiences, jobTitle, whatsappNumber })), fetcher);
      } catch (error) {
        // One title Meta will not take never holds up the next one.
        refused.push(`${name}: ${whyOf(error)}`);
        continue;
      }
      made.push(name);
      forms.push({ at: now.toISOString(), formId, jobTitle, madeBy: "phoenix" });
      await save();
      logInfo("A Facebook hiring form was made", { labels: { event: "facebook_hiring_form_made", form_id: formId, job_title: jobTitle } });
    }
  } catch (error) {
    refused.push(whyOf(error));
  }

  if (refused.length === 0) {
    await save();
    return made;
  }
  const reason = refused.join(" ");
  logWarning("A Facebook hiring form could not be made", { error: reason, labels: { event: "facebook_hiring_form_refused" } });
  await save({ reason, tryAgainAt: new Date(now.getTime() + RETRY_AFTER_REFUSAL_MS).toISOString() });
  return made;
}
