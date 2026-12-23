import assert from "node:assert/strict";

import { jobTitleMenu } from "../src/lib/recruitment/inbound/whatsapp-classify-menus.ts";
import { handleClassifyReply, handleClassifyText, reaskQuietSession, startClassification, type OpenSessionRow } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { handleExtraQuestionReply, handleExtraQuestionText } from "../src/lib/recruitment/inbound/whatsapp-screening-questions-session.ts";
import { decideTextOnlyAction } from "../src/lib/recruitment/inbound/whatsapp-text-only-applicant.ts";
import type { Row, Seen, StandIn } from "./support/postgrest-stand-in.ts";
import { CANDIDATE_ID, deliver, GOODBYE, kinds, LINE, question, QUESTIONS, row, run, scene, sentToApplicant, SESSIONS, WA_ID } from "./support/whatsapp-screening-form-scene.ts";

// Where the live chat still met an applicant with silence (23 Dec 2026, after "fix the four old faults"): a question
// he retired, a list answered in words, a conversation left months ago, and staff told to send a CV.

const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const DAY = 24 * 60 * 60;
const chat = (session: Row, over: Parameters<typeof scene>[0] = {}) => scene({ enabled: false, ...over, session: { updated_at: secondsAgo(180), ...session } });
const sendCv = () => startClassification({ cvWamid: "wamid.new", historical: false, isImportSender: false, phoneNumberId: LINE, sentAt: secondsAgo(0), waId: WA_ID });
const says = (text: string, sentAt?: string) => handleClassifyText({ phoneNumberId: LINE, sentAt, text, waId: WA_ID });
const saysToExtra = (text: string, sentAt?: string) => handleExtraQuestionText({ phoneNumberId: LINE, sentAt, text, waId: WA_ID });
const bodies = (seen: Seen[]) => sentToApplicant(seen).map((message) => message.text?.body ?? message.interactive?.body.text ?? "");
const outcomeOf = async (standIn: StandIn, act: () => Promise<unknown>) => {
  let outcome: unknown;
  const seen = await run(standIn, async () => void (outcome = await act()));
  return { outcome, sent: bodies(seen) };
};
const linked = { applied_candidate_id: CANDIDATE_ID, job_title_family: "medical_rep" };
const EXTRA = { ...linked, step: "extra" };
const FROM_HR: Row = { contact_wa_id: WA_ID, direction: "outbound", origin: "inbox", sent_at: secondsAgo(60), sent_by_hr_id: "T-1", template_name: null };

