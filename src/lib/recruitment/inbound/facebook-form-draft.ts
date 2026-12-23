// Recruitment / ATS — what a Facebook hiring form SAYS. PURE: no I/O.
//
// Phoenix makes one lead form for each open job title (owner, 23 Dec 2026: "AUTOMATE THAT"), so nobody
// builds one by hand on Meta. This module is the form's words and the record of what was made; asking Meta
// for it is facebook-form-maker.ts.
//
// 🔴 A FORM IS READ BACK BY facebook-lead-parse.ts, SO ITS WORDS ARE NOT FREE. The name says "Hiring" and the
// job (isHiringForm, facebookFormRole), and each question's label is one that readFacebookApplicant files.
// 🔴 NO SALARY QUESTION. Meta's advertising rules want its written permission before a form asks about
// income, and one refused question stops the whole advert. The WhatsApp questions ask it afterwards.
// 🔴 META NEVER LETS A FORM BE CHANGED OR DELETED once it is made: a wording changed here reaches new forms only.

import { EGYPT_GOVERNORATES } from "@/lib/geo/egypt-locations";
import { facebookFormRole } from "@/lib/recruitment/inbound/facebook-lead-parse";
import { candidateExperienceCodes, candidateExperienceLabels } from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import {
  builtInQuestionAppliesToRole,
  type BuiltInQuestionKey,
  type SavedAudiences,
} from "@/lib/recruitment/inbound/whatsapp-question-audience";

/** The company's own privacy page: it names job applications. Meta refuses a form without one. */
export const FACEBOOK_FORM_PRIVACY_URL = "https://www.satopharma.com/en/privacy";

export type FacebookFormDraftQuestion = {
  type: "CITY" | "CUSTOM" | "EMAIL" | "FULL_NAME" | "PHONE";
  key?: string;
  label?: string;
  options?: Array<{ key: string; value: string }>;
};

export type FacebookFormDraft = {
  name: string;
  questions: FacebookFormDraftQuestion[];
  /** The last screen, whose button opens WhatsApp with a message ready to send with the CV. */
  lastScreen: { title: string; body: string; button: string; url: string };
};

const optionKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const choices = (values: readonly string[]) => values.map((value) => ({ key: optionKey(value), value }));

/** One job title, one spelling: what decides whether a title already has its form. */
export function jobTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function hiringFormName(jobTitle: string): string {
  return `Hiring - ${jobTitle}`;
}

/** The different job titles among the open vacancies, each once, in the order first met. */
export function openJobTitles(titles: readonly (string | null | undefined)[]): string[] {
  const byKey = new Map<string, string>();
  for (const raw of titles) {
    const title = String(raw ?? "").trim().replace(/\s+/g, " ");
    const key = jobTitleKey(title);
    if (key && !byKey.has(key)) byKey.set(key, title);
  }
  return Array.from(byKey.values());
}

/**
 * The form for one job. The governorate and the years of experience are asked of the jobs the WhatsApp
 * screening questions already ask them of (Recruitment → Screening questions), so an applicant for an
 * office job is not asked which governorate they want to sell in.
 */
export function hiringFormDraft(input: { jobTitle: string; audiences: SavedAudiences; whatsappNumber: string }): FacebookFormDraft {
  const name = hiringFormName(input.jobTitle);
  const role = facebookFormRole(name);
  const asks = (key: BuiltInQuestionKey) => builtInQuestionAppliesToRole(key, input.audiences.get(key), role);
  const questions: FacebookFormDraftQuestion[] = [{ type: "FULL_NAME" }, { type: "PHONE" }, { type: "EMAIL" }, { type: "CITY" }];
  if (asks("region")) {
    questions.push({
      key: "work_governorate",
      label: "Which governorate do you want to work in?",
      options: choices(EGYPT_GOVERNORATES.map((place) => place.name).sort((a, b) => a.localeCompare(b, "en"))),
      type: "CUSTOM",
    });
  }
  if (asks("experience")) {
    questions.push({
      key: "years_of_experience",
      label: "Years of experience",
      options: choices(candidateExperienceCodes.map((code) => candidateExperienceLabels[code])),
      type: "CUSTOM",
    });
  }
  const message = `Hello, I applied on Facebook for ${input.jobTitle}. This is my CV.`;
  return {
    lastScreen: {
      body: "Press the button to open WhatsApp, then attach your CV (PDF or Word) and send it from the same number you wrote in this form.",
      button: "Send my CV",
      title: "Thank you. One step left: your CV",
      url: `https://wa.me/${input.whatsappNumber}?text=${encodeURIComponent(message)}`,
    },
    name,
    questions,
  };
}

/** The draft in Meta's own words, ready to post. */
export function facebookFormFields(draft: FacebookFormDraft): Record<string, string> {
  return {
    follow_up_action_url: draft.lastScreen.url,
    // They read their answers once more before sending: the phone number is what joins their CV to them.
    is_optimized_for_quality: "true",
    locale: "EN_US",
    name: draft.name,
    privacy_policy: JSON.stringify({ link_text: "Sato Pharma privacy policy", url: FACEBOOK_FORM_PRIVACY_URL }),
    questions: JSON.stringify(draft.questions),
    thank_you_page: JSON.stringify({
      body: draft.lastScreen.body,
      button_text: draft.lastScreen.button,
      button_type: "VIEW_WEBSITE",
      title: draft.lastScreen.title,
      website_url: draft.lastScreen.url,
    }),
  };
}

// ── What was made, and what is still waiting ─────────────────────────────────────────────────────

export const FACEBOOK_HIRING_FORMS_KEY = "facebook_hiring_forms";

export type FacebookHiringFormEntry = {
  jobTitle: string;
  formId: string;
  /** "page" = somebody had already built it on Meta under the same name. */
  madeBy: "page" | "phoenix";
  at: string;
};

export type FacebookHiringForms = {
  /** Every title that ever got its form. One archived on Meta stays here, so it is never made again. */
  forms: FacebookHiringFormEntry[];
  /** Open job titles with no form yet, and why. */
  waiting: string[];
  reason: string | null;
  /** Where a Page admin accepts Meta's lead form terms, while that is the reason. */
  termsUrl: string | null;
  /** After a refusal Phoenix waits until then, so a form Meta will not take is not sent every ten minutes. */
  tryAgainAt: string | null;
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** The record, or null when what is stored is not one: "nothing was ever made" is a row with no forms. */
export function readFacebookHiringForms(raw: unknown): FacebookHiringForms | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (!Array.isArray(value.forms)) return null;
  return {
    forms: value.forms.flatMap((item): FacebookHiringFormEntry[] => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const jobTitle = text(entry.jobTitle);
      const formId = text(entry.formId);
      return jobTitle && formId
        ? [{ at: text(entry.at) ?? "", formId, jobTitle, madeBy: entry.madeBy === "page" ? "page" : "phoenix" }]
        : [];
    }),
    reason: text(value.reason),
    termsUrl: text(value.termsUrl),
    tryAgainAt: text(value.tryAgainAt),
    waiting: (Array.isArray(value.waiting) ? value.waiting : []).map(text).filter((title): title is string => title !== null),
  };
}

export const FACEBOOK_TERMS_REASON =
  "The Page has not accepted Meta's lead form terms, so Meta takes no form yet. Somebody who manages the Page accepts them once, at the link below. Phoenix then makes the forms by itself, within ten minutes.";

export function facebookTermsUrl(pageId: string): string {
  return `https://www.facebook.com/ads/leadgen/tos/?page_id=${encodeURIComponent(pageId)}`;
}
