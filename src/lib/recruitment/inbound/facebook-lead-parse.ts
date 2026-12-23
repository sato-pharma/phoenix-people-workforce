// Recruitment / ATS — a Facebook lead form ("Instant Form"), read into an applicant. PURE: no I/O.
//
// Someone taps a hiring advert on Facebook or Instagram, the form opens inside the app with their name,
// phone and email already filled in, they answer the questions the advert asks, and Meta keeps it as a
// "lead". This module decides three things about one lead and nothing else:
//
//   1. Is the form a HIRING form? A Page can run product forms too, and a buyer is never a candidate.
//   2. Who is the person, and what did they answer?
//   3. Which of those answers are ones Phoenix already keeps for an applicant (role, region, area,
//      experience, salary, background)? Everything else is kept as "question: answer", never dropped.
//
// 🔴 NOTHING IS GUESSED ABOUT WHERE A PERSON BELONGS. A form naming two jobs files nobody by role, and a
// question asking where somebody LIVES is their residence, never the region they asked to work in. A
// person whose role is not known waits in Needs placing like any other.

import { foldArabic } from "@/lib/text/arabic-fold";
import {
  candidateRegionCodes,
  candidateRegionForGovernorate,
  candidateRegionLabels,
  type CandidateRegionCode,
} from "@/lib/recruitment/candidate-region";
import {
  candidateRoleFamily,
  candidateRoleFamilyLabels,
  namesAnOccupation,
  type CandidateRoleFamily,
} from "@/lib/recruitment/candidate-role-family";
import {
  AREA_OTHER_MAX,
  BACKGROUND_OTHER_MAX,
  candidateBackgroundLabels,
  candidateExperienceCodes,
  candidateExperienceLabels,
  cleanTypedAnswer,
  EXPECTED_SALARY_MAX,
  JOB_TITLE_OTHER_MAX,
  parseDeclaredSalaryFigure,
  REGION_OTHER_MAX,
  type CandidateBackgroundCode,
  type CandidateExperienceCode,
} from "@/lib/recruitment/inbound/whatsapp-classify-menus";
import { cleanExtraAnswerText, type ScreeningQuestion } from "@/lib/recruitment/inbound/whatsapp-screening-questions";

// ── The settings ─────────────────────────────────────────────────────────────────────────────────

export type FacebookLeadsConfig = {
  accessToken: string;
  pageId: string;
  /** Signs the webhook, and sets the webhook up. Null = arrivals are only picked up by the check. */
  appSecret: string | null;
  verifyToken: string | null;
};

type EnvLike = Record<string, string | undefined>;

function setting(env: EnvLike, key: string): string | null {
  return env[key]?.trim() || null;
}

/** The connection, or null while it has not been set up — which is a normal state, never an error. */
export function facebookLeadsConfig(env: EnvLike = process.env): FacebookLeadsConfig | null {
  const accessToken = setting(env, "FACEBOOK_LEADS_ACCESS_TOKEN");
  const pageId = setting(env, "FACEBOOK_LEADS_PAGE_ID");
  if (!accessToken || !pageId) return null;
  return {
    accessToken,
    appSecret: setting(env, "FACEBOOK_LEADS_APP_SECRET"),
    pageId,
    verifyToken: setting(env, "FACEBOOK_LEADS_VERIFY_TOKEN"),
  };
}

// ── The webhook ──────────────────────────────────────────────────────────────────────────────────

export type FacebookLeadNotice = { leadId: string; formId: string | null; pageId: string; createdAt: string | null };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Meta's ids are digits, sent as text or as a number. Anything else is not an id. */
function metaId(value: unknown): string | null {
  const text = typeof value === "number" && Number.isSafeInteger(value) ? String(value) : typeof value === "string" ? value.trim() : "";
  return /^\d{3,32}$/.test(text) ? text : null;
}

