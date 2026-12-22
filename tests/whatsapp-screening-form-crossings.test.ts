import assert from "node:assert/strict";

import { handleClassifyReply, handleClassifyText, reaskQuietSession, startClassification, type OpenSessionRow } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { buildScreeningFormData, type ScreeningFormInput } from "../src/lib/recruitment/inbound/whatsapp-form-data.ts";
import { screeningFormName } from "../src/lib/recruitment/inbound/whatsapp-form-definition.ts";
import { keepScreeningFormReady, publishScreeningFormOnEveryLine } from "../src/lib/recruitment/inbound/whatsapp-form-publish.ts";
import { resumeInterruptedConversations } from "../src/lib/recruitment/inbound/whatsapp-form-session.ts";
import { SCREENING_FORM_WORDS, screeningFormWordProblem } from "../src/lib/recruitment/inbound/whatsapp-form-words.ts";
import { FOLLOWUP_TEMPLATE_NAME } from "../src/lib/recruitment/inbound/whatsapp-followup-template-rules.ts";
import { handleExtraQuestionReply } from "../src/lib/recruitment/inbound/whatsapp-screening-questions-session.ts";
import type { Row, StandIn } from "./support/postgrest-stand-in.ts";
import {
  ANSWERS,
  CANDIDATE_ID,
  chooseMedicalRep,
  deliver,
  FORM_ID,
  formMessage,
  GOODBYE,
  kinds,
  LINE,
  question,
  QUESTIONS,
  row,
  run,
  scene,
  sendBack,
  sentToApplicant,
  SESSION_ID,
  SESSIONS,
  WA_ID,
  WAITING,
} from "./support/whatsapp-screening-form-scene.ts";

// What an applicant can do that crosses the one-page form: a double tap, words or a voice note instead of
// the form, a form that never arrived, one that comes back late or twice over, a restart in the middle.
// The owner, 22 Dec 2026: "If any error … that appear to them, it would be a crisis."

const FINISHED = {
  area_name: "Nasr City", background: "pharmacy", completed_at: "2026-12-22T11:00:00Z", expected_salary: "9000",
  experience: "1_3", form_waiting: false, region_code: "CA", step: "done",
};
const LINKED = { applied_candidate_id: CANDIDATE_ID };
const write = (text: string, sentAt?: string) => handleClassifyText({ phoneNumberId: LINE, sentAt, text, waId: WA_ID });
const quiet = (standIn: StandIn) => reaskQuietSession(structuredClone(row(standIn)) as unknown as OpenSessionRow);
const said = (body: string, id: string, over: Row = {}): Row => ({ from: WA_ID, id, text: { body }, timestamp: "1797936000", type: "text", ...over });
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const outbound = (over: Row): Row => ({
  contact_wa_id: WA_ID, direction: "outbound", id: "m1", origin: "phoenix", sent_at: "2026-12-22T12:00:00Z", sent_by_hr_id: null, template_name: null, ...over,
});

async function twoAtOnce(): Promise<void> {
  const role = scene();
  await run(role, async (seen) => {
    assert.deepEqual((await Promise.all([chooseMedicalRep(), chooseMedicalRep()])).sort(), ["advanced", "out_of_step"]);
    assert.deepEqual(kinds(seen), ["flow"], "a double tap on the role brings one form");
  });

  const background = scene({ enabled: false, session: { job_title_family: "medical_rep", step: "background" } });
  await run(background, async (seen) => {
    const tap = () => handleClassifyReply({ phoneNumberId: LINE, rowId: "phx:background:pharmacy", waId: WA_ID });
    assert.deepEqual((await Promise.all([tap(), tap()])).sort(), ["advanced", "out_of_step"]);
    assert.deepEqual(kinds(seen), ["list"], "nor does the chat ask its next question twice");
  });

  const salary = scene({ enabled: false, questions: [], session: { ...FINISHED, completed_at: null, expected_salary: null, job_title_family: "medical_rep", step: "salary" } });
  await run(salary, async (seen) => {
    assert.deepEqual((await Promise.all([write("9000"), write("9000")])).sort(), ["advanced", "out_of_step"]);
    assert.equal(kinds(seen).length, 1, "one thank-you");
  });

  const extra = scene({ session: { ...FINISHED, completed_at: null, extra_current_question_key: "car", job_title_family: "medical_rep", step: "extra" } });
  await run(extra, async (seen) => {
    const tap = () => handleExtraQuestionReply({ phoneNumberId: LINE, rowId: "phx:extra:car:yes", waId: WA_ID });
    assert.deepEqual((await Promise.all([tap(), tap()])).sort(), ["advanced", "already_answered"]);
    assert.equal(kinds(seen).length, 1, "nor one of his own questions");
  });
  assert.equal(row(extra).extra_current_question_key, "cairo");
}