/** A question retired or deleted while somebody was on it brings the next one, or the closing line. */
async function aQuestionHeTookAway(): Promise<void> {
  const [car, cairo, notice] = QUESTIONS;
  const on = (key: string, questions: Row[], over: Row = {}) => chat({ ...EXTRA, extra_current_question_key: key, ...over }, { candidate: {}, questions });

  for (const [why, questions] of [["retired", [{ ...car, is_active: false }, cairo, notice]], ["off their role", [{ ...car, applies_to_role_families: ["personnel"] }, cairo, notice]], ["deleted", [cairo, notice]]] as Array<[string, Row[]]>) {
    const byFile = on("car", questions);
    assert.deepEqual(await outcomeOf(byFile, sendCv), { outcome: "reasked", sent: ["Question cairo?"] }, `${why}: a file brings the next question`);
    assert.equal(row(byFile).extra_current_question_key, "cairo");
    const byReminder = on("car", questions);
    assert.deepEqual(
      await outcomeOf(byReminder, () => reaskQuietSession(structuredClone(row(byReminder)) as unknown as OpenSessionRow)),
      { outcome: "reasked", sent: ["Question cairo?"] },
      `${why}: and so does the reminder`,
    );
  }

  const none = on("car", [{ ...car, is_active: false }], { cv_wamid: "wamid.new" });
  const thanked = await outcomeOf(none, sendCv);
  assert.equal(thanked.sent.length, 1, "nothing left to ask: they are thanked");
  assert.ok(row(none).completed_at);

  // Deleted, there is nothing to keep the answer under.
  for (const [why, act] of [
    ["typed", () => saysToExtra("Two weeks")],
    ["tapped", () => handleExtraQuestionReply({ phoneNumberId: LINE, rowId: "phx:extra:car:yes", waId: WA_ID })],
  ] as Array<[string, () => Promise<unknown>]>) {
    const deleted = on("car", [cairo, notice], { extra_answers: { other: "kept" } });
    assert.deepEqual(await outcomeOf(deleted, act), { outcome: "advanced", sent: ["Question cairo?"] }, why);
    assert.deepEqual([row(deleted).extra_current_question_key, row(deleted).extra_answers], ["cairo", { other: "kept" }], why);

    const twice = on("car", [cairo, notice]);
    const seen = await run(twice, async () => {
      assert.deepEqual((await Promise.all([act(), act()])).sort(), ["advanced", "already_answered"], why);
    });
    assert.deepEqual(bodies(seen), ["Question cairo?"], `${why} twice at once, it comes once`);

    // Somebody from HR is talking to them, or they were turned down.
    const withHr = on("car", [cairo, notice]);
    withHr.tables.whatsapp_inbox_messages = [FROM_HR];
    const before = structuredClone(row(withHr));
    const quiet = why === "typed" ? "not_awaiting_text" : "not_awaiting_this";
    assert.deepEqual(await outcomeOf(withHr, act), { outcome: quiet, sent: [] }, `${why} while HR writes`);
    assert.deepEqual(row(withHr), before);
    const turnedDown = on("car", [cairo, notice]);
    Object.assign(turnedDown.tables.ats_candidates[0], { status: "rejected", status_changed_at: secondsAgo(60) });
    assert.deepEqual(await outcomeOf(turnedDown, act), { outcome: quiet, sent: [] }, `${why} after a rejection`);
    assert.ok(row(turnedDown).completed_at, "and that ends it");
  }

  // One failed read of what they answered does not ask it again.
  const answered = chat({ ...linked, extra_answers: { car: "Yes" }, step: "salary" }, { candidate: {} });
  let failed = 0;
  answered.failReads = {
    [SESSIONS]: (seen) => (seen.params.get("select") === "extra_answers" && (failed += 1) === 1 ? { body: { message: "down" }, status: 500 } : null),
  };
  assert.deepEqual((await outcomeOf(answered, () => says("12000"))).sent, ["Question cairo?"]);
  assert.ok(failed > 1, "it was read again");
}

/** What they send with an answer, or that answer delivered twice, is never the answer to the question it brought. */
async function sentWithTheAnswerBefore(): Promise<void> {
  const at = (step: string, over: Row = {}) => chat({ ...linked, step, ...over }, { candidate: {} });
  const now = () => secondsAgo(0);
  for (const [step, answer, then, next, held] of [
    ["experience", "4 years", "Thank you so much, I sent my CV", "salary", "expected_salary"],
    ["experience", "4 years", "4 years", "salary", "expected_salary"],
    ["job_title", "Other", "Other", "job_title_other", "job_title_other_text"],
    ["background", "Other", "Other", "background_other", "background_other_text"],
    ["region", "My region is not listed", "My region is not listed", "region_other", "region_other_text"],
  ] as Array<[string, string, string, string, string]>) {
    const standIn = at(step, step === "job_title" ? { job_title_family: null } : {});
    const seen = await run(standIn, async () => {
      assert.equal(await says(answer, now()), "advanced", answer);
      assert.equal(await says(then, now()), "not_awaiting_text", `"${answer}", then "${then}"`);
      assert.deepEqual([row(standIn).step, row(standIn)[held]], [next, null], `"${answer}", then "${then}"`);
      // Said once they have read it, it is.
      row(standIn).updated_at = secondsAgo(5);
      assert.equal(await says("Something else", now()), "advanced");
      assert.equal(row(standIn)[held], "Something else");
    });
    assert.ok(kinds(seen).length >= 2);
  }

  const gate = chat({ ...EXTRA, extra_answers: { car: "Yes" }, extra_current_question_key: "cairo" }, { candidate: {} });
  await run(gate, async () => {
    assert.equal(await saysToExtra("Yes", now()), "advanced");
    assert.equal(await saysToExtra("I have a car", now()), "not_awaiting_text");
    assert.deepEqual(row(gate).extra_answers, { cairo: "Yes", car: "Yes" });
    assert.equal(row(gate).completed_at, null);
    row(gate).updated_at = secondsAgo(5);
    assert.equal(await saysToExtra("Two weeks", now()), "completed");
  });

  // However late, a thank-you is no salary and no notice period.
  for (const text of ["Thank you", "شكرا", "👍"]) {
    const salary = at("salary");
    assert.deepEqual(await outcomeOf(salary, () => says(text)), { outcome: "not_awaiting_text", sent: [] }, text);
    assert.deepEqual([row(salary).step, row(salary).expected_salary], ["salary", null], text);
    const notice = chat({ ...EXTRA, extra_current_question_key: "notice" }, { candidate: {} });
    assert.deepEqual(await outcomeOf(notice, () => saysToExtra(text)), { outcome: "not_awaiting_text", sent: [] }, text);
    assert.deepEqual([row(notice).extra_answers, row(notice).completed_at], [{}, null], text);
  }
}

