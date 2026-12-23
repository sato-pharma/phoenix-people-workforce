import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import JSZip from "jszip";

import { GET as webhookHandshake, POST as webhookPost } from "../app/api/webhooks/facebook/route.ts";
import { ingestInboundCv, type InboundCvIntakeInput } from "../src/lib/recruitment/inbound/cv-intake-service.ts";
import { facebookApplicantForCv, sameApplicantName } from "../src/lib/recruitment/inbound/facebook-cv-join.ts";
import { hiringFormDraft, readFacebookHiringForms } from "../src/lib/recruitment/inbound/facebook-form-draft.ts";
import { makeFacebookHiringForms } from "../src/lib/recruitment/inbound/facebook-form-maker.ts";
import { checkFacebookLeads, FACEBOOK_LEADS_CALLBACK_URL, runFacebookLeadCheck } from "../src/lib/recruitment/inbound/facebook-lead-catch-up.ts";
import {
  ensureInstantFacebookLeads,
  FacebookGraphError,
  listFacebookForms,
  metaFetchWithin,
  readFacebookLead,
} from "../src/lib/recruitment/inbound/facebook-lead-graph.ts";
import { ingestFacebookLead } from "../src/lib/recruitment/inbound/facebook-lead-intake.ts";
import {
  experienceBand,
  facebookFormRole,
  facebookLeadsConfig,
  facebookRoleFamily,
  formPurposeUnclear,
  isHiringForm,
  isMetaTestLead,
  parseFacebookForm,
  parseFacebookLead,
  parseFacebookLeadDelivery,
  readFacebookApplicant,
  readFacebookLeadsStatus,
  type FacebookLeadsConfig,
} from "../src/lib/recruitment/inbound/facebook-lead-parse.ts";
import { MATCH_REASON_LABEL } from "../src/lib/recruitment/inbound/recruitment-notify.ts";
import { decideWhatsAppCvFollowUps } from "../src/lib/recruitment/inbound/whatsapp-cv-follow-ups.ts";
import { invalidateQuestionPromptCache } from "../src/lib/recruitment/inbound/whatsapp-question-prompts-store.ts";
import { resetPlacementAreaCache } from "../src/lib/recruitment/workspace/placements-db.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Facebook lead forms (owner, 22 Dec 2026: "someone who taps a hiring ad becomes a candidate at once").
 *
 * What must hold:
 *   1. a hiring form's applicant becomes ONE candidate, however many times Meta or the worker repeats it;
 *   2. a buyer on a product form, and Meta's own test lead, never become a candidate, and nothing about
 *      them is stored;
 *   3. nobody's place is guessed: two jobs in a form's name file nobody, and where a person LIVES is
 *      never the region they asked to work in;
 *   4. the check's mark moves only after every form was read, so an outage never skips an applicant;
 *   5. an applicant for an HR seat is read as one however the title is written, because Talent Acquisition
 *      is never shown them; and a phone number is never the arrival's sender, because the WhatsApp bot would
 *      take the record for that number's own;
 *   6. a long outage, a slow Meta or one unreadable form costs time, never an applicant, and never holds up
 *      the emailed and WhatsApp CVs;
 *   7. the key never appears in an address or in a message, and another system's callback is left alone;
 *   8. the CV they then send on WhatsApp joins their form's record only when the number, the name and an open
 *      record with no CV all agree. A number alone never joins two people (owner, 30 Aug and 23 Dec 2026).
 *      The name is the CV's own, never the chat's, and a CV that prints somebody else's contacts is theirs.
 *   9. Phoenix makes one form for each open job title (owner, 23 Dec 2026: "AUTOMATE THAT"), once for ever: never
 *      one that is on the Page already, never one it made before, never two at once, never before the Page
 *      accepted Meta's terms, and never at the cost of a lead. What it asks, it can read back.
 */

const PAGE = "111000111000";
const FORM = "222000222000";
const LEAD = "333000333000";
const TOKEN = "stand-in-facebook-key";
const SECRET = "stand-in-app-secret";
const VERIFY = "stand-in-verify-word";

const config: FacebookLeadsConfig = { accessToken: TOKEN, appSecret: SECRET, pageId: PAGE, verifyToken: VERIFY };
const env = {
  FACEBOOK_LEADS_ACCESS_TOKEN: TOKEN,
  FACEBOOK_LEADS_APP_SECRET: SECRET,
  FACEBOOK_LEADS_PAGE_ID: PAGE,
  FACEBOOK_LEADS_VERIFY_TOKEN: VERIFY,
};

const custom = (key: string, label: string, options?: Array<{ key: string; value: string }>) => ({ key, label, options, type: "CUSTOM" });

const HIRING_FORM = {
  id: FORM,
  name: "Medical Representative - Apply now",
  questions: [
    { key: "full_name", label: "Full name", type: "FULL_NAME" },
    { key: "phone_number", label: "Phone number", type: "PHONE" },
    { key: "email", label: "Email", type: "EMAIL" },
    { key: "city", label: "City", type: "CITY" },
    custom("region", "Which region do you want to work in?", [
      { key: "cairo_key", value: "Cairo" },
      { key: "giza_key", value: "Giza" },
    ]),
    custom("experience", "Years of experience"),
    custom("salary", "Expected salary"),
    custom("car", "Do you own a car?"),
  ],
};

const HIRING_LEAD = {
  ad_name: "Medical reps December",
  created_time: "2026-12-22T21:00:00+0000",
  field_data: [
    { name: "full_name", values: ["Stand In Applicant"] },
    { name: "phone_number", values: ["+20 100 000 0001"] },
    { name: "email", values: ["applicant@example.test"] },
    { name: "city", values: ["Mansoura"] },
    { name: "region", values: ["cairo_key"] },
    { name: "experience", values: ["٤ سنوات"] },
    { name: "salary", values: ["15000"] },
    { name: "car", values: ["Yes"] },
  ],
  form_id: FORM,
  id: LEAD,
  platform: "ig",
};

const form = (raw: unknown) => {
  const parsed = parseFacebookForm(raw);
  assert.ok(parsed, "the form must be readable");
  return parsed;
};
const lead = (raw: unknown) => {
  const parsed = parseFacebookLead(raw);
  assert.ok(parsed, "the lead must be readable");
  return parsed;
};

type Call = { path: string; url: string; init: RequestInit };

/** Meta, from memory. A path answers its body, or `{ status, body }` for a refusal. */
function meta(answers: Record<string, unknown | ((call: Call) => unknown)>) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    const path = url.replace(/^https:\/\/graph\.facebook\.com\/[^/]+\//, "");
    const call = { init, path, url };
    calls.push(call);
    const key = Object.keys(answers).find((prefix) => path.startsWith(prefix));
    const found = key === undefined ? undefined : answers[key];
    const answer = typeof found === "function" ? (found as (call: Call) => unknown)(call) : found;
    const refusal = answer as { status?: number; body?: unknown } | undefined;
    const status = answer === undefined ? 404 : (refusal?.status ?? 200);
    const body = answer === undefined ? { error: { code: 100, message: `nothing at ${path}` } } : refusal?.status ? refusal.body : answer;
    return { json: async () => body, ok: status < 400, status };
  };
  return { calls, fetcher };
}

const PAGE_ANSWER = { access_token: "page-key", id: PAGE, name: "Stand-in Page" };