async function writingInsteadOfTheForm(): Promise<void> {
  const polite = scene({ session: WAITING });
  await run(polite, async (seen) => {
    for (const text of ["Ok", "Thank you so much", "تمام شكراً", "👍"]) assert.equal(await write(text), "waiting_on_form", text);
    assert.equal(await write("I have applied before", "2026-12-22T10:01:04Z"), "waiting_on_form", "typed before the form reached them");
    assert.deepEqual(kinds(seen), [], "the form is in front of them, so nothing is sent beside it");
  });
  assert.equal(row(polite).form_waiting, true);

  const stuck = scene({ session: WAITING });
  await run(stuck, async (seen) => {
    const outcomes = await Promise.all([write("It does not open"), write("What do I do?")]);
    assert.deepEqual(outcomes, ["asked_in_chat", "asked_in_chat"]);
    assert.deepEqual(kinds(seen), ["list"], "two messages in one second bring one question");
  });

  const salaryLeft = { ...WAITING, area_name: "Nasr City", background: "pharmacy", experience: "1_3", region_code: "CA" };
  const together = scene({ session: salaryLeft });
  await run(together, async () => {
    const sentAt = new Date().toISOString();
    assert.equal(await write("I can't open it", sentAt), "asked_in_chat");
    assert.equal(await write("sorry", sentAt), "asked_in_chat");
    assert.equal(row(together).expected_salary, null, "a message sent before the question is not its answer");
    assert.equal(await write("12000", new Date(Date.now() + 5_000).toISOString()), "advanced");
    assert.equal(row(together).expected_salary, "12000");
  });

  // Meta refuses the chat question too: the form is still what they have, and the next message tries again.
  const down = scene({ metaRefuses: "all", session: WAITING });
  await run(down, async () => assert.equal(await write("It does not open"), "waiting_on_form"));
  assert.equal(row(down).form_waiting, true);

  const wordless = async (message: Row) => {
    // Minutes after the form, when a CV by itself brings no question again.
    const justNow = { form_sent_at: minutesAgo(5), started_at: minutesAgo(6), updated_at: minutesAgo(5) };
    const standIn = scene({ session: { ...WAITING, ...justNow } });
    let outcomes: string[] = [];
    const seen = await run(standIn, async () => {
      outcomes = (await deliver({ messages: [{ from: WA_ID, id: "wamid.w", timestamp: String(Math.floor(Date.now() / 1000)), ...message }] })).outcomes;
    });
    return { asked: kinds(seen), outcomes };
  };
  assert.deepEqual(await wordless({ audio: { id: "a1" }, type: "audio" }), { asked: ["list"], outcomes: ["form_asked"] }, "a voice note brings the chat");
  assert.deepEqual((await wordless({ sticker: { id: "s1" }, type: "sticker" })).asked, [], "a sticker does not");
  const photo = await wordless({ image: { id: "i1", mime_type: "image/jpeg" }, type: "image" });
  assert.deepEqual(photo, { asked: ["list"], outcomes: ["enqueued"] }, "a photo brings the chat, and is still read as a CV");
}

async function formNeverArrived(): Promise<void> {
  const failed = (over: Row = {}) => ({
    messages: undefined,
    statuses: [{ errors: [{ message: "Message undeliverable" }], id: "wamid.sent", recipient_id: WA_ID, status: "failed", timestamp: "1797936000", ...over }],
  });
  const undelivered = scene({ session: { ...WAITING, last_prompt_wamid: "wamid.sent" } });
  await run(undelivered, async (seen) => {
    await deliver(failed());
    await deliver(failed());
    assert.deepEqual(kinds(seen), ["list"], "a form WhatsApp could not deliver is replaced by the chat, once");
  });

  // The failure can arrive before the message id is written on the conversation.
  const early = scene({ session: { ...WAITING, form_sent_at: new Date().toISOString(), last_prompt_wamid: "wamid.the-role-list" } });
  await run(early, async (seen) => {
    await deliver(failed());
    assert.deepEqual(kinds(seen), ["list"]);
  });
  const another = scene({ session: { ...WAITING, last_prompt_wamid: "wamid.form" } });
  await run(another, async (seen) => {
    await deliver(failed({ id: "wamid.something-else" }));
    assert.deepEqual(kinds(seen), [], "another message's failure says nothing about the form");
  });
}