/** Left for a month, a conversation is over: what they send now is about something new. */
async function leftForAMonth(): Promise<void> {
  const person = { declared_role_family: null, phone: "01000000001" };
  const old = (days: number, over: Row = {}) => chat({ ...linked, background: "pharmacy", step: "region", updated_at: secondsAgo(days * DAY), ...over }, { candidate: person });

  const back = old(31);
  assert.deepEqual(await outcomeOf(back, sendCv), { outcome: "asked", sent: [jobTitleMenu().body] });
  const [first, second] = back.tables[SESSIONS];
  assert.ok(first.completed_at, "the old conversation is over");
  assert.deepEqual([second.step, second.cv_wamid, second.completed_at ?? null], ["job_title", "wamid.new", null], "and this file starts another");
  assert.deepEqual([back.tables.ats_candidates[0].declared_role_family, back.tables.ats_candidates[0].declared_background], ["medical_rep", "Pharmacy"], "what they had answered is kept");

  const recent = old(29);
  assert.deepEqual((await outcomeOf(recent, sendCv)).outcome, "reasked", "within the month it goes on");
  assert.equal(recent.tables[SESSIONS].length, 1);

  // Every answer in it but one, the old one: it is not a chat just finished.
  const nearlyDone = old(31, { area_name: "Nasr City", cv_wamid: "wamid.new", expected_salary: "9000", experience: "1_3", extra_answers: { cairo: "Yes", car: "Yes", notice: "None" }, region_code: "CA", step: "extra" });
  assert.equal((await outcomeOf(nearlyDone, sendCv)).outcome, "asked");

  // Typed under the salary question of last summer, "Hello" is no salary.
  const typed = old(31, { step: "salary" });
  assert.deepEqual(await outcomeOf(typed, () => says("Hello")), { outcome: "no_session", sent: [] });
  assert.ok(row(typed).completed_at);
  assert.equal(row(typed).expected_salary, null);
  const answered = old(29, { step: "salary" });
  assert.equal((await outcomeOf(answered, () => says("12000"))).outcome, "advanced");
}