function world(): StandIn {
  return {
    failWrites: {
      // The table's own unique key: one event per channel and message.
      ats_cv_intake_events: (seen) => {
        if (seen.method !== "POST") return null;
        const row = seen.body as Row;
        const held = (standInTables.current.ats_cv_intake_events ?? []).some(
          (event) => event.channel === row.channel && event.provider_message_id === row.provider_message_id,
        );
        return held ? { body: { code: "23505", message: "duplicate key value" }, status: 409 } : null;
      },
    },
    tables: {
      ats_candidate_placements: [],
      ats_candidates: [],
      ats_cv_intake_events: [],
      ats_inbound_intake_queue: [],
      ats_recruitment_settings: [],
      ats_whatsapp_screening_questions: [],
      au_v_canonical_areas: [{ area_code: "CA-01", area_name: "Nasr City", code_region_code: "CA", is_active: true }],
    },
  };
}
const standInTables: { current: StandIn["tables"] } = { current: {} };

async function inWorld(body: (standIn: StandIn) => Promise<void>) {
  const standIn = world();
  standInTables.current = standIn.tables;
  await withPostgrestStandIn(standIn, () => body(standIn), { env, resets: [resetPlacementAreaCache] });
}

const payload = { createdAt: null, formId: FORM, kind: "facebook" as const, leadId: LEAD, pageId: PAGE };
const metaWith = (rawForm: unknown, rawLead: unknown) => meta({ [`${PAGE}?`]: PAGE_ANSWER, [`${FORM}?`]: rawForm, [`${LEAD}?`]: rawLead });

function readsAForm() {
  // Hiring or selling. A buyer is never a candidate, so a form that says neither is not hiring.
  for (const name of ["We are hiring", "Medical Representative", "مطلوب مندوب دعاية طبية", "وظائف ساتو", "District Manager Cairo", "رئيس قسم الموارد البشرية", "Satoslim jobs"]) {
    assert.equal(isHiringForm({ name, questions: [] }), true, `"${name}" is a hiring form`);
  }
  for (const name of ["Satoslim offer", "Order now", "عرض ساتوسليم", "Free consultation", "Untitled form 22/12", "Satoslim application form", "Pharmacy registration", "تسجيل الصيدليات", "استشر أخصائي التغذية", "استشارة طبيب", "عرض للصيدليات", "المنتج المطلوب"]) {
    assert.equal(isHiringForm({ name, questions: [] }), false, `"${name}" is not a hiring form`);
  }
  // What a buyer is asked, and what only an applicant is asked.
  const asks = (label: string) => isHiringForm(form({ id: FORM, name: "Untitled", questions: [custom("q", label)] }));
  for (const label of ["الكمية المطلوبة", "العنوان (مطلوب)", "What is your job?", "ما هي وظيفتك؟", "What position do you hold?", "Which offer do you want to apply for?"]) {
    assert.equal(asks(label), false, `"${label}" is asked of buyers`);
  }
  for (const label of ["ما الوظيفة المتقدم لها؟", "الراتب المتوقع", "عدد سنوات الخبرة", "Expected salary", "Which role are you interested in?"]) {
    assert.equal(asks(label), true, `"${label}" is asked of applicants`);
  }
  // A doubtful form is somebody's question; a form that plainly sells is nobody's.
  assert.equal(formPurposeUnclear({ name: "Untitled form 22/12", questions: [] }), true);
  assert.equal(formPurposeUnclear({ name: "عرض ساتوسليم", questions: [] }), false);
  assert.equal(formPurposeUnclear({ name: "We are hiring", questions: [] }), false);

  for (const [title, family] of [
    ["مدير الموارد البشرية", "human_resources"],
    ["أخصائي الموارد البشرية", "human_resources"],
    ["الموارد البشرية", "human_resources"],
    ["منسق موارد بشرية", "human_resources"],
    ["رئيس قسم الموارد البشرية", "hr_section_head"],
    ["اخصائي مرتبات", "personnel"],
    ["محاسب الرواتب", "personnel"],
    ["مسئول شئون العاملين", "personnel"],
    ["أخصائي التوظيف", "talent_acquisition"],
    ["محاسب", "finance"],
    ["مندوب دعاية طبية برواتب مجزية", "medical_rep"],
  ] as const) {
    assert.equal(facebookRoleFamily(title), family, `"${title}" is ${family}`);
  }

  const askedAJob = form({ id: FORM, name: "Untitled", questions: [custom("q", "Which position are you applying for?")] });
  assert.equal(isHiringForm(askedAJob), true, "a form that asks which job is a hiring form whatever its name");
  const standardTitle = form({ id: FORM, name: "Satoslim offer", questions: [{ key: "job_title", label: "Job title", type: "JOB_TITLE" }] });
  assert.equal(isHiringForm(standardTitle), false, "Meta's own Job title box does not make a product form a hiring one");

  assert.equal(facebookFormRole("Medical Representative - Apply now"), "medical_rep");
  assert.equal(facebookFormRole("مطلوب مندوب دعاية طبية"), "medical_rep");
  assert.equal(facebookFormRole("Medical Representative & District Manager"), null, "two jobs in one name file nobody");
  assert.equal(facebookFormRole("We are hiring"), null);
}

function readsAnApplicant() {
  const person = readFacebookApplicant({ areaNames: ["Nasr City"], form: form(HIRING_FORM), lead: lead(HIRING_LEAD) });
  assert.equal(person.fullName, "Stand In Applicant");
  assert.equal(person.email, "applicant@example.test");
  assert.equal(person.phone, "+20 100 000 0001");
  assert.equal(person.roleFamily, "medical_rep");
  assert.equal(person.regionCode, "CA", "a multiple-choice answer arrives as its key and is read as its words");
  assert.equal(person.residence, "Mansoura", "where they live is their residence");
  assert.equal(person.areaName, null, "and never the area they asked for");
  assert.equal(person.experienceLabel, "3 - 5 years", "an Arabic figure is a figure");
  assert.equal(person.expectedSalaryFigure, 15000);
  assert.deepEqual(person.unfiled, [{ label: "Do you own a car?", value: "Yes" }], "an answer with no home is kept, never dropped");

  const livesIn = readFacebookApplicant({
    form: form({ id: FORM, name: "We are hiring", questions: [custom("where", "Which area do you live in?")] }),
    lead: lead({ field_data: [{ name: "where", values: ["Giza"] }], id: LEAD }),
  });
  assert.equal(livesIn.regionCode, null, "a question about where somebody LIVES never files them there");
  assert.equal(livesIn.residence, "Giza");
  assert.equal(livesIn.roleFamily, null);

  const wantsArea = readFacebookApplicant({
    areaNames: ["Nasr City"],
    form: form({ id: FORM, name: "We are hiring", questions: [custom("where", "Preferred area")] }),
    lead: lead({ field_data: [{ name: "where", values: ["nasr city"] }], id: LEAD }),
  });
  assert.equal(wantsArea.areaName, "Nasr City", "an area is filed in the company's own spelling");

  const heldNow = readFacebookApplicant({
    form: form({ id: FORM, name: "We are hiring", questions: [custom("now", "What is your job?"), custom("pay", "Current salary")] }),
    lead: lead({ field_data: [{ name: "now", values: ["Medical Representative"] }, { name: "pay", values: ["9000"] }], id: LEAD }),
  });
  assert.equal(heldNow.roleFamily, null, "the job they hold now is not the job they asked for");
  assert.equal(heldNow.currentJobTitle, "Medical Representative");
  assert.equal(heldNow.expectedSalary, null, "nor is what they earn now what they expect");

  assert.equal(experienceBand("Fresh graduate"), "fresh");
  assert.equal(experienceBand("اقل من سنة"), "lt_1");
  assert.equal(experienceBand("1-3 years"), "1_3");
  assert.equal(experienceBand("2 - 6 years"), null, "a range across two bands is not guessed");

  assert.equal(isMetaTestLead(lead({ field_data: [{ name: "email", values: ["<test lead: dummy data for email>"] }], id: LEAD })), true);
  assert.equal(isMetaTestLead(lead(HIRING_LEAD)), false);
}