async function nobodyIsAskedWhoShouldNotBe(): Promise<void> {
  for (const candidate of [{ status: "rejected" }, { status: "hired" }, { archived_at: "2026-12-22T09:00:00Z" }]) {
    const closed = scene({ candidate, session: { ...WAITING, ...LINKED } });
    await run(closed, async (seen) => {
      await write("Any news?");
      assert.deepEqual(kinds(seen), [], `${JSON.stringify(candidate)}: not asked for a salary`);
    });
    assert.ok(row(closed).completed_at, "and the conversation is closed quietly");
  }
  const rejectedInChat = scene({ candidate: { status: "rejected" }, session: { ...LINKED, job_title_family: "medical_rep", step: "background" } });
  await run(rejectedInChat, async (seen) => {
    assert.equal(await quiet(rejectedInChat), "nothing_to_ask");
    assert.deepEqual(kinds(seen), [], "nor asked again hours later");
  });

  for (const [message, asked] of [
    [outbound({ sent_by_hr_id: "CN-0001" }), false],
    [outbound({ origin: "handset" }), false],
    [outbound({}), true],
    [outbound({ sent_by_hr_id: "CN-0001", template_name: FOLLOWUP_TEMPLATE_NAME }), true],
  ] as Array<[Row, boolean]>) {
    const person = scene({ session: WAITING });
    person.tables.whatsapp_inbox_messages = [message];
    await run(person, async (seen) => {
      assert.equal(await quiet(person), asked ? "reasked" : "nothing_to_ask");
      assert.equal(kinds(seen).length, asked ? 1 : 0, "the bot does not talk over HR; its own messages and Ask again do not count");
    });
  }

  const newCv = scene({ candidate: { status: "rejected" }, session: { ...WAITING, ...LINKED } });
  await run(newCv, async (seen) => {
    const start = { cvWamid: "wamid.new-cv", historical: false, isImportSender: false, phoneNumberId: LINE, waId: WA_ID };
    assert.equal(await startClassification(start), "asked");
    assert.deepEqual(kinds(seen), ["list"], "a new CV from somebody rejected starts again, at the role");
  });
  assert.ok(row(newCv).completed_at);
  assert.equal(newCv.tables[SESSIONS].length, 2);
}

