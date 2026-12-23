import assert from "node:assert/strict";

import { handleClassifyReply, handleClassifyText, reaskQuietSession, startClassification, type OpenSessionRow } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { withTrueOpener } from "../src/lib/recruitment/inbound/whatsapp-question-prompts.ts";
import { handleExtraQuestionReply, handleExtraQuestionText } from "../src/lib/recruitment/inbound/whatsapp-screening-questions-session.ts";
import type { Row, StandIn } from "./support/postgrest-stand-in.ts";
import {
  CANDIDATE_ID,
  deliver,
  GOODBYE,
  kinds,
  LINE,
  question,
  QUESTIONS,
  row,
  run,
  scene,
  sentToApplicant,
  SESSIONS,
  WA_ID,
} from "./support/whatsapp-screening-form-scene.ts";

// Four faults of the live chat, older than the one-page form (23 Dec 2026, the owner: "fix the four old
// faults in the live chat"): a second CV met with silence, somebody already hired asked what job they want,
// "Almost done" said with thirteen questions to go, and a rule he had taken away still turning people away.

const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const chat = (session: Row, over: Parameters<typeof scene>[0] = {}) => scene({ enabled: false, ...over, session });
const sendCv = (cvWamid: string, sentAt?: string) =>
  startClassification({ cvWamid, historical: false, isImportSender: false, phoneNumberId: LINE, sentAt, waId: WA_ID });
const texts = (seen: Parameters<typeof sentToApplicant>[0]) => sentToApplicant(seen).map((message) => message.text?.body ?? "");