function readsADelivery() {
  const change = (value: Record<string, unknown>, field = "leadgen") => ({ field, value });
  const delivery = {
    entry: [
      {
        changes: [
          change({ created_time: 1_766_437_200, form_id: FORM, leadgen_id: LEAD, page_id: PAGE }),
          change({ form_id: FORM, leadgen_id: "444000444000", page_id: "999000999000" }),
          change({ item: "comment" }, "feed"),
        ],
        id: PAGE,
      },
    ],
    object: "page",
  };
  const read = parseFacebookLeadDelivery(delivery, PAGE);
  assert.deepEqual(read.notices.map((notice) => notice.leadId), [LEAD], "only a lead on our own Page is taken");
  assert.equal(read.ignored, 2);
  assert.deepEqual(parseFacebookLeadDelivery({ object: "instagram" }, PAGE), { ignored: 0, notices: [] });
  assert.equal(parseFacebookLead({ id: "../me" }), null, "an id is digits, so nothing else reaches an address");
  assert.equal(facebookLeadsConfig({ FACEBOOK_LEADS_ACCESS_TOKEN: TOKEN }), null, "half a connection is no connection");
  assert.equal(readFacebookLeadsStatus({ checkedAt: "x" }), null);
}

async function asksMeta() {
  const page = { id: PAGE, name: null, token: TOKEN };

  // Without ads access Meta refuses the advert's names. The applicant still comes in.
  const noAds = meta({
    [`${LEAD}?`]: (call: Call) =>
      call.path.includes("ad_name") ? { body: { error: { code: 200, message: "no ads permission" } }, status: 403 } : HIRING_LEAD,
  });
  assert.equal((await readFacebookLead(LEAD, page, noAds.fetcher)).id, LEAD);
  assert.equal(noAds.calls.length, 2);
  assert.ok(noAds.calls.every((call) => !call.url.includes(TOKEN)), "the key is never in an address");

  const leaky = meta({ [`${PAGE}/leadgen_forms`]: { body: { error: { code: 190, message: `Bad key ${TOKEN}` } }, status: 400 } });
  await assert.rejects(listFacebookForms(page, leaky.fetcher), (error: unknown) => {
    assert.ok(error instanceof FacebookGraphError);
    assert.ok(!error.message.includes(TOKEN), "a message from Meta never carries the key");
    return true;
  });

  const endless = meta({ [`${PAGE}/leadgen_forms`]: { data: [], paging: { cursors: { after: "x" }, next: "https://more" } } });
  await assert.rejects(listFacebookForms(page, endless.fetcher), /longer than/, "a list too long is refused, never cut");

  const subscriptions = (callback: string | null) => ({
    "app?": { id: "555000555000" },
    "555000555000/subscriptions": (call: Call) =>
      call.init.method === "POST" ? { success: true } : { data: callback ? [{ active: true, callback_url: callback, fields: [{ name: "feed" }], object: "page" }] : [] },
    [`${PAGE}/subscribed_apps`]: (call: Call) =>
      call.init.method === "POST" ? { success: true } : { data: [{ id: "555000555000", subscribed_fields: ["feed"] }] },
  });
  const elsewhere = meta(subscriptions("https://elsewhere.example.test/hook"));
  const note = await ensureInstantFacebookLeads(config, page, FACEBOOK_LEADS_CALLBACK_URL, elsewhere.fetcher);
  assert.match(String(note), /another address/);
  assert.equal(elsewhere.calls.filter((call) => call.init.method === "POST").length, 0, "another system's address is left alone");

  const fresh = meta(subscriptions(FACEBOOK_LEADS_CALLBACK_URL));
  assert.equal(await ensureInstantFacebookLeads(config, page, FACEBOOK_LEADS_CALLBACK_URL, fresh.fetcher), null);
  const sent = fresh.calls.filter((call) => call.init.method === "POST").map((call) => String(call.init.body));
  assert.equal(sent.length, 2);
  assert.ok(sent.every((body) => body.includes("feed%2Cleadgen")), "what was already switched on stays on");
}

async function neverWaitsForEver() {
  let time = 0;
  const seen: RequestInit[] = [];
  const within = metaFetchWithin(
    1_000,
    async (_url, init) => {
      seen.push(init);
      time += 600;
      return { json: async () => ({}), ok: true, status: 200 };
    },
    () => time,
  );
  await within("https://meta.test/1", {});
  await within("https://meta.test/2", {});
  assert.ok(seen.every((init) => init.signal instanceof AbortSignal), "every request carries what is left of the time");
  await assert.rejects(within("https://meta.test/3", {}), /time for Meta is used up/);
  assert.equal(seen.length, 2, "and nothing is asked once it is used up");
}

async function survivesAnOutage() {
  await inWorld(async (standIn) => {
    const now = new Date("2026-12-22T22:00:00.000Z");
    const broken = { id: "777000777000", name: "Hiring in Giza", questions: [] };
    const answers = {
      [`${PAGE}?`]: PAGE_ANSWER,
      [`${PAGE}/leadgen_forms`]: { data: [broken, HIRING_FORM] },
      [`${FORM}/leads`]: { data: [{ created_time: "2026-12-22T21:00:00+0000", id: LEAD }] },
      [`${broken.id}/leads`]: { body: { error: { code: 100, message: "no such form" } }, status: 400 },
    };
    const first = await checkFacebookLeads(config, null, now, meta(answers).fetcher);
    assert.equal(first.queued, 1, "one form that cannot be read never holds up the next one");
    assert.match(String(first.status.error), /"Hiring in Giza" could not be read: no such form/);
    assert.equal(first.status.coveredUntil, "2026-12-21T22:00:00.000Z", "and the mark still waits for it");

    const [row] = standIn.tables.ats_inbound_intake_queue;
    assert.equal(row.max_attempts, 12, "a lead outlasts an outage a CV would not");
    Object.assign(row, { attempts: 12, last_error: "down", status: "done" });
    assert.equal((await checkFacebookLeads(config, null, now, meta(answers).fetcher)).queued, 0, "a lead already brought in stays as it is");
    assert.equal(row.status, "done");
    Object.assign(row, { status: "dead" });
    assert.equal((await checkFacebookLeads(config, null, now, meta(answers).fetcher)).queued, 1);
    const [again] = standIn.tables.ats_inbound_intake_queue;
    assert.deepEqual([again.status, again.attempts, again.last_error], ["queued", 0, null], "a lead that ran out of attempts starts again");
  });
}

