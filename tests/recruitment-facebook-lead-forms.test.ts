import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { GET as webhookHandshake, POST as webhookPost } from "../app/api/webhooks/facebook/route.ts";
import { checkFacebookLeads, FACEBOOK_LEADS_CALLBACK_URL } from "../src/lib/recruitment/inbound/facebook-lead-catch-up.ts";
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
 *   7. the key never appears in an address or in a message, and another system's callback is left alone.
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
  await guardsTheDoor();
}