/** A list answered in words is the tap it names. Anything else brings the list once more. */
async function aListAnsweredInWords(): Promise<void> {
  const at = (step: string, over: Row = {}) => chat({ ...linked, step, ...over }, { candidate: {} });
  for (const [step, typed, held, next, over] of [
    ["job_title", "Medical representative", { job_title_family: "medical_rep" }, "background", { job_title_family: null }],
    ["job_title", "Medical rep Cairo", { job_title_family: "medical_rep" }, "background", { job_title_family: null }],
    ["background", "كلية الصيدلة", { background: "pharmacy" }, "region", {}],
    ["region", "Nasr city", { region_code: "CA" }, "area", {}],
    // On one of his areas, and on no map of towns.
    ["region", "Roxy", { region_code: "CA" }, "area", {}],
    ["area", "heliopolis", { area_name: "Heliopolis" }, "experience", { region_code: "CA" }],
    ["experience", "٤ سنين", { experience: "3_5" }, "salary", {}],
    ["background", "Other", { background: "other" }, "background_other", {}],
    ["region", "My region is not listed", { region_code: null }, "region_other", {}],
  ] as Array<[string, string, Row, string, Row]>) {
    const standIn = at(step, over);
    const { outcome, sent } = await outcomeOf(standIn, () => says(typed));
    assert.equal(outcome, "advanced", `${step}: "${typed}"`);
    assert.equal(sent.length, 1, `${step}: "${typed}" brings one question`);
    for (const [column, value] of Object.entries(held)) assert.equal(row(standIn)[column], value, `${step}: "${typed}"`);
    assert.equal(row(standIn).step, next, `${step}: "${typed}"`);
  }

  // The list as he worded it: a row he hid is not on it, and his title is.
  const reworded = at("background");
  reworded.tables.ats_whatsapp_question_prompts = [{ body_text: "Your degree?", hidden_options: ["vet"], option_labels: { science: "Any science" }, question_key: "background" }];
  assert.deepEqual(await outcomeOf(reworded, () => says("vet")), { outcome: "asked_again", sent: ["Your degree?"] });

  // His own questions.
  const onCar = (over: Row = {}) => chat({ ...EXTRA, extra_current_question_key: "car", ...over }, { candidate: {} });
  const yes = onCar();
  assert.deepEqual(await outcomeOf(yes, () => saysToExtra("ايوه")), { outcome: "advanced", sent: ["Question cairo?"] });
  assert.deepEqual(row(yes).extra_answers, { car: "Yes" });
  const ends = onCar({ extra_current_question_key: "cairo" });
  assert.deepEqual(await outcomeOf(ends, () => saysToExtra("No")), { outcome: "completed", sent: [GOODBYE] }, "an ending answer ends it, as its tap does");
  const neither = onCar();
  assert.deepEqual(await outcomeOf(neither, () => saysToExtra("maybe later")), { outcome: "asked_again", sent: ["Question car?"] });
  assert.deepEqual(row(neither).extra_answers, {});

  // It answers nothing, so the list comes once more: not to a thank-you, nor to the rest of the same thought.
  for (const [why, session, text, outcome, sent] of [
    ["words that name nothing", {}, "I sent my CV yesterday", "asked_again", 1],
    ["a thank-you", {}, "ok thanks", "not_awaiting_text", 0],
    ["a customer asking where it is sold", {}, "اين يباع المنتج؟", "not_awaiting_text", 0],
    ["ten seconds after the list", { updated_at: secondsAgo(10) }, "I sent my CV yesterday", "not_awaiting_text", 0],
    ["a region named before the list could be read", { updated_at: secondsAgo(1) }, "Cairo", "not_awaiting_text", 0],
  ] as Array<[string, Row, string, string, number]>) {
    const standIn = at("region", session);
    const result = await outcomeOf(standIn, () => says(text, secondsAgo(0)));
    assert.deepEqual([result.outcome, result.sent.length, row(standIn).region_code, row(standIn).step], [outcome, sent, null, "region"], why);
  }
  const early = onCar({ updated_at: secondsAgo(1) });
  assert.deepEqual(await outcomeOf(early, () => saysToExtra("yes", secondsAgo(0))), { outcome: "not_awaiting_text", sent: [] }, "nor is a yes sent before his question an answer to it");

  // Somebody from HR is talking to them: "Cairo" is for that person.
  for (const [standIn, act] of [[at("region"), () => says("Cairo")], [onCar(), () => saysToExtra("yes")]] as Array<[StandIn, () => Promise<unknown>]>) {
    standIn.tables.whatsapp_inbox_messages = [FROM_HR];
    const before = structuredClone(row(standIn));
    assert.deepEqual(await outcomeOf(standIn, act), { outcome: "not_awaiting_text", sent: [] });
    assert.deepEqual(row(standIn), before);
  }

  // The same list twice in ten minutes and no more; the next question starts afresh.
  const insists = at("region");
  const metaAnswers = insists.outbound!;
  let sentSoFar = 0;
  insists.outbound = (seen, standIn) => {
    const answer = metaAnswers(seen, standIn);
    return answer && seen.method === "POST" ? { body: { messages: [{ id: `wamid.${(sentSoFar += 1)}` }] }, status: 200 } : answer;
  };
  await run(insists, async (seen) => {
    const writes = async (text: string) => {
      row(insists).updated_at = secondsAgo(60);
      return says(text);
    };
    assert.deepEqual([await writes("any news?"), await writes("hello, any news?"), await writes("please answer me")], ["asked_again", "asked_again", "not_awaiting_text"]);
    assert.equal(kinds(seen).length, 2);
    assert.equal(await writes("Cairo"), "advanced");
    assert.equal(await writes("any news about it?"), "asked_again", "another question, asked once so far");
  });
  // Counted: what reached this person, in the last ten minutes.
  const sent = (id: string, over: Row = {}): Row => ({ body: "Which region?", created_at: secondsAgo(120), ok: true, provider_message_id: id, to_wa_id: WA_ID, ...over });
  for (const [why, others, outcome] of [
    ["twice", [sent("wamid.b")], "not_awaiting_text"],
    ["once, over ten minutes after the first", [sent("wamid.b", { created_at: secondsAgo(11 * 60) })], "asked_again"],
    ["once, and once it never left", [sent("wamid.b", { ok: false })], "asked_again"],
    ["once, and once to somebody else", [sent("wamid.b", { to_wa_id: "201000000009" })], "asked_again"],
  ] as Array<[string, Row[], string]>) {
    const standIn = at("region", { last_prompt_wamid: "wamid.a" });
    standIn.tables.ats_whatsapp_outbound_messages = [sent("wamid.a"), ...others];
    assert.equal((await outcomeOf(standIn, () => says("any news?"))).outcome, outcome, why);
  }
  const unreadable = at("region", { last_prompt_wamid: "wamid.sent" });
  unreadable.failReads = { ats_whatsapp_outbound_messages: { body: { message: "down" }, status: 500 } };
  assert.equal((await outcomeOf(unreadable, () => says("any news?"))).outcome, "asked_again", "when it cannot be counted, it is asked");

  // Through the webhook the message is kept beside their CV as before, as well as answered.
  const text = (body: string): Row => ({ from: WA_ID, id: "wamid.t", text: { body }, timestamp: String(Math.floor(Date.now() / 1000)), type: "text" });
  for (const [session, body, outcome, kept, sent] of [
    [{ step: "region" }, "I sent my CV yesterday", "classify_open", 1, 1],
    [{ step: "region" }, "Cairo", "classify_advanced", 0, 1],
    [{ extra_current_question_key: "car", step: "extra" }, "yes", "extra_advanced", 0, 1],
    [{ extra_current_question_key: "car", step: "extra", updated_at: secondsAgo(1) }, "yes", "classify_open", 1, 0],
  ] as Array<[Row, string, string, number, number]>) {
    const standIn = chat({ ...linked, ...session }, { candidate: {} });
    const seen = await run(standIn, async () => {
      const { outcomes } = await deliver({ messages: [text(body)] });
      assert.ok(outcomes.length === 1 && outcomes[0].includes(outcome), `"${body}" ended as ${outcomes}`);
    });
    assert.deepEqual([(standIn.tables.ats_whatsapp_inbound_messages ?? []).length, kinds(seen).length], [kept, sent], body);
  }
}