async function checksRegularly() {
  await inWorld(async (standIn) => {
    const now = new Date("2026-12-22T22:00:00.000Z");
    const previous = readFacebookLeadsStatus({ checkedAt: "2026-12-22T20:00:00.000Z", coveredUntil: "2026-12-22T20:00:00.000Z", failures: 1 });
    const productForm = { id: "666000666000", name: "Satoslim offer", questions: [] };
    const base = { [`${PAGE}?`]: PAGE_ANSWER, [`${PAGE}/leadgen_forms`]: { data: [HIRING_FORM, productForm] } };

    const down = meta({ ...base, [`${FORM}/leads`]: { body: { error: { code: 1, message: "try later" } }, status: 500 } });
    const failed = await checkFacebookLeads(config, previous, now, down.fetcher);
    assert.equal(failed.status.coveredUntil, "2026-12-22T20:00:00.000Z", "the mark stays where the last good check ended");
    assert.equal(failed.status.failures, 2);
    assert.match(String(failed.status.error), /try later/);

    const up = meta({ ...base, [`${FORM}/leads`]: { data: [{ created_time: "2026-12-22T21:00:00+0000", id: LEAD }] } });
    const good = await checkFacebookLeads(config, failed.status, now, up.fetcher);
    assert.equal(good.status.error, null);
    assert.equal(good.status.failures, 0);
    assert.equal(good.status.coveredUntil, now.toISOString());
    assert.deepEqual(good.status.hiringForms, [HIRING_FORM.name]);
    assert.deepEqual(good.status.otherForms, ["Satoslim offer"]);
    assert.equal(good.queued, 1);
    assert.ok(!up.calls.some((call) => call.path.startsWith("666000666000")), "a product form's buyers are never even read");
    const asked = up.calls.find((call) => call.path.startsWith(`${FORM}/leads`));
    assert.ok(decodeURIComponent(asked?.path ?? "").includes(String(Date.parse("2026-12-22T19:00:00Z") / 1000)), "it looks an hour back past the mark");

    assert.equal((await checkFacebookLeads(config, good.status, now, up.fetcher)).queued, 0, "the same lead is queued once");
    assert.equal(standIn.tables.ats_inbound_intake_queue.length, 1);
    assert.ok(!JSON.stringify(standIn.tables.ats_inbound_intake_queue).includes("example.test"), "the queue holds ids, never answers");
  });
}

async function makesOneCandidate() {
  await inWorld(async (standIn) => {
    const { tables } = standIn;
    const facebook = metaWith(HIRING_FORM, HIRING_LEAD);
    const first = await ingestFacebookLead(payload, facebook.fetcher);
    assert.equal(first.outcome, "candidate_created");
    assert.equal(tables.ats_candidates.length, 1);
    const [person] = tables.ats_candidates;
    assert.equal(person.source, "facebook");
    assert.equal(person.full_name, "Stand In Applicant");
    assert.equal(person.declared_role_family, "medical_rep");
    assert.equal(person.preferred_region_code, "CA");
    assert.match(String(person.notes), /Do you own a car\?: Yes/);
    assert.deepEqual(
      tables.ats_candidate_placements.map((row) => [row.role_tab, row.placed_by, row.region_code]),
      [["medical_rep", "facebook", "CA"]],
    );
    assert.equal(tables.ats_cv_intake_events[0].outcome, "candidate_created");
    assert.equal(tables.ats_cv_intake_events[0].candidate_id, person.id);

    assert.equal((await ingestFacebookLead(payload, facebook.fetcher)).outcome, "ignored_duplicate");
    assert.equal(tables.ats_candidates.length, 1, "Meta repeating itself never makes a second candidate");
  });

  // The answers could not be saved the first time. The retry carries on with the same person.
  await inWorld(async (standIn) => {
    const { tables } = standIn;
    const facebook = metaWith(HIRING_FORM, { ...HIRING_LEAD, field_data: HIRING_LEAD.field_data.filter((field) => field.name !== "email") });
    standIn.failWrites = {
      ...standIn.failWrites,
      ats_candidates: (seen) => (seen.method === "PATCH" ? { body: { code: "57014", message: "timed out" }, status: 500 } : null),
    };
    await assert.rejects(ingestFacebookLead(payload, facebook.fetcher));
    assert.equal(tables.ats_cv_intake_events[0].outcome, "error");
    delete standIn.failWrites.ats_candidates;
    await ingestFacebookLead(payload, facebook.fetcher);
    assert.equal(tables.ats_candidates.length, 1, "a retry never makes a second person, even with no email to match on");
    assert.equal(tables.ats_candidates[0].declared_role_family, "medical_rep");
    assert.equal(tables.ats_cv_intake_events[0].sender_identifier, "facebook", "a phone number is never the sender: the bot reads that as a WhatsApp conversation");
    assert.equal(tables.ats_candidates[0].phone, "+20 100 000 0001", "their number is on their own record");
  });

  // Somebody already on file, whose first attempt failed half way, is still somebody already on file.
  await inWorld(async (standIn) => {
    const { tables } = standIn;
    await ingestFacebookLead(payload, metaWith(HIRING_FORM, HIRING_LEAD).fetcher);
    const second = "888000888000";
    const again = meta({ [`${PAGE}?`]: PAGE_ANSWER, [`${FORM}?`]: HIRING_FORM, [`${second}?`]: { ...HIRING_LEAD, id: second } });
    standIn.failWrites = {
      ...standIn.failWrites,
      ats_candidates: (seen) => (seen.method === "PATCH" ? { body: { code: "57014", message: "timed out" }, status: 500 } : null),
    };
    tables.ats_candidates[0].preferred_region_code = null;
    await assert.rejects(ingestFacebookLead({ ...payload, leadId: second }, again.fetcher));
    delete standIn.failWrites.ats_candidates;
    const retried = await ingestFacebookLead({ ...payload, leadId: second }, again.fetcher);
    assert.equal(retried.outcome, "candidate_matched", "the retry remembers they were already on file");
    assert.equal(retried.matchReason, "email");
    assert.equal(tables.ats_candidates.length, 1);
  });
}

async function leavesTheRestAlone() {
  // A buyer, and Meta's own test: recorded by form name, and nothing about the person.
  for (const [rawForm, rawLead] of [
    [{ ...HIRING_FORM, name: "Satoslim offer", questions: HIRING_FORM.questions.slice(0, 3) }, HIRING_LEAD],
    [HIRING_FORM, { ...HIRING_LEAD, field_data: [{ name: "full_name", values: ["<test lead: dummy data for full_name>"] }] }],
  ]) {
    await inWorld(async ({ tables }) => {
      const result = await ingestFacebookLead(payload, metaWith(rawForm, rawLead).fetcher);
      assert.equal(result.outcome, "ignored_no_attachment");
      assert.equal(tables.ats_candidates.length, 0);
      assert.doesNotMatch(JSON.stringify(tables), /Stand In Applicant|example\.test|100 000 0001/, "nothing about them is stored");
    });
  }

  await inWorld(async ({ tables }) => {
    const nameless = { ...HIRING_LEAD, field_data: [{ name: "full_name", values: ["Stand In Applicant"] }] };
    const result = await ingestFacebookLead(payload, metaWith(HIRING_FORM, nameless).fetcher);
    assert.equal(result.outcome, "ignored_unsupported_attachment", "nobody can call a person with no number and no email");
    assert.match(String(tables.ats_cv_intake_events[0].error_message), /no phone number and no email/);
    assert.equal(tables.ats_candidates.length, 0);
  });

  // Two jobs in one form: a candidate, filed by nobody, waiting in Needs placing.
  await inWorld(async ({ tables }) => {
    const twoJobs = { ...HIRING_FORM, name: "Medical Representative & District Manager" };
    await ingestFacebookLead(payload, metaWith(twoJobs, HIRING_LEAD).fetcher);
    assert.equal(tables.ats_candidates.length, 1);
    assert.equal(tables.ats_candidates[0].declared_role_family ?? null, null);
    assert.equal(tables.ats_candidate_placements.length, 0);
  });
}