async function aSecondCv(): Promise<void> {
  const parked = (quietFor: number, over: Row = {}) => chat({ updated_at: secondsAgo(quietFor), ...over });

  const later = parked(3 * 60);
  await run(later, async (seen) => {
    assert.equal(await sendCv("wamid.second", secondsAgo(0)), "reasked");
    assert.deepEqual(kinds(seen), ["list"], "three minutes after the question, a file brings it again");
    assert.equal(await sendCv("wamid.third", secondsAgo(0)), "already_open");
    assert.equal(await sendCv("wamid.fourth", secondsAgo(0)), "already_open");
    assert.deepEqual(kinds(seen), ["list"], "and the files sent with it bring nothing more");
  });
  assert.equal(row(later).cv_wamid, "wamid.second", "the first file was nobody's CV, so the answers will be kept with this one");

  // One phone can send two people's CVs. Once the first is somebody's, or while it may still be, the chat is theirs.
  const queued = (finished_at: string | null) => ({ ats_inbound_intake_queue: [{ channel: "whatsapp", finished_at, id: "q1", provider_message_id: "wamid.cv" }] });
  const filed = (minutes: number) => ({ ats_cv_intake_events: [{ candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: secondsAgo(minutes * 60), id: "e1", provider_message_id: "wamid.cv" }] });
  const anothers = { candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: secondsAgo(3700), id: "e0", provider_message_id: "wamid.anothers", sender_identifier: "+201222222222" };
  for (const [why, over, failReads, expected] of [
    ["read, and it is somebody's", { ...queued(secondsAgo(60)), ...filed(59) }, {}, "wamid.cv"],
    ["read, beside another applicant's file of an hour ago", { ...queued(secondsAgo(60)), ats_cv_intake_events: [anothers, ...filed(59).ats_cv_intake_events] }, {}, "wamid.cv"],
    ["an hour old and never answered: this one is as often somebody else's", { ...queued(secondsAgo(3700)), ...filed(61) }, {}, "wamid.second"],
    ["how old it is cannot be known now", { ...queued(secondsAgo(3700)), ...filed(61) }, { ats_cv_intake_events: (seen) => (seen.params.get("select") === "created_at" ? { body: { message: "down" }, status: 500 } : null) }, "wamid.cv"],
    ["not read yet", queued(null), {}, "wamid.cv"],
    ["not to be known now", queued(secondsAgo(60)), { ats_inbound_intake_queue: { body: { message: "down" }, status: 500 } }, "wamid.cv"],
    ["read, and it was a photo", queued(secondsAgo(60)), {}, "wamid.second"],
  ] as Array<[string, StandIn["tables"], NonNullable<StandIn["failReads"]>, string]>) {
    const first = chat({ updated_at: secondsAgo(180) }, { candidate: {} });
    Object.assign(first.tables, over);
    first.failReads = failReads;
    await run(first, async (seen) => {
      assert.equal(await sendCv("wamid.second", secondsAgo(0)), "reasked", why);
      assert.deepEqual(kinds(seen), ["list"], why);
    });
    assert.equal(row(first).cv_wamid, expected, why);
  }
  assert.equal(later.tables[SESSIONS].length, 1, "never a second conversation beside the first");

  const together = parked(20);
  await run(together, async (seen) => {
    assert.equal(await sendCv("wamid.second", secondsAgo(0)), "already_open");
    assert.deepEqual(kinds(seen), [], "files sent together bring one question");
  });

  // WhatsApp delivers late: they sent it before the question, whatever the clock says now.
  const delayed = parked(10 * 60);
  await run(delayed, async (seen) => {
    assert.equal(await sendCv("wamid.second", secondsAgo(11 * 60)), "already_open");
    assert.deepEqual(kinds(seen), [], "a file sent before the question says nothing about it");
  });
  const noClock = parked(10 * 60);
  await run(noClock, async () => assert.equal(await sendCv("wamid.second"), "reasked", "no time on it: it arrived now"));

  const sameSecond = parked(5 * 60);
  await run(sameSecond, async (seen) => {
    const outcomes = await Promise.all([sendCv("wamid.second", secondsAgo(0)), sendCv("wamid.third", secondsAgo(0))]);
    assert.deepEqual(outcomes.sort(), ["already_open", "reasked"]);
    assert.deepEqual(kinds(seen), ["list"], "two files in one second bring one question");
  });

  // Half-way through, the question they are on, and the answers stay with the CV they were given about.
  const halfWay = parked(5 * 60, { background: "pharmacy", job_title_family: "medical_rep", step: "experience" });
  await run(halfWay, async (seen) => {
    assert.equal(await sendCv("wamid.second", secondsAgo(0)), "reasked");
    assert.deepEqual(kinds(seen), ["list"]);
  });
  assert.deepEqual([row(halfWay).cv_wamid, row(halfWay).step], ["wamid.cv", "experience"]);

  // Through the webhook, with the time WhatsApp puts on the message.
  for (const [age, expected] of [[0, ["list"]], [6 * 60, []]] as Array<[number, string[]]>) {
    const webhook = parked(5 * 60);
    await run(webhook, async (seen) => {
      const document = { filename: "cv.pdf", id: "d1", mime_type: "application/pdf" };
      const timestamp = String(Math.floor(Date.now() / 1000) - age);
      assert.deepEqual((await deliver({ messages: [{ document, from: WA_ID, id: "wamid.d", timestamp, type: "document" }] })).outcomes, ["enqueued"]);
      assert.deepEqual(kinds(seen), expected, `a CV sent ${age} seconds ago`);
    });
  }

  // The half-hourly reminder read them before they answered: the old question must not go out after it.
  const answeredMeanwhile = parked(3 * 60 * 60, { job_title_family: "medical_rep", step: "background" });
  await run(answeredMeanwhile, async (seen) => {
    const asRead = structuredClone(row(answeredMeanwhile)) as unknown as OpenSessionRow;
    Object.assign(row(answeredMeanwhile), { background: "pharmacy", step: "region", updated_at: secondsAgo(1) });
    assert.equal(await reaskQuietSession(asRead), "nothing_to_ask");
    assert.deepEqual(kinds(seen), []);
  });
}