async function formComesBack(): Promise<void> {
  // Trouble in the database. The applicant cannot send the form twice, so it is tried again.
  const shaky = scene({ session: WAITING });
  let failures = 2;
  const broken = { body: { code: "57014", message: "timeout" }, status: 500 };
  shaky.failWrites = { [SESSIONS]: () => (failures-- > 0 ? broken : null) };
  await run(shaky, async () => assert.equal(await sendBack(ANSWERS), "completed"));
  assert.equal(row(shaky).expected_salary, ANSWERS.salary);

  const lost = scene({ session: WAITING });
  lost.failWrites = { [SESSIONS]: broken };
  await run(lost, async () => {
    assert.deepEqual(await deliver({ messages: [formMessage(ANSWERS)] }), { outcomes: ["form_failed"], status: 500 }, "Meta is asked to deliver it again");
    const both = await deliver({ messages: [formMessage(ANSWERS), said("hello", "wamid.t", { from: "201000000002" })] });
    assert.equal(both.status, 200, "but never when another message came with it");
  });

  const twice = scene({ session: WAITING });
  await run(twice, async (seen) => {
    assert.deepEqual((await Promise.all([sendBack(ANSWERS), sendBack(ANSWERS)])).sort(), ["already_answered", "completed"]);
    assert.equal(kinds(seen).length, 1, "the same form twice in one second is taken once");
  });

  const afterTheChat = scene({ session: { ...WAITING, ...FINISHED } });
  await run(afterTheChat, async (seen) => {
    assert.equal(await sendBack(ANSWERS), "completed");
    assert.equal(kinds(seen).length, 1, "a form sent after the chat finished is thanked for too");
  });
  assert.equal(row(afterTheChat).expected_salary, ANSWERS.salary, "and what they checked and sent is what counts");

  const alreadyEnded = scene({ session: { ...WAITING, ...FINISHED, extra_answers: { cairo: "No" } } });
  await run(alreadyEnded, async (seen) => {
    assert.equal(await sendBack(ANSWERS), "completed");
    assert.deepEqual(sentToApplicant(seen).map((message) => message.text?.body), [GOODBYE], "the chat's goodbye stands");
  });
  assert.deepEqual(row(alreadyEnded).extra_answers, { cairo: "No", car: "No", notice: "Two weeks" });

  const endsOnTheForm = scene({ session: WAITING });
  await run(endsOnTheForm, async (seen) => {
    assert.equal(await sendBack({ ...ANSWERS, gate_choice: "no" }), "completed");
    assert.deepEqual(sentToApplicant(seen).map((message) => message.text?.body), [GOODBYE]);
  });
  assert.deepEqual(row(endsOnTheForm).extra_answers, { cairo: "No", car: "No", notice: "Two weeks" }, "answers after the ending one are kept");

  const rejected = scene({ candidate: { status: "rejected" }, session: { ...WAITING, ...LINKED } });
  await run(rejected, async (seen) => {
    assert.equal(await sendBack(ANSWERS), "saved");
    assert.deepEqual(kinds(seen), [], "somebody rejected meanwhile is not thanked as if in the running");
  });
  assert.equal(row(rejected).expected_salary, ANSWERS.salary);

  // They sent a new CV before the old form: one number has one open conversation, and it gets the answers.
  const second = "33333333-3333-4333-8333-333333333333";
  const startedAgain = scene({ session: { ...WAITING, completed_at: "2026-12-22T11:00:00Z", step: "done" } });
  startedAgain.tables[SESSIONS].push({ ...structuredClone(row(startedAgain)), completed_at: null, form_sent_at: null, form_waiting: false, id: second, job_title_family: null, step: "job_title" });
  startedAgain.failWrites = {
    [SESSIONS]: (seen) =>
      seen.params.get("id") === `eq.${SESSION_ID}` && (seen.body as Row).completed_at === null
        ? { body: { code: "23505", message: "one open conversation" }, status: 409 }
        : null,
  };
  await run(startedAgain, async (seen) => {
    assert.equal(await sendBack(ANSWERS), "completed");
    assert.equal(kinds(seen).length, 1);
  });
  const open = startedAgain.tables[SESSIONS][1];
  assert.deepEqual([open.job_title_family, open.expected_salary, open.area_name], ["medical_rep", ANSWERS.salary, "Nasr City"]);
  assert.ok(open.completed_at);

  // The chat took a typed region and its area; the form then says Cairo, and no area of it.
  const moved = scene({
    candidate: { preferred_area_name: "Hurghada", preferred_region_code: null, preferred_region_name: "Red Sea" },
    session: { ...WAITING, ...LINKED, area_other_text: "Hurghada", form_waiting: false, region_other_text: "Red Sea" },
  });
  await run(moved, async () => {
    await sendBack({ ...ANSWERS, area: undefined });
  });
  const person = moved.tables.ats_candidates[0];
  assert.deepEqual([person.preferred_region_code, person.preferred_region_name, person.preferred_area_name], ["CA", null, null], "nobody is left in two regions");
}

async function restartInTheMiddle(): Promise<void> {
  const answered = { ...FINISHED, completed_at: null, extra_answers: { cairo: "Yes", car: "Yes", notice: "Two weeks" }, job_title_family: "medical_rep", step: "extra" };
  const cases: Array<[string, Row, string[]]> = [
    ["every answer in, and never thanked", { ...answered, updated_at: minutesAgo(5) }, ["text"]],
    ["an answer in, and the next question never sent", { ...answered, extra_answers: {}, updated_at: minutesAgo(5) }, ["interactive"]],
    ["a form that never went out", { form_waiting: true, job_title_family: "medical_rep", step: "background", updated_at: minutesAgo(5) }, ["interactive"]],
    ["still being answered", { ...answered, updated_at: minutesAgo(1) }, []],
    ["past WhatsApp's 24 hours", { ...answered, updated_at: minutesAgo(25 * 60) }, []],
    ["waiting for the applicant", { ...answered, extra_current_question_key: "car", updated_at: minutesAgo(5) }, []],
    ["a form in front of the applicant", { ...WAITING, updated_at: minutesAgo(5) }, []],
  ];
  for (const [name, session, expected] of cases) {
    const standIn = scene({ session });
    await run(standIn, async (seen) => {
      await resumeInterruptedConversations();
      await resumeInterruptedConversations();
      assert.deepEqual(sentToApplicant(seen).map((message) => message.type), expected, name);
    });
  }
  const goodbye = scene({ session: { ...answered, extra_answers: { cairo: "No" }, updated_at: minutesAgo(5) } });
  await run(goodbye, async (seen) => {
    await resumeInterruptedConversations();
    assert.deepEqual(sentToApplicant(seen).map((message) => message.text?.body), [GOODBYE], "an application that ended still ends");
  });
}