function knowsOneName() {
  for (const [form, cv] of [
    ["Mohamed Hassan", "MUHAMMAD AHMED ALI HASSAN"],
    ["محمد حسن", "Mohamed Ahmed Hassan"],
    ["Youssef Abd El Rahman", "يوسف عبدالرحمن محمود"],
    ["أحمد السيد", "احمد محمد سيد"],
    ["Dr. Sara Ibrahim", "Sara Ibrahim Fathy"],
  ]) {
    assert.ok(sameApplicantName(form, cv) && sameApplicantName(cv, form), `${form} is ${cv}`);
  }
  for (const [form, cv] of [
    ["Ahmed Mohamed Ali", "Mahmoud Mohamed Ali"], // brothers on one handset
    ["Mohamed Ali", "Ahmed Mohamed Ali"], // a father and his son
    ["محمد علي", "Mahmoud Ali"],
    ["Sayed Mohamed", "Saeed Mohamed"],
    ["Mohamed Hassan Ali", "Mohamed Ali Hassan"],
    ["Mohamed Hassan", "Mohamed Ibrahim"],
    ["Mohamed", "Mohamed Hassan"], // one word is no name
    ["", "Mohamed Hassan"],
  ]) {
    assert.ok(!sameApplicantName(form, cv) && !sameApplicantName(cv, form), `${form} is not ${cv}`);
  }
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A CV nobody can read, so the name is the file's own: no reader, no model, no waiting. */
const whatsAppCv = (over: Partial<InboundCvIntakeInput> = {}): InboundCvIntakeInput => ({
  attachment: { bytes: Buffer.from("not a readable document"), fileName: "Stand In Applicant CV.docx", mimeType: DOCX },
  candidate: { email: null, fullName: "Somebody's handset", phone: "+201000000001" },
  channel: "whatsapp",
  identitySource: "sender",
  providerMessageId: "wamid.stand-in",
  senderIdentifier: "+201000000001",
  ...over,
});

/** A real Word file, so the real reader says whose name, number and email are on it. */
async function wordCv(fileName: string, ...lines: string[]): Promise<Partial<InboundCvIntakeInput>> {
  const zip = new JSZip();
  const part = (name: string, type: string) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`;
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${part("word/document.xml", "wordprocessingml.document.main")}</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  const text = [...lines, "Education", "Bachelor of Pharmacy, Cairo University, 2019", "Work Experience", "Medical Representative, Stand In Pharma, 2020 - 2024", "Skills", "Communication and planning"];
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text.map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);
  return { attachment: { bytes: await zip.generateAsync({ type: "nodebuffer" }), fileName, mimeType: DOCX } };
}

async function joinsTheirWhatsAppCv() {
  type Case = { input?: Partial<InboundCvIntakeInput>; before?: (standIn: StandIn) => void };
  const afterTheForm = (body: (standIn: StandIn) => Promise<void>, before?: Case["before"], answers: unknown = HIRING_LEAD) =>
    inWorld(async (standIn) => {
      Object.assign(standIn.tables, { ats_cv_extractions: [], ats_files: [] });
      standIn.storage = () => ({ body: { Id: "stand-in", Key: "stand-in" }, status: 200 });
      await ingestFacebookLead(payload, metaWith(HIRING_FORM, answers).fetcher);
      before?.(standIn);
      await body(standIn);
    });

  await afterTheForm(async ({ tables }) => {
    const joined = await ingestInboundCv(whatsAppCv());
    assert.equal(joined.outcome, "candidate_matched");
    assert.equal(joined.matchReason, "facebook_applicant");
    assert.equal(tables.ats_candidates.length, 1, "one person, not two");
    const [person] = tables.ats_candidates;
    assert.equal(joined.candidateId, person.id);
    assert.equal(tables.ats_files[0].candidate_id, person.id, "their CV is on the record their form made");
    assert.equal(person.full_name, "Stand In Applicant");
    assert.equal(person.source, "facebook");
    assert.equal(tables.ats_cv_intake_events.find((event) => event.channel === "whatsapp")?.match_reason, "facebook_applicant");

    // The record holds a CV now, so a different document from that number is nobody's by itself.
    const other = { ...whatsAppCv().attachment!, bytes: Buffer.from("another document") };
    const second = await ingestInboundCv(whatsAppCv({ attachment: other, providerMessageId: "wamid.second" }));
    assert.equal(second.outcome, "candidate_created", "a record with a CV is never joined on a number");
  });

  // The file could not be stored the first time. The retry carries on with the same person, for the same reason.
  await afterTheForm(async (standIn) => {
    const stored = standIn.storage;
    standIn.storage = () => ({ body: { message: "down" }, status: 500 });
    assert.equal((await ingestInboundCv(whatsAppCv({ reclaim: true }))).outcome, "error");
    standIn.storage = stored;
    const retried = await ingestInboundCv(whatsAppCv({ reclaim: true }));
    assert.equal(retried.outcome, "candidate_matched");
    assert.equal(retried.matchReason, "facebook_applicant");
    assert.equal(standIn.tables.ats_candidates.length, 1);
  });

  // The number they gave as their WhatsApp, typed with spaces, while their phone is another one.
  const twoNumbers = {
    ...HIRING_LEAD,
    field_data: [
      { name: "full_name", values: ["ستاند ان"] },
      { name: "phone_number", values: ["01200000002"] },
      { name: "whatsapp_number", values: ["٠١٠٠ ٠٠٠ ٠٠٠١"] },
    ],
  };
  await afterTheForm(
    async ({ tables }) => {
      // An Arabic form and an English CV are only alike, and the number printed on the CV settles it.
      tables.ats_candidates[0].full_name = "محمد حسن";
      const cv = await wordCv("CV.docx", "Mohamed Ahmed Hassan", "Mobile: 01000000001", "stand.in@example.test");
      assert.equal((await ingestInboundCv(whatsAppCv(cv))).matchReason, "facebook_applicant");
      assert.equal(tables.ats_candidates.length, 1);
      assert.equal(tables.ats_candidates[0].email, "stand.in@example.test", "the email the form never asked for is read off their CV");
      assert.equal(tables.ats_candidates[0].full_name, "محمد حسن", "their name stays as they typed it");
    },
    undefined,
    twoNumbers,
  );

  for (const [why, lines, forwarded] of [
    ["forwarded from another chat, their own number on the page", ["Mobile: +20 100 000 0001"], true],
    ["a second number, their own email on the page", ["Mobile: 01200000009", "applicant@example.test"], false],
    ["no number and no email on the page at all", [], false],
  ] as const) {
    await afterTheForm(async () => {
      const cv = await wordCv("CV.docx", "Stand In Applicant", ...lines);
      assert.equal((await ingestInboundCv(whatsAppCv({ ...cv, rawMetadata: { forwarded } }))).matchReason, "facebook_applicant", why);
    });
  }

  // A photo the reader was unsure of: a number that is not theirs still speaks against, and theirs is not yet proof.
  await afterTheForm(async ({ tables }) => {
    const ask = (value: string, forwarded = false) =>
      facebookApplicantForCv(whatsAppCv({ rawMetadata: { forwarded } }), { fields: { phone: { confidence: "low", value } } });
    assert.equal(await ask("01155555555"), null, "somebody else's number, however faint, keeps the two apart");
    assert.equal(await ask("01000000001"), tables.ats_candidates[0].id);
    assert.equal(await ask("01000000001", true), null, "a forwarded CV needs their number read for sure");
  });

  const theirChat = { senderDisplayName: "Stand In Applicant" };
  const called = (name: string) => ({ tables }: StandIn) => void (tables.ats_candidates[0].full_name = name);
  const twin = (standIn: StandIn, over: Row = {}) => standIn.tables.ats_candidates.push({ ...standIn.tables.ats_candidates[0], id: "second-record", ...over });
  const apart: Record<string, Case> = {
    "a CV with another name: a handset that sends other people's CVs": {
      input: { attachment: { ...whatsAppCv().attachment!, fileName: "Mona Samir Fathy CV.docx" } },
    },
    "a CV with no name on it, whatever the chat is called": {
      input: {
        attachment: { ...whatsAppCv().attachment!, fileName: "scan0001.docx" },
        candidate: { fullName: "Stand In Applicant", phone: "+201000000001" },
      },
    },
    // The reader cannot tell these headers are names, and offers the chat's name in their place.
    "somebody else's CV, her job beside her name, from the applicant's own chat": {
      input: { ...theirChat, ...(await wordCv("DOC-20261223-WA0001.docx", "Mona Samir Fathy - Medical Representative")) },
    },
    "somebody else's CV, her degree beside her name, from the applicant's own chat": {
      input: { ...theirChat, ...(await wordCv("resume.docx", "Mona Samir Fathy, B.Sc. Pharmacy")) },
    },
    "his wife's CV, with his number printed on it": {
      input: await wordCv("CV.docx", "Mona Samir Fathy", "Mobile: 01000000001"),
    },
    "a namesake whose CV prints another number and another email": {
      input: await wordCv("CV.docx", "Stand In Applicant", "Mobile: 01200000009", "somebody.else@example.test"),
    },
    "a namesake whose CV prints another number": { input: await wordCv("CV.docx", "Stand In Applicant", "Mobile: 01200000009") },
    "a namesake whose CV prints another email": { input: await wordCv("CV.docx", "Stand In Applicant", "somebody.else@example.test") },
    "a namesake whose CV prints an email, when the form asked for none": {
      before: ({ tables }) => (tables.ats_candidates[0].email = null),
      input: await wordCv("CV.docx", "Stand In Applicant", "somebody.else@example.test"),
    },
    "a brother whose name is only alike in the other script": {
      before: called("عمار محمد حسن"),
      input: await wordCv("CV.docx", "Omar Mohamed Hassan"),
    },
    "a brother whose name is one letter away": {
      before: called("Samer Mohamed Hassan"),
      input: await wordCv("CV.docx", "Sameer Mohamed Hassan"),
    },
    "a namesake's CV forwarded from another chat, with no number or email on it": { input: { rawMetadata: { forwarded: true } } },
    "a number in another country that ends in the same digits": {
      before: ({ tables }) => Object.assign(tables.ats_candidates[0], { phone: "01200000002", phone_norm: "201200000002", whatsapp: "+966 100 000 0001" }),
    },
    "another number": { input: { candidate: { fullName: "Stand In Applicant", phone: "+201000000009" } } },
    "a forwarding handset or a replayed history": { input: { bulkArrival: true } },
    "an arrival whose sender is not the applicant": { input: { identitySource: "cv" } },
    "an emailed CV": { input: { channel: "email" } },
    "a rejected record": { before: ({ tables }) => (tables.ats_candidates[0].status = "rejected") },
    "a hired record": { before: ({ tables }) => (tables.ats_candidates[0].status = "hired") },
    "an archived record": { before: ({ tables }) => (tables.ats_candidates[0].archived_at = "2026-12-01T00:00:00Z") },
    "a record that did not come from a form": { before: ({ tables }) => (tables.ats_candidates[0].source = "whatsapp") },
    "a record with a CV link": { before: ({ tables }) => (tables.ats_candidates[0].cv_external_url = "https://example.test/cv") },
    "two records that could both be theirs": { before: (standIn) => twin(standIn) },
    "a lookup that failed": { before: (standIn) => (standIn.failReads = { ats_files: (seen) => (seen.params.get("candidate_id")?.startsWith("in.") ? { body: { message: "down" }, status: 500 } : null) }) },
  };
  for (const [why, { before, input }] of Object.entries(apart)) {
    await afterTheForm(async ({ tables }) => {
      const had = tables.ats_candidates.length;
      const result = await ingestInboundCv(whatsAppCv(input));
      assert.equal(result.outcome, "candidate_created", `stays its own record: ${why}`);
      assert.equal(tables.ats_candidates.length, had + 1, why);
    }, before);
  }

  // Their form's record under somebody else's number too is still theirs alone when only one name agrees.
  await afterTheForm(
    async ({ tables }) => {
      assert.equal((await ingestInboundCv(whatsAppCv())).candidateId, tables.ats_candidates[0].id);
    },
    (standIn) => twin(standIn, { full_name: "Mona Samir Fathy" }),
  );

  // It is the first CV they ever sent, so they are thanked and shown to the owner like anybody new.
  const matched = { hasPhone: true, historical: false, isImport: false, outcome: "candidate_matched" as const };
  const everything = { acknowledge: true, applyAnswers: true, clearBuffer: true, mirrorToOwner: true };
  assert.deepEqual(decideWhatsAppCvFollowUps({ ...matched, matchReason: "facebook_applicant" }), everything);
  assert.equal(decideWhatsAppCvFollowUps({ ...matched, matchReason: "cv_content" }).acknowledge, false);
  assert.equal(decideWhatsAppCvFollowUps({ ...matched, historical: true, matchReason: "facebook_applicant" }).acknowledge, false);
  assert.doesNotMatch(MATCH_REASON_LABEL.facebook_applicant, /_/, "a person reads words, never the stored code");
}

const FIELD_JOBS = ["medical_rep", "district_manager", "area_regional_manager", "national_sales_manager", "sales"];
const ASKED = { experience: [...FIELD_JOBS, "human_resources", "office_coordinator", "other"], region: FIELD_JOBS };

function writesAFormItCanRead() {
  const audiences = new Map(Object.entries(ASKED));
  for (const [jobTitle, role, asksWhere] of [
    ["Medical Representative", "medical_rep", true],
    ["District Sales Manager", "district_manager", true],
    ["HR Operations Specialist", "human_resources", false],
    ["Office Coordinator", "office_coordinator", false],
  ] as const) {
    const draft = hiringFormDraft({ audiences, jobTitle, whatsappNumber: "201000000009" });
    const made = form({ id: FORM, name: draft.name, questions: draft.questions.map((question) => ({ ...question, key: question.key ?? question.type.toLowerCase() })) });
    assert.equal(isHiringForm({ name: made.name, questions: [] }), true, `"${made.name}" is known by its name alone`);
    assert.equal(facebookFormRole(made.name), role);
    assert.deepEqual(draft.questions.slice(0, 4).map((question) => question.type), ["FULL_NAME", "PHONE", "EMAIL", "CITY"]);
    assert.doesNotMatch(JSON.stringify(draft), /salary|income|wage|earn/i, "Meta refuses a question about income");
    assert.match(draft.lastScreen.url, /^https:\/\/wa\.me\/201000000009\?text=Hello/);
    assert.ok(decodeURIComponent(draft.lastScreen.url).includes(jobTitle), "the message they send names the job");

    const where = made.questions.find((question) => question.key === "work_governorate");
    assert.equal(where !== undefined, asksWhere, `${jobTitle}: the governorate is asked of the jobs the WhatsApp questions ask`);
    if (where) assert.equal(where.options.length, 27);
    const years = made.questions.find((question) => question.key === "years_of_experience");
    assert.ok(years, jobTitle);

    // Whatever they pick is filed, by the option's key as by its words.
    for (const option of where?.options ?? []) {
      for (const value of [option.key, option.value]) {
        const person = readFacebookApplicant({ form: made, lead: lead({ field_data: [{ name: where!.key, values: [value] }], id: LEAD }) });
        assert.ok(person.regionCode, `${option.value} is a region`);
        assert.deepEqual(person.unfiled, []);
        assert.equal(person.residence, null, "where they want to work is never where they live");
      }
    }
    for (const option of years.options) {
      const person = readFacebookApplicant({ form: made, lead: lead({ field_data: [{ name: years.key, values: [option.key] }], id: LEAD }) });
      assert.equal(person.experienceLabel, option.value);
      assert.equal(person.roleFamily, role);
    }
  }
}

async function makesTheForms() {
  const now = new Date("2026-12-23T01:00:00.000Z");
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const page = { id: PAGE, name: null, token: "page-key" };
  const REP = "Hiring - Medical Representative";
  const HR = "Hiring - HR Operations Specialist";
  const vacancies = () => [
    { created_at: "2026-11-01", id: "r1", job_title: "Medical Representative", status: "req_open" },
    { created_at: "2026-11-02", id: "r2", job_title: "medical  representative ", status: "req_published" },
    { created_at: "2026-11-03", id: "r3", job_title: "HR Operations Specialist", status: "req_open" },
    { created_at: "2026-11-04", id: "r4", job_title: "District Sales Manager", status: "req_on_hold" },
    { created_at: "2026-11-05", id: "r5", job_title: "Product Manager", status: "req_closed" },
  ];
  /** Meta's Page: what is on it, what it says to a new form, and whether it accepted the terms. */
  const metaPage = (over: { terms?: boolean; refuse?: string } = {}) => {
    const state = { forms: [] as Array<{ id: string; name: string }>, refuse: over.refuse ?? null, terms: over.terms ?? true };
    let nextId = 900_000_000_001;
    const facebook = meta({
      [`${PAGE}?fields=leadgen_tos_accepted`]: () => ({ id: PAGE, leadgen_tos_accepted: state.terms }),
      [`${PAGE}?`]: PAGE_ANSWER,
      [`${PAGE}/leadgen_forms`]: (call: Call) => {
        if (call.init.method !== "POST") return { data: state.forms };
        const name = new URLSearchParams(String(call.init.body)).get("name") ?? "";
        if (name === state.refuse) return { body: { error: { code: 100, message: "Invalid parameter" } }, status: 400 };
        const made = { id: String(nextId++), name };
        state.forms.push(made);
        return { id: made.id };
      },
    });
    const posts = () => facebook.calls.filter((call) => call.init.method === "POST").map((call) => new URLSearchParams(String(call.init.body)));
    return { ...facebook, names: () => posts().map((body) => body.get("name")), posts, state };
  };
  const inHiring = (body: (standIn: StandIn) => Promise<void>, extraEnv: Record<string, string> = {}) => {
    const standIn = world();
    standInTables.current = standIn.tables;
    Object.assign(standIn.tables, {
      ats_requisitions: vacancies(),
      ats_whatsapp_question_prompts: Object.entries(ASKED).map(([question_key, applies_to_role_families]) => ({ applies_to_role_families, question_key })),
    });
    standIn.rpc = { claim_job_lease: () => [{ expires_at: later(1).toISOString(), held: true, holder: "this-run" }] };
    return withPostgrestStandIn(standIn, () => body(standIn), { env: { ...env, ...extraEnv }, resets: [resetPlacementAreaCache, invalidateQuestionPromptCache] });
  };
  const recorded = (standIn: StandIn) =>
    readFacebookHiringForms(standIn.tables.ats_recruitment_settings.find((row) => row.key === "facebook_hiring_forms")?.value);

  // One form for each open title, however it is typed; none for a vacancy on hold or closed; and never twice.
  await inHiring(async (standIn) => {
    const facebook = metaPage();
    assert.deepEqual(await makeFacebookHiringForms(page, now, facebook.fetcher), [REP, HR]);
    const [first] = facebook.posts();
    assert.match(String(first.get("questions")), /work_governorate/);
    assert.match(String(first.get("privacy_policy")), /satopharma\.com/);
    assert.match(String(first.get("thank_you_page")), /"button_type":"VIEW_WEBSITE".*wa\.me/);
    assert.ok(facebook.calls.every((call) => !call.url.includes("page-key")), "the key is never in an address");
    assert.deepEqual(recorded(standIn)?.forms.map((entry) => [entry.jobTitle, entry.madeBy]), [["Medical Representative", "phoenix"], ["HR Operations Specialist", "phoenix"]]);
    assert.deepEqual(recorded(standIn)?.waiting, []);

    const asked = facebook.calls.length;
    assert.deepEqual(await makeFacebookHiringForms(page, later(10), facebook.fetcher), []);
    assert.equal(facebook.calls.length, asked, "with nothing missing Meta is not even asked");

    facebook.state.forms.length = 0;
    standIn.tables.ats_requisitions.push({ created_at: "2026-12-23", id: "r6", job_title: "Office Coordinator", status: "req_open" });
    assert.deepEqual(await makeFacebookHiringForms(page, later(20), facebook.fetcher), ["Hiring - Office Coordinator"], "a new vacancy gets its form, and one gone from Meta is never remade");
  });

  // Somebody built one by hand, and the record does not know it yet.
  await inHiring(async (standIn) => {
    const facebook = metaPage();
    facebook.state.forms.push({ id: "700000000007", name: "hiring – Medical representative" });
    assert.deepEqual(await makeFacebookHiringForms(page, now, facebook.fetcher), [HR]);
    assert.deepEqual(recorded(standIn)?.forms.map((entry) => [entry.formId, entry.madeBy])[0], ["700000000007", "page"]);
  });

  // The terms come first, and once they are accepted nothing waits.
  await inHiring(async (standIn) => {
    const facebook = metaPage({ terms: false });
    assert.deepEqual(await makeFacebookHiringForms(page, now, facebook.fetcher), []);
    assert.deepEqual(facebook.names(), [], "nothing is sent before the Page accepted the terms");
    const waiting = recorded(standIn);
    assert.deepEqual(waiting?.waiting, ["Medical Representative", "HR Operations Specialist"]);
    assert.match(String(waiting?.reason), /has not accepted Meta's lead form terms/);
    assert.equal(waiting?.termsUrl, `https://www.facebook.com/ads/leadgen/tos/?page_id=${PAGE}`);
    facebook.state.terms = true;
    assert.deepEqual(await makeFacebookHiringForms(page, later(10), facebook.fetcher), [REP, HR]);
    assert.deepEqual([recorded(standIn)?.reason, recorded(standIn)?.termsUrl], [null, null]);
  });

  // A form Meta will not take holds up nobody else, says why, and is not sent again for an hour.
  await inHiring(async (standIn) => {
    const facebook = metaPage({ refuse: REP });
    assert.deepEqual(await makeFacebookHiringForms(page, now, facebook.fetcher), [HR]);
    assert.deepEqual(recorded(standIn)?.waiting, ["Medical Representative"]);
    assert.match(String(recorded(standIn)?.reason), /Hiring - Medical Representative: Invalid parameter/);
    facebook.state.refuse = null;
    const asked = facebook.calls.length;
    await makeFacebookHiringForms(page, later(50), facebook.fetcher);
    assert.equal(facebook.calls.length, asked, "Meta is left alone for the hour");
    assert.deepEqual(await makeFacebookHiringForms(page, later(61), facebook.fetcher), [REP]);
    assert.equal(recorded(standIn)?.reason, null);
  });

  // A record that cannot be read, or cannot be written, never ends in a second form.
  await inHiring(async (standIn) => {
    const facebook = metaPage();
    standIn.failReads = { ats_recruitment_settings: { body: { message: "down" }, status: 500 } };
    await assert.rejects(makeFacebookHiringForms(page, now, facebook.fetcher));
    delete standIn.failReads;
    standIn.tables.ats_recruitment_settings.push({ key: "facebook_hiring_forms", value: "not a record" });
    await assert.rejects(makeFacebookHiringForms(page, now, facebook.fetcher), /could not be understood/);
    assert.deepEqual(facebook.names(), []);

    standIn.tables.ats_recruitment_settings.length = 0;
    standIn.failWrites = { ...standIn.failWrites, ats_recruitment_settings: { body: { message: "down" }, status: 500 } };
    await assert.rejects(makeFacebookHiringForms(page, now, facebook.fetcher));
    assert.deepEqual(facebook.names(), [REP], "a run that cannot remember stops at once");
    delete standIn.failWrites.ats_recruitment_settings;
    await makeFacebookHiringForms(page, later(10), facebook.fetcher);
    assert.deepEqual(facebook.names(), [REP, HR], "and the next one finds the first form on the Page");
  });

  await inHiring(async (standIn) => {
    const facebook = metaPage();
    standIn.rpc = { claim_job_lease: () => [{ expires_at: later(1).toISOString(), held: false, holder: "another-process" }] };
    assert.deepEqual(await makeFacebookHiringForms(page, now, facebook.fetcher), []);
    assert.equal(facebook.calls.length, 0, "while another run is making them, this one does nothing");
  });

  // Inside the regular check: the applicants first, and neither one's trouble is the other's.
  const status = (standIn: StandIn) => readFacebookLeadsStatus(standIn.tables.ats_recruitment_settings.find((row) => row.key === "facebook_leads_status")?.value);
  await inHiring(
    async (standIn) => {
      const facebook = metaPage();
      facebook.state.forms.push({ id: FORM, name: "Medical Representative - Apply now" });
      const down = await runFacebookLeadCheck(now, facebook.fetcher);
      assert.deepEqual([down.formsMade, facebook.names().filter(Boolean)], [[], []], "no form is made while the leads cannot be read");
      assert.match(String(status(standIn)?.error), /could not be read/);

      facebook.state.forms.length = 0;
      const good = await runFacebookLeadCheck(later(10), facebook.fetcher);
      assert.deepEqual(good.formsMade, [REP, HR]);
      assert.deepEqual(status(standIn)?.hiringForms, [REP, HR], "the screen names them at once");
    },
    { APP_ENV: "production" },
  );
  await inHiring(
    async (standIn) => {
      standIn.failReads = { ats_requisitions: { body: { message: "down" }, status: 500 } };
      const run = await runFacebookLeadCheck(now, metaPage().fetcher);
      assert.deepEqual([run.formsMade, run.skipped], [[], null]);
      assert.equal(status(standIn)?.error, null, "a form that cannot be made never marks the leads as failing");
    },
    { APP_ENV: "production" },
  );
  await inHiring(async () => {
    const facebook = metaPage();
    assert.equal((await runFacebookLeadCheck(now, facebook.fetcher)).skipped, "not_production");
    assert.equal(facebook.calls.length, 0, "only production ever makes one");
  }, { APP_ENV: "staging" });
}