async function alreadyHired(): Promise<void> {
  const arrival = (id: string, candidateId: string): Row => ({
    candidate_id: candidateId, channel: "whatsapp", id, provider_message_id: `wamid.${id}`, sender_identifier: `+${WA_ID}`,
  });
  const sender = (candidate: Row, employees: Row[] = [], arrivals: Row[] = [arrival("e1", CANDIDATE_ID)]): StandIn => {
    const standIn = scene({ candidate: { phone: "01000000001", ...candidate }, enabled: false });
    standIn.tables[SESSIONS] = [];
    standIn.tables.employees = employees;
    standIn.tables.ats_cv_intake_events = arrivals;
    return standIn;
  };
  const employee = (employment_status: string, mobile_number = "1000000001"): Row => ({ employment_status, hr_id: `T-${employment_status}`, mobile_number });
  const outcome = async (standIn: StandIn) => {
    let result = "";
    const seen = await run(standIn, async () => void (result = await sendCv("wamid.new", secondsAgo(0))));
    return { asked: kinds(seen), conversations: standIn.tables[SESSIONS].length, result };
  };
  const quiet = { asked: [], conversations: 0, result: "skipped_hired" };
  const asked = { asked: ["list"], conversations: 1, result: "asked" };

  assert.deepEqual(await outcome(sender({ status: "hired" }, [employee("active")])), quiet, "somebody working here is not asked what job they want");
  assert.deepEqual(await outcome(sender({ status: "hired" })), quiet, "nor somebody hired who has not started");
  assert.deepEqual(await outcome(sender({ status: "hired" }, [employee("resigned"), employee("active", "01000000001")])), quiet, "nor somebody who left and came back");

  assert.deepEqual(await outcome(sender({ status: "hired" }, [employee("resigned")])), asked, "somebody who left and applies again is an applicant");
  assert.deepEqual(await outcome(sender({ phone: "01222222222", status: "hired" }, [employee("terminated", "1222222222")])), asked, "found by the number on their record too");
  assert.deepEqual(await outcome(sender({ phone: "01222222222", status: "hired" }, [employee("terminated")])), asked, "and by the number they write from");
  assert.deepEqual(await outcome(sender({ status: "hired" }, [employee("resigned", "1055555555")])), quiet, "another person who left says nothing about them");
  for (const status of ["rejected", "shortlisted", "new"]) assert.deepEqual(await outcome(sender({ status })), asked, `${status} is asked as before`);
  assert.deepEqual(
    await outcome(sender({ status: "hired" }, [employee("active", "1055555555")], [arrival("e1", CANDIDATE_ID), arrival("e2", "44444444-4444-4444-8444-444444444444")])),
    asked,
    "a number that sends other people's CVs is nobody in particular",
  );

  const broken = sender({ status: "hired" }, [employee("active")]);
  broken.failReads = { employees: () => ({ body: { code: "57014", message: "timeout" }, status: 500 }) };
  assert.deepEqual(await outcome(broken), asked, "a read that fails never leaves an applicant without an answer");

  // Hired in the middle of the conversation: it closes, and none is opened in its place.
  const during = scene({ candidate: { phone: "01000000001", status: "hired", status_changed_at: secondsAgo(60) }, enabled: false, session: { applied_candidate_id: CANDIDATE_ID, updated_at: secondsAgo(600) } });
  during.tables.employees = [employee("active")];
  during.tables.ats_cv_intake_events = [arrival("e1", CANDIDATE_ID)];
  assert.deepEqual(await outcome(during), { ...quiet, conversations: 1 });
  assert.ok(row(during).completed_at);
}

