// Recruitment / ATS — the regular check on the Facebook lead forms.
//
// Meta tells Phoenix about a lead the moment it is made. This is the net under that: every ten minutes it
// asks each hiring form for the leads made since the last good check and queues them, so a notice Meta
// never sent, or one Phoenix was down for, costs ten minutes and never an applicant. A lead already here
// is a no-op (the queue is unique on the lead's id), unless every attempt at it failed: then the check that
// reads it again gives it a fresh start, so a long outage at Meta needs nobody to press Retry.
//
// 🔴 THE MARK MOVES ONLY WHEN EVERY FORM WAS READ. A check that failed half way is repeated from where the
// last good one ended, however long ago that was. One form that cannot be read never holds up the others. Meta itself keeps a lead for 90 days.
//
// The same tick then makes the form for any open job that has none (facebook-form-maker.ts).

import { isProductionRuntime, systemDeployment } from "@/config/system-settings";
import { logError, logWarning } from "@/lib/observability/log";
import { recruitmentDb } from "@/lib/recruitment/db";
import type { FacebookHiringForms } from "@/lib/recruitment/inbound/facebook-form-draft";
import { loadFacebookHiringForms, makeFacebookHiringForms } from "@/lib/recruitment/inbound/facebook-form-maker";
import {
  ensureInstantFacebookLeads,
  listFacebookForms,
  listFacebookLeadsSince,
  metaFetchWithin,
  readFacebookPage,
  type FacebookPage,
} from "@/lib/recruitment/inbound/facebook-lead-graph";
import {
  FACEBOOK_LEADS_STATUS_KEY,
  facebookLeadsConfig,
  isHiringForm,
  readFacebookLeadsStatus,
  type FacebookLeadsConfig,
  type FacebookLeadsStatus,
} from "@/lib/recruitment/inbound/facebook-lead-parse";
import { enqueueInbound, requeueDeadFacebookLeads } from "@/lib/recruitment/inbound/intake-queue";
import { notifyFacebookLeadsUnhealthy } from "@/lib/recruitment/inbound/recruitment-notify";
import { setRecruitmentSetting } from "@/lib/recruitment/recruitment-settings-db";
import type { MetaFetch } from "@/lib/satoslim-orders/meta/health";

const HOUR_MS = 60 * 60 * 1000;
/** A little under ten minutes, so a tick that lands early is not skipped to the next one. */
const CHECK_EVERY_MS = 9.5 * 60 * 1000;
/** Read again before the mark: a lead can reach Meta's list later than the time it carries. */
const OVERLAP_MS = HOUR_MS;
/** All the time one check may spend on Meta, inside a tick the emailed and WhatsApp CVs share. */
const CHECK_BUDGET_MS = 45_000;
const FIRST_LOOK_BACK_MS = 24 * HOUR_MS;
/** Checks in a row that must fail before anybody is told. About half an hour. */
export const FACEBOOK_LEADS_ALERT_AFTER = 3;

export const FACEBOOK_LEADS_CALLBACK_URL = `${systemDeployment.productionUrl}/api/webhooks/facebook`;

/** Throws when it cannot be read: a mark read as "none" would skip every lead before yesterday. */
async function storedStatus(): Promise<FacebookLeadsStatus | null> {
  const { data, error } = await recruitmentDb()
    .from("ats_recruitment_settings")
    .select("value")
    .eq("key", FACEBOOK_LEADS_STATUS_KEY)
    .maybeSingle();
  if (error) throw error;
  return readFacebookLeadsStatus((data as { value?: unknown } | null)?.value);
}

export type FacebookLeadsView = {
  connected: boolean;
  /** The forms Phoenix made, and the open jobs still without one. Null before the first run. */
  forms: FacebookHiringForms | null;
  status: FacebookLeadsStatus | null;
};

/** What the Intake Health screen shows. */
export async function loadFacebookLeadsView(): Promise<FacebookLeadsView> {
  const [status, forms] = await Promise.all([storedStatus(), loadFacebookHiringForms()]);
  return { connected: facebookLeadsConfig() !== null, forms, status };
}

/** `page` is null when Meta would not even say who the Page is. */
export type FacebookLeadCheck = { page: FacebookPage | null; queued: number; status: FacebookLeadsStatus };