async function guardsTheDoor() {
  const body = JSON.stringify({ entry: [{ changes: [{ field: "leadgen", value: { form_id: FORM, leadgen_id: LEAD, page_id: PAGE } }], id: PAGE }], object: "page" });
  const url = "http://localhost/api/webhooks/facebook";
  const post = (signature: string | null) =>
    webhookPost(new Request(url, { body, headers: signature ? { "x-hub-signature-256": signature } : {}, method: "POST" }));
  const signed = `sha256=${createHmac("sha256", SECRET).update(body).digest("hex")}`;

  await inWorld(async ({ tables }) => {
    assert.equal((await post(null)).status, 401);
    assert.equal((await post(`sha256=${"0".repeat(64)}`)).status, 401);
    assert.equal(tables.ats_inbound_intake_queue.length, 0, "an unsigned call writes nothing");
    const taken = await post(signed);
    assert.equal(taken.status, 200);
    assert.deepEqual(await taken.json(), { ignored: 0, ok: true, queued: 1 });
    assert.equal(tables.ats_inbound_intake_queue[0].provider_message_id, LEAD);

    const hello = (word: string) => webhookHandshake(new Request(`${url}?hub.mode=subscribe&hub.verify_token=${word}&hub.challenge=42`));
    assert.equal(await (await hello(VERIFY)).text(), "42");
    assert.equal((await hello("wrong")).status, 403);
  });

  const standIn = world();
  standInTables.current = standIn.tables;
  await withPostgrestStandIn(
    standIn,
    async () => {
      assert.equal((await post(signed)).status, 503, "with no connection set up, nothing is accepted");
      assert.equal(standIn.tables.ats_inbound_intake_queue.length, 0);
    },
    { env: { ...env, FACEBOOK_LEADS_ACCESS_TOKEN: "" } },
  );
}

export async function runRecruitmentFacebookLeadFormsTests() {
  readsAForm();
  readsAnApplicant();
  readsADelivery();
  await asksMeta();
  await neverWaitsForEver();
  await survivesAnOutage();
  await checksRegularly();
  await makesOneCandidate();
  await leavesTheRestAlone();
  knowsOneName();
  await joinsTheirWhatsAppCv();
  writesAFormItCanRead();
  await makesTheForms();
  await guardsTheDoor();
}