async function theFormOnMeta(): Promise<void> {
  const calls = (seen: Array<{ method: string; target: string; body: unknown }>) =>
    seen.filter((entry) => entry.target === "graph.facebook.com" && entry.method === "POST" && !(entry.body as Row)?.messaging_product);
  const missing = scene({ formOnMeta: [] });
  await run(missing, async (seen) => {
    await chooseMedicalRep();
    assert.deepEqual(kinds(seen), ["list"], "no form on Meta: the chat asks");
    assert.equal(calls(seen).length, 0, "and no applicant waits while one is published");
    await keepScreeningFormReady();
    assert.equal(calls(seen).length, 2, "the intake tick publishes it at once, on the account just looked at too");
  });
  const throttled = scene({ formOnMeta: [{ id: FORM_ID, name: screeningFormName(), status: "THROTTLED" }] });
  await run(throttled, async (seen) => {
    await chooseMedicalRep();
    assert.deepEqual(kinds(seen), ["flow"], "a throttled form still opens");
  });

  const status = async (value: string) => {
    const standIn = scene({ formOnMeta: [{ id: FORM_ID, name: screeningFormName(), status: value }] });
    let answer = { problems: [] as string[], ready: 0 };
    await run(standIn, async () => {
      answer = await publishScreeningFormOnEveryLine();
    });
    return answer;
  };
  assert.deepEqual(await status("PUBLISHED"), { problems: [], ready: 2 });
  assert.match((await status("DEPRECATED")).problems[0], /retired by hand/);
  assert.match((await status("BLOCKED")).problems[0], /blocked/);
}

function whatTheFormShows(): void {
  const menu = (step: string, ids: string[]) => ({ body: `Which ${step}?`, rows: ids.map((id) => ({ id: `phx:${step}:${id}`, title: id })), step }) as never;
  const input = (over: Partial<ScreeningFormInput> = {}): ScreeningFormInput => ({
    areaMenus: new Map([["CA", menu("area", ["Nasr City"])]]),
    areaTypedText: "Which area?",
    builtIns: new Set(["area"]),
    hasRegion: true,
    heldAnswers: {},
    menus: { background: menu("background", ["pharmacy"]), experience: menu("experience", ["1_3"]), region: menu("region", ["CA"]) },
    questions: [],
    regionCode: "CA",
    salaryText: "What salary?",
    words: { answer: "Answer", choose: "Choose", continue: "Continue", invite: "Hello", open: "Open the form", send: "Send", title: "Your application" },
    ...over,
  });
  const listed = buildScreeningFormData(input());
  assert.deepEqual([listed.area_list_show, listed.area_typed_show], [true, false]);
  const long = buildScreeningFormData(input({ areaMenus: new Map([["CA", menu("area", ["Nasr City", "An area whose name is far too long for one answer"])]]) }));
  assert.deepEqual([long.area_list_show, long.area_typed_show], [false, true], "one name WhatsApp would refuse, and that region types its area");

  const own = (QUESTIONS as Row[]).map((entry) => ({
    appliesToRoleFamilies: null, bodyText: entry.body_text, endOn: null, id: entry.id, isActive: true, kind: entry.kind,
    options: entry.options, questionKey: entry.question_key, showIf: null, sortOrder: entry.sort_order,
  })) as ScreeningFormInput["questions"];
  const onlyHis = buildScreeningFormData(input({ builtIns: new Set(), questions: own }));
  assert.deepEqual([onlyHis.gate_show, onlyHis.gate_key, onlyHis.q1_key], [true, "car", "cairo"], "page one is never empty");
  assert.ok(question("x", 1));

  const openButton = SCREENING_FORM_WORDS.find((word) => word.key === "open")!;
  assert.equal(screeningFormWordProblem(openButton, openButton.fallback), null);
  assert.ok(screeningFormWordProblem(openButton, "Open 📋"), "WhatsApp refuses a picture character on the button");
}

export async function runWhatsAppScreeningFormCrossingTests(): Promise<void> {
  await twoAtOnce();
  await writingInsteadOfTheForm();
  await formNeverArrived();
  await nobodyIsAskedWhoShouldNotBe();
  await formComesBack();
  await restartInTheMiddle();
  await theFormOnMeta();
  whatTheFormShows();
}