/** The list on their phone can be older than today's, and an answer can cross the question being sent again. */
async function anOldListAndACrossing(): Promise<void> {
  const area = chat({ ...linked, region_code: "CA", step: "area" }, { candidate: {} });
  const tapped = (rowId: string) => () => handleClassifyReply({ phoneNumberId: LINE, rowId, waId: WA_ID });
  assert.deepEqual(await outcomeOf(area, tapped("phx:area:Closed Area")), { outcome: "unknown_value", sent: ["Which area inside Cairo?"] }, "an area since closed: today's list");
  const extra = chat({ ...EXTRA, extra_current_question_key: "car" }, { candidate: {} });
  assert.deepEqual(
    await outcomeOf(extra, () => handleExtraQuestionReply({ phoneNumberId: LINE, rowId: "phx:extra:car:maybe", waId: WA_ID })),
    { outcome: "unknown_value", sent: ["Question car?"] },
  );

  const crossing = chat({ ...linked, step: "region" }, { candidate: {} });
  const answersMeta = crossing.outbound!;
  crossing.outbound = (seen, standIn) => {
    if (seen.target === "graph.facebook.com") Object.assign(row(crossing), { last_prompt_wamid: "wamid.next", region_code: "CA", step: "area" });
    return answersMeta(seen, standIn);
  };
  await run(crossing, async () => void (await sendCv()));
  assert.deepEqual([row(crossing).step, row(crossing).last_prompt_wamid], ["area", "wamid.next"], "their answer stands");
}