/** Unix seconds, or Meta's "2026-12-22T21:00:00+0000". */
export function metaTime(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = typeof value === "number" ? value : /^\d{9,11}$/.test(String(value)) ? Number(value) : null;
  const date = new Date(numeric === null ? String(value).replace(/([+-]\d{2})(\d{2})$/, "$1:$2") : numeric * 1000);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * The new leads a webhook delivery names. It carries ids only, never the answers. A change that is not a
 * lead, or one for another Page, is counted and left alone: this address may carry other Page events.
 */
export function parseFacebookLeadDelivery(payload: unknown, pageId: string): { notices: FacebookLeadNotice[]; ignored: number } {
  const notices: FacebookLeadNotice[] = [];
  let ignored = 0;
  const body = record(payload);
  if (body?.object !== "page" || !Array.isArray(body.entry)) return { ignored, notices };
  for (const rawEntry of body.entry) {
    const entry = record(rawEntry);
    for (const rawChange of Array.isArray(entry?.changes) ? entry.changes : []) {
      const change = record(rawChange);
      const value = record(change?.value);
      const leadId = metaId(value?.leadgen_id);
      const onPage = metaId(value?.page_id) ?? metaId(entry?.id);
      if (change?.field !== "leadgen" || !leadId || onPage !== pageId) {
        ignored += 1;
        continue;
      }
      notices.push({ createdAt: metaTime(value?.created_time), formId: metaId(value?.form_id), leadId, pageId });
    }
  }
  return { ignored, notices };
}

// ── The form ─────────────────────────────────────────────────────────────────────────────────────

export type FacebookFormOption = { key: string | null; value: string };
export type FacebookFormQuestion = { key: string; label: string; type: string; options: FacebookFormOption[] };
export type FacebookForm = { id: string; name: string; questions: FacebookFormQuestion[] };

export function parseFacebookForm(raw: unknown): FacebookForm | null {
  const body = record(raw);
  const id = metaId(body?.id);
  if (!body || !id) return null;
  const questions = (Array.isArray(body.questions) ? body.questions : []).flatMap((item): FacebookFormQuestion[] => {
    const question = record(item);
    const key = typeof question?.key === "string" ? question.key.trim() : "";
    if (!question || !key) return [];
    const options = (Array.isArray(question.options) ? question.options : []).flatMap((rawOption): FacebookFormOption[] => {
      const option = record(rawOption);
      const value = typeof option?.value === "string" ? option.value.trim() : "";
      return value ? [{ key: typeof option?.key === "string" ? option.key.trim() : null, value }] : [];
    });
    return [
      {
        key,
        label: typeof question.label === "string" && question.label.trim() ? question.label.trim() : readableKey(key),
        options,
        type: typeof question.type === "string" ? question.type.trim().toUpperCase() : "CUSTOM",
      },
    ];
  });
  return { id, name: typeof body.name === "string" ? body.name.trim() : "", questions };
}

/** "which_role_are_you_applying_for?" → "Which role are you applying for?" */
function readableKey(key: string): string {
  const words = key.replace(/_+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// ── Arabic, compared the way people type it ──────────────────────────────────────────────────────

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function westernDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)));
}