async function almostDone(): Promise<void> {
  const HIS = "Almost done — what monthly net salary are you looking for?\n\nSend it as a normal message, in EGP.";
  const PLAIN = "What monthly net salary are you looking for?\n\nSend it as a normal message, in EGP.";
  const LAST = HIS.replace("Almost done", "Last question");
  for (const [text, left, expected] of [
    [HIS, 13, PLAIN], [HIS, 4, PLAIN], [HIS, 3, HIS], [HIS, 0, HIS], [HIS, null, PLAIN],
    [LAST, 1, PLAIN], [LAST, 0, LAST],
    ["What salary?", 13, "What salary?"], ["Almost done —", 13, "Almost done —"],
  ] as Array<[string, number | null, string]>) {
    assert.equal(withTrueOpener(text, left), expected, `${text.slice(0, 14)} with ${left} to come`);
  }

  const many = Array.from({ length: 5 }, (_, index) => question(`pers_${index}`, index, { applies_to_role_families: ["personnel"] }));
  const beforeSalary = { experience: null, job_title_family: "medical_rep", region_code: "CA", area_name: "Nasr City", background: "pharmacy", step: "experience" };
  const asks = async (questions: Row[], session: Row, act: (standIn: StandIn) => Promise<unknown>, failing = false) => {
    const standIn = chat(session, { questions });
    standIn.tables.ats_whatsapp_question_prompts = [{ body_text: HIS, question_key: "salary" }];
    if (failing) standIn.failReads = { ats_whatsapp_screening_questions: () => ({ body: { code: "57014", message: "timeout" }, status: 500 }) };
    const seen = await run(standIn, async () => void (await act(standIn)));
    return texts(seen);
  };
  const tapExperience = () => handleClassifyReply({ phoneNumberId: LINE, rowId: "phx:experience:1_3", waId: WA_ID });
  assert.deepEqual(await asks(QUESTIONS, beforeSalary, tapExperience), [HIS], "three left for a Medical Rep: his words, whole");
  assert.deepEqual(await asks([...QUESTIONS, question("more", 4)], beforeSalary, tapExperience), [PLAIN], "four left: the promise goes, every other word stays");
  assert.deepEqual(
    await asks([...QUESTIONS, question("more", 4)], { ...beforeSalary, extra_answers: { car: "Yes" } }, tapExperience),
    [HIS],
    "what they answered already is not still to come",
  );
  assert.deepEqual(await asks(QUESTIONS, beforeSalary, tapExperience, true), [PLAIN], "the salary is asked even when the rest cannot be counted");

  const personnel = { job_title_family: "personnel", step: "salary", updated_at: secondsAgo(300) };
  assert.deepEqual(await asks(many, personnel, () => sendCv("wamid.second", secondsAgo(0))), [PLAIN], "and the same when it is asked again");
}

async function aRuleHeTookAway(): Promise<void> {
  const on = { job_title_family: "medical_rep", region_code: "CA", step: "extra" };
  const ending = { end_on: { message: GOODBYE, values: ["no"] } };
  const tapNo = async (change: Row) => {
    const standIn = chat({ ...on, extra_current_question_key: "cairo" }, { questions: [question("cairo", 1, { ...ending, ...change }), question("car", 2)] });
    const seen = await run(standIn, async () => {
      const outcome = await handleExtraQuestionReply({ phoneNumberId: LINE, rowId: "phx:extra:cairo:no", waId: WA_ID });
      assert.equal(outcome, Object.keys(change).length > 0 ? "advanced" : "completed");
    });
    assert.deepEqual(row(standIn).extra_answers, { cairo: "No" }, "their answer is kept either way");
    return { goodbye: texts(seen).includes(GOODBYE), next: row(standIn).extra_current_question_key };
  };
  assert.deepEqual(await tapNo({}), { goodbye: true, next: null }, "a rule in force ends it");
  assert.deepEqual(await tapNo({ is_active: false }), { goodbye: false, next: "car" }, "a retired question turns nobody away");
  assert.deepEqual(await tapNo({ applies_to_role_families: ["personnel"] }), { goodbye: false, next: "car" }, "nor one he took off their role");

  // A question typed into is not an ending one, and goes on as before when it is retired.
  const typed = chat({ ...on, extra_current_question_key: "notice" }, { questions: [question("notice", 1, { is_active: false, kind: "free_text", options: null }), question("car", 2)] });
  await run(typed, async () => {
    assert.equal(await handleClassifyText({ phoneNumberId: LINE, text: "Two weeks", waId: WA_ID }), "not_awaiting_text");
    assert.equal(await handleExtraQuestionText({ phoneNumberId: LINE, text: "Two weeks", waId: WA_ID }), "advanced");
  });
  assert.deepEqual(row(typed).extra_answers, { notice: "Two weeks" });
}

export async function runWhatsAppLiveChatTests(): Promise<void> {
  await aSecondCv();
  await alreadyHired();
  await almostDone();
  await aRuleHeTookAway();
}