/** Somebody who works here is asked neither what job they want nor for a CV. */
async function staff(): Promise<void> {
  const employee = (over: Row = {}): Row => ({ employment_status: "active", hr_id: "T-1", mobile_number: "1000000001", ...over });
  const from = (employees: Row[]): StandIn => {
    const standIn = scene({ enabled: false });
    standIn.tables[SESSIONS] = [];
    standIn.tables.employees = employees;
    return standIn;
  };
  for (const [why, employees, outcome] of [
    ["works here", [employee()], "skipped_hired"],
    ["works here, written the other way", [employee({ mobile_number: "01000000001" })], "skipped_hired"],
    ["left", [employee({ employment_status: "resigned" })], "asked"],
    ["another person's phone", [employee({ mobile_number: "1000000002" })], "asked"],
    ["the owner, trying the chat himself", [employee({ hr_id: "B-10" })], "asked"],
  ] as Array<[string, Row[], string]>) {
    assert.equal((await outcomeOf(from(employees), sendCv)).outcome, outcome, why);
  }
  // A username sender has an id, not a number: one that happens to end like a colleague's phone is not that colleague.
  assert.equal((await outcomeOf(from([employee()]), () => startClassification({ cvWamid: "wamid.new", historical: false, isImportSender: false, phoneNumberId: LINE, sentAt: secondsAgo(0), waId: "EG.55001000000001" }))).outcome, "asked");

  const writes = async (employees: Row[], waId = WA_ID) => {
    const standIn = from(employees);
    const seen = await run(standIn, async () => {
      await deliver({ messages: [{ from: waId, id: "wamid.hello", text: { body: "Good morning, a question about my leave" }, timestamp: String(Math.floor(Date.now() / 1000)), type: "text" }] });
    });
    const [event] = standIn.tables.ats_cv_intake_events;
    return { reason: (event.raw_metadata as Row).reason, told: kinds(seen).length };
  };
  assert.deepEqual(await writes([employee()]), { reason: "works_here", told: 0 }, "a colleague who writes is not told to send a CV");
  assert.deepEqual(await writes([]), { reason: "new_contact", told: 1 }, "anybody else is");

  const context = { hasOpenClassifySession: false, hasRecentCv: false, historical: false, isImportSender: false, replyEnabled: true, worksHere: true };
  assert.deepEqual(decideTextOnlyAction({ ...context, priorTextOnlyEventsInWindow: 0 }), { ask: false, notify: true, reason: "works_here", record: true }, "a person hears about it");
  assert.equal(decideTextOnlyAction({ ...context, priorTextOnlyEventsInWindow: 1 }).notify, false, "once a day");
}

export async function runWhatsAppLiveChatGapsTests(): Promise<void> {
  await aQuestionHeTookAway();
  await sentWithTheAnswerBefore();
  await leftForAMonth();
  await aListAnsweredInWords();
  await anOldListAndACrossing();
  await staff();
}