/** One check, start to finish. Never throws for anything Meta answers: a failure is a status that says why. */
export async function checkFacebookLeads(
  config: FacebookLeadsConfig,
  previous: FacebookLeadsStatus | null,
  now: Date,
  fetcher?: MetaFetch,
): Promise<FacebookLeadCheck> {
  const coveredUntil = previous?.coveredUntil ?? new Date(now.getTime() - FIRST_LOOK_BACK_MS).toISOString();
  const status: FacebookLeadsStatus = {
    checkedAt: now.toISOString(),
    coveredUntil,
    error: null,
    failures: 0,
    hiringForms: previous?.hiringForms ?? [],
    instant: false,
    instantNote: null,
    otherForms: previous?.otherForms ?? [],
    pageName: previous?.pageName ?? null,
  };
  let page: FacebookPage | null = null;
  let queued = 0;
  try {
    page = await readFacebookPage(config, fetcher);
    status.pageName = page.name ?? status.pageName;
    // Being told at once is an extra; failing to arrange it must not stop the check itself.
    status.instantNote = await ensureInstantFacebookLeads(config, page, FACEBOOK_LEADS_CALLBACK_URL, fetcher).catch((error) =>
      error instanceof Error ? error.message : "Meta refused the instant notice.",
    );
    status.instant = status.instantNote === null;

    const forms = await listFacebookForms(page, fetcher);
    const hiring = forms.filter(isHiringForm);
    status.hiringForms = hiring.map((form) => form.name);
    status.otherForms = forms.filter((form) => !hiring.includes(form)).map((form) => form.name);

    const since = new Date(Date.parse(coveredUntil) - OVERLAP_MS);
    const unread: string[] = [];
    for (const form of hiring) {
      const leads = await listFacebookLeadsSince(form.id, since, page, fetcher).catch((error: unknown) => {
        unread.push(`The form "${form.name}" could not be read: ${error instanceof Error ? error.message : "no reason given"}`);
        return [];
      });
      const known: string[] = [];
      for (const lead of leads) {
        const { enqueued } = await enqueueInbound({
          channel: "facebook",
          payload: { createdAt: lead.createdAt, formId: form.id, kind: "facebook", leadId: lead.id, pageId: config.pageId },
          providerMessageId: lead.id,
          source: "facebook-check",
        });
        if (enqueued) queued += 1;
        else known.push(lead.id);
      }
      queued += await requeueDeadFacebookLeads(known);
    }
    if (unread.length > 0) throw new Error(unread.join(" "));
    status.coveredUntil = now.toISOString();
  } catch (error) {
    status.error = error instanceof Error ? error.message : "The Facebook lead forms could not be read.";
    status.failures = (previous?.failures ?? 0) + 1;
  }
  return { page, queued, status };
}

export type FacebookLeadTick = { formsMade: string[]; queued: number; skipped: "not_connected" | "not_production" | "not_due" | null };

/** Called on every intake tick; does its work about every ten minutes, and only in production. */
export async function runFacebookLeadCheck(now: Date = new Date(), meta?: MetaFetch): Promise<FacebookLeadTick> {
  const nothing = { formsMade: [], queued: 0 };
  const config = facebookLeadsConfig();
  if (!config) return { ...nothing, skipped: "not_connected" };
  if (!isProductionRuntime()) return { ...nothing, skipped: "not_production" };
  const previous = await storedStatus();
  if (previous && now.getTime() - Date.parse(previous.checkedAt) < CHECK_EVERY_MS) return { ...nothing, skipped: "not_due" };

  const fetcher = metaFetchWithin(CHECK_BUDGET_MS, meta);
  const { page, queued, status } = await checkFacebookLeads(config, previous, now, fetcher);
  await setRecruitmentSetting(FACEBOOK_LEADS_STATUS_KEY, status, null);
  if (status.error) {
    logWarning("The Facebook lead forms could not be checked", {
      labels: { event: "facebook_leads_check_failed", failures: status.failures },
      error: status.error,
    });
    if (status.failures >= FACEBOOK_LEADS_ALERT_AFTER) await notifyFacebookLeadsUnhealthy(status, now).catch(() => {});
    return { ...nothing, queued, skipped: null };
  }

  // The applicants come first: a form is made only after every lead was read, in the time that is left, and
  // whatever goes wrong with one is never this check's failure.
  const formsMade = page
    ? await makeFacebookHiringForms(page, now, fetcher).catch((error: unknown) => {
        logError("The Facebook hiring forms could not be made", { error, labels: { event: "facebook_hiring_forms_failed" } });
        return [];
      })
    : [];
  if (formsMade.length > 0) {
    const hiringForms = Array.from(new Set([...status.hiringForms, ...formsMade]));
    await setRecruitmentSetting(FACEBOOK_LEADS_STATUS_KEY, { ...status, hiringForms }, null);
  }
  return { formsMade, queued, skipped: null };
}