/** Lower case, one spelling for each Arabic letter that has several, punctuation and "_" as spaces. */
function plain(value: string | null | undefined): string {
  return foldArabic(westernDigits(String(value ?? "")))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Words in a form's NAME that say it is for a job, whatever else the name says. */
const HIRING_NAME =
  /\b(hiring|hire|jobs?|vacanc(y|ies)|careers?|recruit(ing|ment|er)?|employment|applicants?|cvs?|resume|candidates?|join our team|work with us)\b|(وظيفه|وظائف|وظايف|توظيف|تعيين|فرصه عمل|فرص عمل|عرض عمل|عرض وظيفي|للعمل|سيره ذاتيه|السيره الذاتيه|المتقدمين|انضم.*فريق)/;
/** Words that say a form sells, or answers the public. A job title beside one of them is its AUDIENCE. */
const SELLING =
  /\b(offers?|prices?|orders?|discounts?|buy|sale|webinar|satoslim|consult\w*|ask|talk to|speak to|book|booking)\b|(عرض|عروض|سعر|اسعار|خصم|اطلب|للطلب|للشراء|الكميه|استشار|استشر|احجز|ساتوسليم|ندوه|مؤتمر)/;
/** The people a pharmaceutical company sells to. Their title alone is never taken for a vacancy. */
const CUSTOMER_TITLES = /\b(pharmac\w*|doctors?|physicians?|nurses?)\b|(ال|لل)?(صيدل|طبيب|اطباء|ممرض)[\p{L}]*/gu;
/** A question only an applicant is asked. "What is your job?" is asked of buyers too, so it is not one. */
const APPLICANT_QUESTION = new RegExp(
  [
    /\b(apply|applying|applied) (for|to)\b/,
    /\b(which job|(which|what|preferred|desired) (role|position|vacancy))\b(?!.*\b(hold|have|current|currently)\b)/,
    /\b(job|role|position)\b.*\b(interested|want|looking for|prefer)\b/,
    /\b(vacancy|cv|resume|expected salary|salary expectations?|notice period|years of experience|work experience)\b/,
    /(متقدم|تتقدم|التقدم|التقديم) (ل|الي|علي)/,
    /(الوظيفه|وظيفه|المنصب).*(المطلوب|المرغوب|ترغب|تريد|متقدم|تتقدم|التقدم|التقديم)/,
    /(الراتب|المرتب|راتب|مرتب) (المتوقع|المطلوب|متوقع|مطلوب)/,
    /سيره ذاتيه|السيره الذاتيه|سنوات (ال)?خبره/,
  ]
    .map((pattern) => pattern.source)
    .join("|"),
);
const ROLE_QUESTION = /\b(role|position|job title|vacancy|which job|job)\b|(الوظيفه|وظيفه|المنصب|المسمي الوظيفي)/;
const HELD_NOW = /\b(current|currently|present|previous|last|latest|past|your (job|role|position|occupation))\b|(وظيفتك|الحالي|الحاليه|حاليا|السابق|السابقه)/;

/**
 * Whether a form collects applicants. Read from its NAME, then from a question only an applicant is asked.
 * A form that says neither is not read as hiring: nobody on it is stored, and the screen names the form.
 *
 * Both mistakes cost something: a buyer taken for an applicant is a stranger on the hiring lists, and an
 * applicant taken for a buyer is lost. So a doubtful form is not guessed: see formPurposeUnclear.
 */
export function isHiringForm(form: Pick<FacebookForm, "name" | "questions">): boolean {
  const name = plain(form.name);
  if (HIRING_NAME.test(name)) return true;
  if (!SELLING.test(name)) {
    const jobNamed = name.replace(CUSTOMER_TITLES, " ").trim();
    if (/^مطلوب /.test(name) || namesAnOccupation(jobNamed) || facebookRoleFamily(jobNamed)) return true;
  }
  return form.questions.some((question) => {
    if (question.type !== "CUSTOM") return false;
    const text = plain(`${question.label} ${question.key}`);
    return APPLICANT_QUESTION.test(text) && !SELLING.test(text);
  });
}

/** Neither hiring nor plainly selling. Its people are left out, so somebody is told once and can say. */
export function formPurposeUnclear(form: Pick<FacebookForm, "name" | "questions">): boolean {
  return !isHiringForm(form) && !SELLING.test(plain(form.name));
}

// ── The role ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The HR seats, read before anything else. 🔴 Talent Acquisition is never shown somebody applying for one,
 * and a title that falls through to "other" WOULD be shown to her, so each is read with and without "ال".
 */
const ARABIC_HR_ROLES: ReadonlyArray<[RegExp, CandidateRoleFamily]> = [
  [/رئيس (ال)?قسم.*موارد (ال)?بشريه/, "hr_section_head"],
  [/(اخصائي|اخصائيه|مسئول|مسئوله|مسؤول|مسؤوله|مدير|مديره|منسق|منسقه|موظف|موظفه|مشرف) (ال)?(توظيف|استقطاب|تعيينات)/, "talent_acquisition"],
  [/استقطاب (ال)?(مواهب|كفاءات)/, "talent_acquisition"],
  [/ش(ئ|ؤ)ون (ال)?(عاملين|موظفين)/, "personnel"],
  [/(اخصائي|اخصائيه|مسئول|مسئوله|مسؤول|مسؤوله|مدير|محاسب|محاسبه|موظف|موظفه|مشرف) (ال)?(مرتبات|رواتب|اجور|تامينات)/, "personnel"],
  [/موارد (ال)?بشريه|اتش ار/, "human_resources"],
];

const ARABIC_ROLES: ReadonlyArray<[RegExp, CandidateRoleFamily]> = [
  [/مدير (عام )?(ال)?مبيعات (ال)?(جمهوريه|قومي)/, "national_sales_manager"],
  [/(مدير|مشرف) (ال)?(منطقه|مناطق|حي)/, "district_manager"],
  [/مدير (ال)?منتج/, "product_manager"],
  [/(مندوب|ممثل|مندوبين|ممثلين).*(طبي|دعايه|علمي|ادويه)|دعايه طبيه/, "medical_rep"],
  [/(منسق|سكرتير).*(مكتب|اداري)?/, "office_coordinator"],
];

/** The role family some words name, in English or Arabic, or null when they name none. */
export function facebookRoleFamily(text: string | null | undefined): CandidateRoleFamily | null {
  const words = plain(text);
  if (!words) return null;
  const seat = ARABIC_HR_ROLES.find(([pattern]) => pattern.test(words));
  if (seat) return seat[1];
  const english = candidateRoleFamily(words);
  if (english !== "other") return english;
  const arabic = ARABIC_ROLES.find(([pattern]) => pattern.test(words));
  if (arabic) return arabic[1];
  return namesAnOccupation(words) ? "other" : null;
}

/** The one role a form's own name says, or null when it says none, or more than one. */
export function facebookFormRole(formName: string): CandidateRoleFamily | null {
  const families = new Set(
    formName
      .split(/[&/|,+،–—]|\s-\s|\band\b|\bor\b|\sأو\s|\sو\s/i)
      .map((part) => facebookRoleFamily(part))
      .filter((family): family is CandidateRoleFamily => family !== null && family !== "other"),
  );
  const [only] = families;
  if (families.size === 1) return only;
  // A name whose parts say nothing on their own can still say it whole ("Sales Manager, National").
  return families.size === 0 ? facebookRoleFamily(formName) : null;
}

// ── The lead ─────────────────────────────────────────────────────────────────────────────────────

export type FacebookLead = {
  id: string;
  createdAt: string | null;
  formId: string | null;
  adName: string | null;
  adSetName: string | null;
  campaignName: string | null;
  /** "fb" or "ig" — which app they were in. */
  platform: string | null;
  fields: Array<{ name: string; values: string[] }>;
};

function words(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** jsonb refuses a NUL and a lone surrogate, and one of either would throw the whole applicant away. */
function storable(value: string): string {
  return value.replace(/\u0000/g, "").toWellFormed();
}

export function parseFacebookLead(raw: unknown): FacebookLead | null {
  const body = record(raw);
  const id = metaId(body?.id);
  if (!body || !id) return null;
  const fields = (Array.isArray(body.field_data) ? body.field_data : []).flatMap((item) => {
    const field = record(item);
    const name = words(field?.name);
    if (!field || !name) return [];
    const values = (Array.isArray(field.values) ? field.values : [])
      .map((value) => storable(String(value ?? "")).trim())
      .filter((value) => value.length > 0);
    return [{ name: storable(name), values }];
  });
  return {
    adName: words(body.ad_name),
    adSetName: words(body.adset_name),
    campaignName: words(body.campaign_name),
    createdAt: metaTime(body.created_time),
    fields,
    formId: metaId(body.form_id),
    id,
    platform: words(body.platform),
  };
}

/** Meta's own "send a test lead" button fills every answer with this phrase. It is nobody. */
export function isMetaTestLead(lead: FacebookLead): boolean {
  return lead.fields.some((field) => field.values.some((value) => /^<test lead: dummy data/i.test(value)));
}

// ── The answers ──────────────────────────────────────────────────────────────────────────────────

export type FacebookAnswer = { label: string; value: string };

export type FacebookApplicant = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  /** Where they live, as they wrote it. Never the region they asked to work in. */
  residence: string | null;
  currentEmployer: string | null;
  currentJobTitle: string | null;
  roleFamily: CandidateRoleFamily | null;
  jobTitle: string | null;
  regionCode: CandidateRegionCode | null;
  regionOtherText: string | null;
  areaName: string | null;
  experienceLabel: string | null;
  declaredBackground: string | null;
  expectedSalary: string | null;
  expectedSalaryFigure: number | null;
  /** Answers to a question Phoenix itself asks applicants, by its key. */
  extraAnswers: Record<string, string>;
  /** Every answer but the name, phone and email, in the form's order, as they gave it. */
  answers: FacebookAnswer[];
  /** The answers that found no home on the record — kept on the person's notes. */
  unfiled: FacebookAnswer[];
};

const STANDARD: Record<string, "email" | "phone" | "whatsapp" | "name" | "first" | "last" | "residence" | "employer" | "current_title"> = {
  city: "residence",
  company_name: "employer",
  email: "email",
  first_name: "first",
  full_name: "name",
  job_title: "current_title",
  last_name: "last",
  phone: "phone",
  phone_number: "phone",
  province: "residence",
  state: "residence",
  whatsapp_number: "whatsapp",
};

const NAME_QUESTION = /^(your )?(full )?name$|(الاسم بالكامل|الاسم الكامل|الاسم ثلاثي|الاسم رباعي)|^(الاسم|اسمك)$/;
const EMAIL_QUESTION = /\be ?mail\b|(البريد الالكتروني|الايميل|ايميل)/;
const WHATSAPP_QUESTION = /\bwhats ?app\b|(واتساب|واتس اب|الواتس)/;
const PHONE_QUESTION = /\b(phone|mobile)\b|(رقم الموبايل|رقم الهاتف|رقم التليفون|الموبايل|التليفون)/;
const SALARY_QUESTION = /\bsalary\b|(الراتب|المرتب|راتب|مرتب)/;
const EXPERIENCE_QUESTION = /\bexperience\b|(الخبره|خبره|خبرتك)/;
const BACKGROUND_QUESTION = /\b(graduat\w*|degree|faculty|university|education|qualification|major)\b|(الكليه|كليه|المؤهل|مؤهل|تخرج|تخرجت|الجامعه)/;
const RESIDENCE_QUESTION = /\b(live|living|resid\w*|address|governorate|city|current location)\b|(تسكن|تقيم|السكن|الاقامه|العنوان|المحافظه|محافظه|المدينه)/;
const WORK_PLACE_QUESTION = /\b(area|region|territory|district|work in|prefer\w*|location)\b|(المنطقه|منطقه|تعمل في|العمل في|تفضل)/;
/** Where they are now: an address, though it says "location". */
const LIVES_THERE = /\b(live|living|resid\w*|current location)\b|(تسكن|تقيم|السكن|الاقامه)/;
/** A place said in so many words. "Preferred role" has none: it asks for the job, not where. */
const NAMES_A_PLACE = /\b(area|region|territory|district|work in|location|governorate|city)\b|(المنطقه|منطقه|تعمل في|العمل في|المحافظه|محافظه|المدينه)/;

const BACKGROUND_WORDS: ReadonlyArray<[RegExp, CandidateBackgroundCode]> = [
  [/\bpharm\w*\b|صيدل/, "pharmacy"],
  [/\bvet\w*\b|بيطري/, "vet"],
  [/\bdent\w*\b|اسنان/, "dentistry"],
  [/\bscience\b|\bbsc\b|^(كليه )?(ال)?علوم$/, "science"],
  [/\bmedicine\b|^(كليه )?(ال)?طب( بشري)?$/, "medicine"],
];

/** The band an experience answer names: one of ours, or a plain number of years. */
export function experienceBand(answer: string): CandidateExperienceCode | null {
  const text = plain(answer);
  const exact = candidateExperienceCodes.find((code) => plain(candidateExperienceLabels[code]) === text);
  if (exact) return exact;
  if (/\bfresh\b|حديث التخرج|حديثي التخرج/.test(text)) return "fresh";
  if (/(less than|under|below|اقل من) (1|one|a|سنه|عام)\b|اقل من (سنه|عام)/.test(text)) return "lt_1";
  const figures = (text.match(/\d+/g) ?? []).map(Number);
  const [from, to] = figures;
  if (from === undefined || from > 50) return null;
  if (figures.length === 1) {
    if (/(more than|over|above|اكثر من)/.test(text)) return from >= 5 ? "gt_5" : from >= 3 ? "3_5" : from >= 1 ? "1_3" : "lt_1";
    return from === 0 ? "lt_1" : from < 3 ? "1_3" : from <= 5 ? "3_5" : "gt_5";
  }
  // A range is read only when it sits inside one of ours. "2 - 6 years" is nobody's band.
  if (from >= 5) return "gt_5";
  if (from >= 3 && to <= 5) return "3_5";
  if (from >= 1 && to <= 3) return "1_3";
  return from === 0 && to <= 1 ? "lt_1" : null;
}

function backgroundLabel(answer: string): string | null {
  const text = plain(answer);
  const known = BACKGROUND_WORDS.find(([pattern]) => pattern.test(text));
  return known ? candidateBackgroundLabels[known[1]] : cleanTypedAnswer(answer, BACKGROUND_OTHER_MAX);
}

function regionOf(answer: string): CandidateRegionCode | null {
  const text = plain(answer);
  const byName = candidateRegionCodes.find((code) => plain(candidateRegionLabels[code]) === text || code.toLowerCase() === text);
  return byName ?? candidateRegionForGovernorate(answer);
}

/** The answer in words: a multiple-choice answer may arrive as the option's key. */
function answerText(field: FacebookLead["fields"][number], question: FacebookFormQuestion | undefined): string {
  return field.values
    .map((value) => question?.options.find((option) => option.key === value || option.value === value)?.value ?? value)
    .join(", ")
    .trim();
}

/** The screening question this form question IS: the same key, or the same wording. */
function matchingScreeningQuestion(
  question: FacebookFormQuestion,
  screening: readonly ScreeningQuestion[],
): ScreeningQuestion | undefined {
  const key = question.key.toLowerCase();
  const label = plain(question.label);
  return screening.find((item) => item.questionKey.toLowerCase() === key || plain(item.bodyText) === label);
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * One lead, read into an applicant.
 *
 * `areaNames` is the company's own area list: an area answer is filed as an area only when it IS one, or
 * when the question asked for a place to work and the answer is no region either. `screening` is the
 * active question list for the role, so a form that asks one of our questions fills the same answer.
 */
export function readFacebookApplicant(input: {
  lead: FacebookLead;
  form: FacebookForm;
  areaNames?: readonly string[];
  screening?: readonly ScreeningQuestion[];
}): FacebookApplicant {
  const { lead, form } = input;
  const questionByKey = new Map(form.questions.map((question) => [question.key, question]));
  const areaByName = new Map((input.areaNames ?? []).map((name) => [plain(name), name]));
  const out: FacebookApplicant = {
    answers: [],
    areaName: null,
    currentEmployer: null,
    currentJobTitle: null,
    declaredBackground: null,
    email: null,
    expectedSalary: null,
    expectedSalaryFigure: null,
    experienceLabel: null,
    extraAnswers: {},
    fullName: null,
    jobTitle: null,
    phone: null,
    regionCode: null,
    regionOtherText: null,
    residence: null,
    roleFamily: null,
    unfiled: [],
    whatsapp: null,
  };
  let first: string | null = null;
  let last: string | null = null;

  /** True when the answer found its place on the record. */
  const file = (question: FacebookFormQuestion, value: string): boolean => {
    const text = plain(`${question.label} ${question.key}`);
    const label = plain(question.label);

    const ours = matchingScreeningQuestion(question, input.screening ?? []);
    if (ours) {
      const option = ours.options?.find((item) => plain(item.title) === plain(value) || item.value === value);
      const answer = ours.kind === "free_text" ? cleanExtraAnswerText(value) : (option?.title ?? null);
      if (answer) {
        out.extraAnswers[ours.questionKey] = answer;
        return true;
      }
    }
    if (!out.fullName && NAME_QUESTION.test(label)) return Boolean((out.fullName = value));
    if (!out.email && EMAIL_QUESTION.test(text) && EMAIL_SHAPE.test(value)) return Boolean((out.email = value));
    if (!out.whatsapp && WHATSAPP_QUESTION.test(text) && /\d{8}/.test(westernDigits(value))) return Boolean((out.whatsapp = westernDigits(value)));
    if (!out.phone && PHONE_QUESTION.test(text) && /\d{8}/.test(westernDigits(value))) return Boolean((out.phone = westernDigits(value)));
    if (SALARY_QUESTION.test(text)) {
      if (HELD_NOW.test(text) || out.expectedSalary) return false;
      out.expectedSalary = cleanTypedAnswer(westernDigits(value), EXPECTED_SALARY_MAX);
      out.expectedSalaryFigure = out.expectedSalary ? parseDeclaredSalaryFigure(out.expectedSalary) : null;
      return out.expectedSalary !== null;
    }
    if (EXPERIENCE_QUESTION.test(text)) {
      const band = out.experienceLabel ? null : experienceBand(value);
      if (!band) return false;
      out.experienceLabel = candidateExperienceLabels[band];
      return true;
    }
    if (BACKGROUND_QUESTION.test(text)) {
      if (out.declaredBackground) return false;
      out.declaredBackground = backgroundLabel(value);
      return out.declaredBackground !== null;
    }
    if (WORK_PLACE_QUESTION.test(text) && !LIVES_THERE.test(text) && !(ROLE_QUESTION.test(text) && !NAMES_A_PLACE.test(text))) {
      const area = areaByName.get(plain(value));
      if (area && !out.areaName) return Boolean((out.areaName = area));
      const region = regionOf(value);
      if (region && !out.regionCode) {
        out.regionCode = region;
        // "Mansoura" says more than "Delta (2)", so a place that is not the region's own name is kept too.
        if (plain(value) !== plain(candidateRegionLabels[region]) && !out.areaName) out.areaName = cleanTypedAnswer(value, AREA_OTHER_MAX);
        return true;
      }
      if (!region && !out.regionOtherText) {
        out.regionOtherText = cleanTypedAnswer(value, REGION_OTHER_MAX);
        return out.regionOtherText !== null;
      }
      return false;
    }
    // "Email address" is not where they live: an email not taken above (a second one, or one misspelt) is left unfiled.
    if (RESIDENCE_QUESTION.test(text) && !EMAIL_QUESTION.test(text)) {
      if (out.residence) return false;
      out.residence = value;
      return true;
    }
    if (ROLE_QUESTION.test(text)) {
      const title = cleanTypedAnswer(value, JOB_TITLE_OTHER_MAX);
      if (HELD_NOW.test(text)) {
        if (!title || out.currentJobTitle) return false;
        out.currentJobTitle = title;
        return true;
      }
      const family = facebookRoleFamily(value);
      if (!title || !family || out.roleFamily) return false;
      out.roleFamily = family;
      out.jobTitle = title;
      return true;
    }
    return false;
  };

  for (const field of lead.fields) {
    const question = questionByKey.get(field.name);
    const value = answerText(field, question);
    if (!value) continue;
    // A question somebody WROTE is read by its words, even when Meta keys it like one of its own.
    const standard = question?.type === "CUSTOM" ? undefined : STANDARD[field.name.toLowerCase()];
    if (standard === "email") {
      out.email = EMAIL_SHAPE.test(value) ? value : out.email;
      continue;
    }
    if (standard === "phone") {
      out.phone = westernDigits(value);
      continue;
    }
    if (standard === "name") {
      out.fullName = value;
      continue;
    }
    if (standard === "first" || standard === "last") {
      if (standard === "first") first = value;
      else last = value;
      continue;
    }
    const asked = question ?? { key: field.name, label: readableKey(field.name), options: [], type: "CUSTOM" };
    const answer = { label: asked.label, value };
    out.answers.push(answer);
    if (standard === "whatsapp") out.whatsapp = westernDigits(value);
    else if (standard === "residence") out.residence = out.residence ?? value;
    else if (standard === "employer") out.currentEmployer = value;
    else if (standard === "current_title") out.currentJobTitle = value;
    else if (!file(asked, value)) out.unfiled.push(answer);
  }

  out.fullName = out.fullName ?? ([first, last].filter(Boolean).join(" ") || null);
  if (!out.roleFamily) {
    out.roleFamily = facebookFormRole(form.name);
    // The form's name is the advert's wording, not theirs, so the job reads as our own name for it.
    out.jobTitle = out.roleFamily && out.roleFamily !== "other" ? candidateRoleFamilyLabels[out.roleFamily] : null;
  }
  return out;
}

// ── What the connection last said, for the screen ────────────────────────────────────────────────

export const FACEBOOK_LEADS_STATUS_KEY = "facebook_leads_status";

export type FacebookLeadsStatus = {
  /** When Phoenix last asked Meta, and what went wrong if it did. */
  checkedAt: string;
  error: string | null;
  /** Checks in a row that failed. Zero while it works. */
  failures: number;
  pageName: string | null;
  /** Meta tells Phoenix at once. False = applicants still arrive, up to ten minutes later. */
  instant: boolean;
  instantNote: string | null;
  hiringForms: string[];
  otherForms: string[];
  /** Every lead made up to here has been fetched. */
  coveredUntil: string;
};

export function readFacebookLeadsStatus(raw: unknown): FacebookLeadsStatus | null {
  const value = record(raw);
  const checkedAt = metaTime(value?.checkedAt);
  const coveredUntil = metaTime(value?.coveredUntil);
  if (!value || !checkedAt || !coveredUntil) return null;
  const names = (list: unknown) => (Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []);
  return {
    checkedAt,
    coveredUntil,
    error: words(value.error),
    failures: typeof value.failures === "number" ? value.failures : 0,
    hiringForms: names(value.hiringForms),
    instant: value.instant === true,
    instantNote: words(value.instantNote),
    otherForms: names(value.otherForms),
    pageName: words(value.pageName),
  };
}
