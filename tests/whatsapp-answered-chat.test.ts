import assert from "node:assert/strict";

import { clearlyOneGivenName, GIVEN_NAME_LINES } from "../src/lib/recruitment/given-names.ts";
import { clearlyOnePersonsCvs, clearlyTheSendersCv } from "../src/lib/recruitment/inbound/facebook-cv-join.ts";
import { drainInboundIntake } from "../src/lib/recruitment/inbound/intake-worker.ts";
import { chatJustAnswered, settleFileAfterAnsweredChat } from "../src/lib/recruitment/inbound/whatsapp-answered-chat.ts";
import { CLOSING_OUTRO_DEFAULT } from "../src/lib/recruitment/inbound/whatsapp-classify-menus.ts";
import { startClassification } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import type { Row, Seen, StandIn } from "./support/postgrest-stand-in.ts";
import {
  CANDIDATE_ID,
  deliver,
  LINE,
  question,
  QUESTIONS,
  row,
  run,
  scene,
  sentToApplicant,
  SESSION_ID,
  SESSIONS,
  WA_ID,
} from "./support/whatsapp-screening-form-scene.ts";
import { DOCX, wordCvBytes } from "./support/word-cv.ts";

// "Fix the repeats" (the owner, 23 Dec 2026): somebody who had just answered every question and sent another
// file was asked everything again. For an hour the file is about the application they made: it is answered
// with the closing line, and once it is read the answers follow it, or its own person is asked. A doubt is asked.

const USER_ID = "EG.13491208655302741918";
const OTHER_ID = "33333333-3333-4333-8333-333333333333";
/** A sender Meta gives no number for. Their CV is matched to a record on file by the email it prints. */
const USERNAME = { payload: { from: null, userId: USER_ID, username: "stand.in" }, session: { wa_id: USER_ID } };
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A Medical Rep who answered everything, `finished` minutes ago. */
const answered = (finished: number, over: Row = {}): Row => {
  const at = minutesAgo(finished);
  return {
    applied_at: at,
    applied_candidate_id: CANDIDATE_ID,
    area_name: "Nasr City",
    background: "pharmacy",
    completed_at: at,
    expected_salary: "15000",
    experience: "1_3",
    extra_answers: { cairo: "Yes", car: "Yes", notice: "Two weeks" },
    job_title_family: "medical_rep",
    region_code: "CA",
    started_at: minutesAgo(finished + 5),
    step: "extra",
    updated_at: at,
    ...over,
  };
};
/** Nothing answered, and nobody on it yet. */
const atQuestionOne = (): Row =>
  answered(5, {
    applied_at: null, applied_candidate_id: null, area_name: null, background: null, completed_at: null, expected_salary: null, experience: null,
    extra_answers: {}, job_title_family: null, region_code: null, step: "job_title",
  });
const finishedChat = (finished: number, session: Row = {}, over: Parameters<typeof scene>[0] = {}) => {
  const standIn = scene({ candidate: { declared_role_family: "medical_rep" }, enabled: false, ...over, session: answered(finished, session) });
  standIn.tables.whatsapp_inbox_messages = [];
  return standIn;
};
const sendFile = (cvWamid = "wamid.second", sentAt = minutesAgo(0), waId = WA_ID) =>
  startClassification({ cvWamid, historical: false, isImportSender: false, phoneNumberId: LINE, sentAt, waId });
const said = (seen: Seen[]) => sentToApplicant(seen).map((message) => message.text?.body ?? message.interactive?.type ?? "");

/** What the file brings: the outcome, what they are sent, and how many conversations there are after it. */
async function brings(standIn: StandIn, send: () => Promise<string> = sendFile) {
  let outcome = "";
  const seen = await run(standIn, async () => void (outcome = await send()));
  return { chats: standIn.tables[SESSIONS].length, outcome, said: said(seen) };
}
const CLOSING = { chats: 1, outcome: "closing_repeated", said: [CLOSING_OUTRO_DEFAULT] };
const QUIET = { chats: 1, outcome: "already_answered", said: [] };
const ASKED = { chats: 2, outcome: "asked", said: ["list"] };

async function asksNothingAgain(): Promise<void> {
  assert.deepEqual(await brings(finishedChat(3)), CLOSING, "three minutes after the last answer: one line, no question");
  assert.deepEqual(await brings(finishedChat(59)), CLOSING);
  assert.deepEqual(await brings(finishedChat(61)), ASKED, "after an hour it is a new application");
  assert.deepEqual(await brings(finishedChat(0.3)), QUIET, "they read the same line seconds ago");
  assert.deepEqual(await brings(finishedChat(10), () => sendFile("wamid.late", minutesAgo(11))), QUIET, "sent before they finished, delivered late");

  const three = finishedChat(3);
  await run(three, async (seen) => {
    const outcomes = await Promise.all([sendFile("wamid.a"), sendFile("wamid.b"), sendFile("wamid.c")]);
    assert.deepEqual(outcomes.sort(), ["already_answered", "already_answered", "closing_repeated"]);
    assert.deepEqual(said(seen), [CLOSING_OUTRO_DEFAULT], "three files at once bring one line");
    assert.equal(await sendFile("wamid.d"), "already_answered", "and the next one, seconds later, brings nothing more");
  });

  const his = finishedChat(3);
  his.tables.ats_whatsapp_auto_replies = [{ body_text: "We have your file, thank you.", reply_key: "closing_outro" }];
  const [closing] = (await brings(his)).said;
  assert.equal(closing, "We have your file, thank you.", "in his own words when he has saved some");

  const withHr = finishedChat(3);
  withHr.tables.whatsapp_inbox_messages = [
    { contact_wa_id: WA_ID, direction: "outbound", origin: "inbox", sent_at: minutesAgo(1), sent_by_hr_id: "T-1", template_name: null },
  ];
  assert.deepEqual(await brings(withHr), QUIET, "somebody from HR is talking to them: the bot stays out of it");
}

/** Everybody the hour is not for is asked, exactly as before. */
async function asksWhoeverHasNotAnswered(): Promise<void> {
  const without = (key: string) => ({ extra_answers: { cairo: "Yes", car: "Yes", notice: "Two weeks", [key]: undefined } });
  for (const [why, standIn] of [
    ["the salary was never answered", finishedChat(3, { expected_salary: null })],
    ["nor what job they want", finishedChat(3, { job_title_family: null })],
    ["one of his own questions was never answered", finishedChat(3, without("car"))],
    ["an answer had ended it", finishedChat(3, { extra_answers: { cairo: "No", car: "Yes", notice: "Two weeks" } })],
    ["turned down since", finishedChat(3, {}, { candidate: { status: "rejected", status_changed_at: minutesAgo(1) } })],
    ["still open, so never finished", finishedChat(61, { completed_at: null, step: "salary", updated_at: minutesAgo(0.1) })],
  ] as Array<[string, StandIn]>) {
    const { outcome, said: messages } = await brings(standIn);
    assert.equal(outcome, why.startsWith("still open") ? "already_open" : "asked", why);
    assert.ok(!messages.includes(CLOSING_OUTRO_DEFAULT), why);
  }

  const never = question("bike", 4, { show_if: { question_key: "car", values: ["no"] } });
  assert.deepEqual(await brings(finishedChat(3, {}, { questions: [...QUESTIONS, never] })), CLOSING, "a question they were never shown is not missing");
  const elsewhere = question("abroad", 5, { applies_to_role_families: ["personnel"] });
  assert.deepEqual(await brings(finishedChat(3, {}, { questions: [...QUESTIONS, elsewhere] })), CLOSING, "nor one another role is asked");

  const newer = finishedChat(3);
  newer.tables[SESSIONS].push({ ...newer.tables[SESSIONS][0], ...answered(2, { expected_salary: null }), id: OTHER_ID });
  assert.equal((await brings(newer)).outcome, "asked", "the last conversation is the one that counts");

  const closing = finishedChat(3, { completed_at: null });
  await run(closing, async () => assert.equal(await chatJustAnswered(WA_ID, Date.now()), null, "the last answer is in and the chat is not over yet"));

  const since = finishedChat(3);
  since.tables[SESSIONS].push({ ...since.tables[SESSIONS][0], completed_at: null, id: OTHER_ID });
  await run(since, async () => assert.equal((await chatJustAnswered(WA_ID, Date.now()))?.id, SESSION_ID, "one still open is not the last one they finished"));

  const broken = finishedChat(3);
  broken.failReads = { ats_whatsapp_screening_questions: () => ({ body: { code: "57014", message: "timeout" }, status: 500 }) };
  assert.deepEqual(await brings(broken), ASKED, "a read that fails never leaves an applicant without an answer");
}

/** Through the webhook: the line counts in what one delivery may send, and a username sender gets it too. */
async function throughTheWebhook(): Promise<void> {
  const document = (id: string, over: Row = {}): Row => ({
    document: { filename: "cv.pdf", id, mime_type: "application/pdf" }, from: WA_ID, id: `wamid.${id}`,
    timestamp: String(Math.floor(Date.now() / 1000)), type: "document", ...over,
  });

  const five = finishedChat(3);
  const senders = Array.from({ length: 5 }, (_, index) => `20100000000${index + 1}`);
  five.tables[SESSIONS] = senders.map((wa_id, index) => ({ ...five.tables[SESSIONS][0], id: `${index}${SESSION_ID.slice(1)}`, wa_id }));
  await run(five, async (seen) => {
    await deliver({ messages: senders.map((from) => document(`d${from}`, { from })) });
    assert.deepEqual(said(seen), Array(3).fill(CLOSING_OUTRO_DEFAULT), "one delivery sends three messages at most");
    assert.equal(five.tables.ats_inbound_intake_queue.length, 5, "and every file is kept");
    const { sentAt } = five.tables.ats_inbound_intake_queue[0].payload as { sentAt: string };
    assert.ok(Math.abs(Date.now() - Date.parse(sentAt)) < 60_000, "with the time it was sent, which decides the hour when it is read");
  });

  const username = finishedChat(3, { wa_id: USER_ID });
  await run(username, async (seen) => {
    const { from, ...anonymous } = document("u1");
    assert.ok(from);
    await deliver({ contacts: [{ profile: { name: "Test" }, user_id: USER_ID }], messages: [{ ...anonymous, from_user_id: USER_ID }] });
    assert.deepEqual(said(seen), [CLOSING_OUTRO_DEFAULT]);
    const [message] = sentToApplicant(seen) as unknown as Array<{ recipient?: string; to?: string }>;
    assert.deepEqual([message.recipient, message.to], [USER_ID, undefined]);
  });
}

type Reading = { read: Seen[]; second: Row | undefined; standIn: StandIn };
type Failing = { reads?: string; writes?: string; when?: (seen: Seen) => boolean };
const DOWN = { body: { message: "down" }, status: 500 };

/**
 * The file, read by the real worker: queued, claimed, downloaded, opened and filed. `first` is what the CV
 * already on file prints, and `page` what this one does.
 */
async function reads(input: {
  arrived?: number;
  attempt?: number;
  before?: (standIn: StandIn) => void;
  /** What the database refuses on the first try. The queue then tries again, unless this was the last one. */
  failing?: Failing;
  first?: Record<string, string> | null;
  /** What happens before the second try, for a file that has to wait. */
  meanwhile?: (standIn: StandIn) => void;
  page: string[];
  payload?: Row;
  session?: Row;
}): Promise<Reading> {
  const standIn = finishedChat(5, input.session);
  const bytes = await wordCvBytes(...input.page);
  const meta = standIn.outbound!;
  standIn.outbound = (seen, world) => {
    if (seen.target === "files.example.test") return { body: bytes, status: 200 };
    if (seen.method === "GET" && seen.target === "graph.facebook.com") return { body: { mime_type: DOCX, url: "https://files.example.test/cv" }, status: 200 };
    return meta(seen, world);
  };
  const attempt = input.attempt ?? 1;
  const waiting = [0, 1].map((later) => (
    {
      attempts: attempt + later, channel: "whatsapp", created_at: minutesAgo(input.arrived ?? 1), id: "queue-1", max_attempts: 5, provider_message_id: "wamid.second",
      payload: {
        caption: null, contactName: "Somebody's handset", deliveredToDisplayNumber: null, deliveredToPhoneNumberId: LINE, filename: "scan0001.docx",
        forwarded: false, from: WA_ID, historical: false, kind: "whatsapp", mediaId: "media-1", messageType: "document", mimeType: DOCX,
        sourceContext: null, userId: null, username: null, wamid: "wamid.second", ...input.payload,
      },
    }
  ));
  let tries = 0;
  standIn.rpc = {
    ats_merge_screening_answer: ({ p_candidate_id, p_key, p_value }, { tables }) => {
      const person = tables.ats_candidates.find((candidate) => candidate.id === p_candidate_id)!;
      person.screening_extra_answers = { ...(person.screening_extra_answers as Row), [String(p_key)]: p_value };
      return null;
    },
    claim_next_inbound_intake: () => waiting.splice(0, 1),
  };
  standIn.storage = () => ({ body: { Id: "stand-in", Key: "stand-in" }, status: 200 });
  Object.assign(standIn.tables, { ats_candidate_cv_extractions: [], ats_files: [], ats_inbound_intake_queue: [{ ...waiting[0] }] });
  if (input.first) {
    standIn.tables.ats_candidate_cv_extractions.push({ candidate_id: CANDIDATE_ID, created_at: minutesAgo(6), extracted_fields: printed(input.first), id: "first-read" });
    standIn.tables.ats_cv_intake_events.push({ candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: minutesAgo(6), id: "first-event", outcome: "candidate_created", provider_message_id: "wamid.cv" });
  }
  if (input.first === null) standIn.tables.ats_candidates = [];
  input.before?.(standIn);
  const { failing } = input;
  const refuse = (seen: Seen) => (failing && tries === 1 && (failing.when?.(seen) ?? true) ? DOWN : null);
  if (failing?.reads) standIn.failReads = { [failing.reads]: refuse };
  // One message is one intake event: the second try finds the first one's.
  const filedAlready = (seen: Seen) =>
    seen.method === "POST" && standIn.tables.ats_cv_intake_events.some((event) => event.provider_message_id === (seen.body as Row).provider_message_id) ? { body: { code: "23505", message: "duplicate key" }, status: 409 } : null;
  standIn.failWrites = { ats_cv_intake_events: filedAlready, ...(failing?.writes ? { [failing.writes]: refuse } : {}) };
  const had = new Set(standIn.tables.ats_candidates.map((candidate) => candidate.id));

  const read = await run(standIn, async () => {
    const once = async () => {
      tries += 1;
      return (await drainInboundIntake(1)).results[0]?.status;
    };
    const first = await once();
    if (!(failing || input.meanwhile) || attempt === 5) return assert.equal(first, "done");
    assert.equal(first, "retry", "the queue tries again");
    input.meanwhile?.(standIn);
    assert.equal(await once(), "done");
  });
  return { read, second: standIn.tables.ats_candidates.find((candidate) => !had.has(candidate.id)), standIn };
}
const printed = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { confidence: "high" as const, value }]));

const HER = { email: "sara@example.test", fullName: "Sara Adel Mahmoud", phone: "01000000001" };
const HER_ANSWERS = { background: "Pharmacy", role: "medical_rep", salary: "15000" };
/** What a record holds of somebody who answered all six, some other day. */
const ALL_SIX = { declared_background: "Pharmacy", declared_expected_salary: "9000", declared_experience: "1 to 3 years", preferred_area_name: "Nasr City", preferred_region_code: "CA" };
const HIS_OWN_THREE = { cairo: "Yes", car: "No", notice: "A month" };
const answersOf = (person: Row | undefined) => ({
  background: person?.declared_background, role: person?.declared_role_family, salary: person?.declared_expected_salary,
});

async function theAnswersFollowTheFile(): Promise<void> {
  // An English copy of her CV with no email on it starts a second record: the answers are on both.
  const copy = await reads({ first: HER, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"] });
  assert.ok(copy.second, "the copy is a second record");
  assert.deepEqual(answersOf(copy.second), HER_ANSWERS);
  assert.deepEqual(copy.second.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" });
  assert.deepEqual(said(copy.read), [], "and nothing is asked");
  assert.equal(copy.standIn.tables[SESSIONS].length, 1);
  assert.equal(row(copy.standIn).applied_candidate_id, CANDIDATE_ID, "the conversation stays with the record it was held about");

  // Somebody else's CV, from her phone: he has answered nothing, and is asked.
  const his = await reads({ first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"] });
  assert.ok(his.second);
  assert.equal(his.second.declared_role_family ?? null, null, "her answers are never his");
  assert.deepEqual(his.second.screening_extra_answers ?? {}, {});
  assert.deepEqual(said(his.read), ["list"]);
  assert.deepEqual(
    his.standIn.tables[SESSIONS].map((chat) => [chat.cv_wamid, chat.applied_candidate_id ?? null]),
    [["wamid.cv", CANDIDATE_ID], ["wamid.second", null]],
    "in a conversation of his own, opened by his own CV",
  );

  // Not to be told, or her brother with the family's number on his CV: he is not given hers, and he is asked.
  for (const page of [["Karim Fathy Nabil"], ["Karim Adel Mahmoud", "Mobile: 01000000001"]]) {
    const unclear = await reads({ first: HER, page });
    assert.deepEqual([unclear.second?.declared_role_family ?? null, said(unclear.read), unclear.standIn.tables[SESSIONS].length], [null, ["list"], 2], page.join(" "));
  }
}

/** Nobody is on the conversation: the first file was never a CV. The next one is hers when it says so. */
async function theFirstFileWasNeverACv(): Promise<void> {
  const session = { applied_at: null, applied_candidate_id: null };
  for (const [why, over] of [
    ["she writes from the number on it", { page: ["Sara Adel Mahmoud", "Mobile: +20 100 123 4567"], payload: { contactName: "Sara Refaat", from: "201001234567" }, session: { ...session, wa_id: "201001234567" } }],
    ["the name on it is hers on WhatsApp", { page: ["Sara Adel Mahmoud", "Mobile: 01555555555"], payload: { contactName: "Dr Sara 🌸" } }],
  ] as Array<[string, Partial<Parameters<typeof reads>[0]>]>) {
    const hers = await reads({ first: null, page: [], session, ...over });
    assert.deepEqual(answersOf(hers.second), HER_ANSWERS, why);
    assert.deepEqual(hers.second?.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" }, why);
    assert.equal(row(hers.standIn).applied_candidate_id, hers.second?.id, "and the conversation is hers from now on");
    assert.equal(row(hers.standIn).updated_at, row(hers.standIn).completed_at, "reading a CV is not the bot writing to them");
    assert.deepEqual(said(hers.read), [], why);
  }

  // The only CV this number ever sent, and still not hers.
  const his = await reads({ first: null, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], payload: { contactName: "Sara Adel" }, session });
  assert.deepEqual([his.second?.declared_role_family ?? null, said(his.read)], [null, ["list"]]);
  assert.deepEqual(his.second?.screening_extra_answers ?? {}, {});
  assert.equal(row(his.standIn).applied_candidate_id, null, "her answers wait for her");

  // No name the reader could make out, or her name as his second one: a doubt, so it is asked.
  for (const [page, contactName] of [[["CURRICULUM VITAE", "Mobile: +20 100 123 4567"], "Sara Adel"], [["Karim Fathy Nabil", "Mobile: +20 100 123 4567"], "Sara Karim"]] as Array<[string[], string]>) {
    const doubt = await reads({ first: null, page, payload: { contactName, from: "201001234567" }, session: { ...session, wa_id: "201001234567" } });
    assert.deepEqual([doubt.second?.declared_role_family ?? null, said(doubt.read)], [null, ["list"]], page.join(" "));
  }
}

/** Somebody from HR is talking on this phone. */
const hrIsWriting = ({ tables }: StandIn): void =>
  void tables.whatsapp_inbox_messages.push({ contact_wa_id: WA_ID, direction: "outbound", origin: "inbox", sent_at: minutesAgo(1), sent_by_hr_id: "T-1", template_name: null });

const HIM = { fullName: "Karim Fathy Nabil", phone: "01222222222" };
/** Karim's own record, with his CV read on it. */
const hisRecord = ({ tables }: StandIn, over: Row = {}): void => {
  tables.ats_candidates.push({ answer_marks: {}, archived_at: null, declared_role_family: "medical_rep", full_name: HIM.fullName, id: OTHER_ID, screening_extra_answers: {}, status: "new", ...over });
  tables.ats_candidate_cv_extractions.push({ candidate_id: OTHER_ID, created_at: minutesAgo(4), extracted_fields: printed(HIM), id: "his-read" });
};

/** The file that opened the conversation is still in the queue: whose answers they are is not known until it is read. */
async function theFirstFileIsReadFirst(): Promise<void> {
  const wait = {
    before: ({ tables }: StandIn) => void tables.ats_inbound_intake_queue.push({ channel: "whatsapp", finished_at: null, id: "queue-0", provider_message_id: "wamid.cv" }),
    first: null, page: ["Sara Adel Mahmoud", "Mobile: 01555555555"], payload: { contactName: "Sara Adel" }, session: { applied_at: null, applied_candidate_id: null },
  };
  const isRead = (standIn: StandIn, candidate_id: string | null) => {
    standIn.tables.ats_inbound_intake_queue.find((queued) => queued.id === "queue-0")!.finished_at = minutesAgo(0);
    standIn.tables.ats_cv_intake_events.push({ candidate_id, channel: "whatsapp", id: "first-event", outcome: "candidate_created", provider_message_id: "wamid.cv" });
  };

  const his = await reads({ ...wait, meanwhile: (standIn) => { hisRecord(standIn); isRead(standIn, OTHER_ID); } });
  assert.deepEqual([his.second?.declared_role_family ?? null, said(his.read)], [null, ["list"]], "it was his: the answers were his, and she is asked");
  assert.equal(row(his.standIn).applied_candidate_id, null, "and hers is not the record they are kept with");

  const nobodys = await reads({ ...wait, meanwhile: (standIn) => isRead(standIn, null) });
  assert.deepEqual([answersOf(nobodys.second), said(nobodys.read)], [HER_ANSWERS, []], "it was a photo: the answers were hers");
  assert.equal(row(nobodys.standIn).applied_candidate_id, nobodys.second?.id);
}

/** A Facebook hiring form made her record, with the role on it. Her first file was a photo. */
async function aFacebookApplicant(): Promise<void> {
  const session = { applied_at: null, applied_candidate_id: null, cv_wamid: "wamid.photo" };
  const joinsHerForm = async (contactName: string, over: Row = {}) => {
    const { read, second, standIn } = await reads({ before: ({ tables }) => void tables.ats_candidates.push({ ...form, ...over }), first: null, page, payload: { contactName }, session });
    assert.equal(second, undefined, "her CV joins her form");
    const [record] = standIn.tables.ats_candidates;
    return { answers: record.screening_extra_answers, owner: row(standIn).applied_candidate_id, salary: answersOf(record).salary ?? null, said: said(read) };
  };
  const page = ["Sara Adel Mahmoud", "Mobile: 01000000001"];
  const form = { answer_marks: {}, archived_at: null, cv_external_url: null, declared_role_family: "medical_rep", email: null, full_name: "Sara Adel Mahmoud", id: OTHER_ID, phone: "01000000001", phone_norm: WA_ID, screening_extra_answers: {}, source: "facebook", status: "new", whatsapp: null };
  for (const over of [{}, { phone_norm: "201099999999", whatsapp: "0100 000 0001" }]) {
    assert.deepEqual(await joinsHerForm("Sara 🌸", over), { answers: { cairo: "Yes", car: "Yes", notice: "Two weeks" }, owner: OTHER_ID, said: [], salary: "15000" }, "the answers are hers");
  }
  // WhatsApp shows another name: a brother can have answered on this phone. She is asked, and nothing is written.
  assert.deepEqual(await joinsHerForm("Om Youssef"), { answers: {}, owner: null, said: ["list"], salary: null });

  // The same for somebody on file some other way, who has answered before: asking again is better than losing the answers.
  const email = "sara@example.test";
  const known = { ...form, ...ALL_SIX, email, email_norm: email, screening_extra_answers: HIS_OWN_THREE, source: "careers", phone_norm: null };
  const again = await reads({ before: ({ tables }) => void tables.ats_candidates.push(known), first: null, page: ["Sara Adel Mahmoud", email], payload: { ...USERNAME.payload, contactName: "Om Youssef" }, session: { ...session, wa_id: USER_ID } });
  assert.equal(again.second, undefined);
  assert.deepEqual([said(again.read), row(again.standIn).applied_candidate_id], [["list"], null]);
}

/** While question one still waits, a file read is somebody's: the same person's newer CV, or anybody else's. */
async function aFileWhileQuestionOneWaits(): Promise<void> {
  const open = atQuestionOne();
  for (const [why, takes, page, over] of [
    ["her newer CV: the answers will be on the one she sent last", true, ["Sara Adel Mahmoud", "Mobile: 01000000001"], {}],
    ["his CV: the conversation is hers", false, ["Karim Fathy Nabil", "Mobile: 01222222222"], {}],
    ["she has answered already", false, ["Sara Adel Mahmoud", "Mobile: 01000000001"], { job_title_family: "medical_rep", step: "background" }],
    ["HR opened it about that record", false, ["Sara Adel Mahmoud", "Mobile: 01000000001"], { applied_candidate_id: CANDIDATE_ID }],
  ] as Array<[string, boolean, string[], Row]>) {
    const { read, standIn } = await reads({ first: HER, page, session: { ...open, ...over } });
    assert.deepEqual([row(standIn).cv_wamid, said(read)], [takes ? "wamid.second" : "wamid.cv", []], why);
  }
  const page = ["Sara Adel Mahmoud", "Mobile: 01000000001"];
  const old = await reads({ first: HER, page, payload: { historical: true }, session: open });
  assert.equal(row(old.standIn).cv_wamid, "wamid.cv", "an old chat read back from the phone is not her newer CV");

  // One she never answered was closed last month, and somebody else is at question one on another phone.
  const others = [{ completed_at: minutesAgo(40_000), cv_wamid: "wamid.old", id: OTHER_ID }, { cv_wamid: "wamid.theirs", id: CANDIDATE_ID, wa_id: "201099999999" }];
  const amongOthers = await reads({ before: ({ tables }) => void tables[SESSIONS].push(...others.map((over) => ({ ...tables[SESSIONS][0], ...over }))), first: HER, page, session: open });
  assert.deepEqual(amongOthers.standIn.tables[SESSIONS].map((chat) => chat.cv_wamid), ["wamid.second", "wamid.old", "wamid.theirs"], "hers alone, and only the open one");
}

/** Settled straight away, for a file whose record was found some other way than by who sent it. */
async function theRecordItWentTo(): Promise<void> {
  const settles = async (candidateId: string, page: Record<string, string>, session: Row) => {
    const standIn = finishedChat(5, session);
    Object.assign(standIn.tables, {
      ats_candidate_cv_extractions: [{ candidate_id: candidateId, created_at: minutesAgo(1), extracted_fields: printed(page), id: "read" }],
      ats_cv_intake_events: [{ candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: minutesAgo(6), id: "first-event", outcome: "candidate_created", provider_message_id: "wamid.cv" }],
      ats_inbound_intake_queue: [],
    });
    let settled = false;
    const seen = await run(standIn, async () => {
      settled = await settleFileAfterAnsweredChat({
        candidateId, contactName: "Om Youssef", cvWamid: "wamid.second", phoneNumberId: LINE, queuedAt: minutesAgo(1), senderPhone: `+${WA_ID}`, sentAt: null, waId: WA_ID,
      });
    });
    return { said: said(seen), settled, wrote: seen.some((entry) => Boolean(entry.rpc) || (entry.method === "PATCH" && entry.table === "ats_candidates")) };
  };

  // The same page again, with no name the reader could make out. Her record has the conversation already, and what is
  // still to be written on it is written the ordinary way.
  const own = await settles(CANDIDATE_ID, { phone: "01000000001" }, { applied_at: null, applied_candidate_id: null });
  assert.deepEqual(own, { said: [], settled: false, wrote: false });
}

/** One phone, and somebody else asked on it since. */
async function somebodyElseWasAskedSince(): Promise<void> {
  const hisChat = (over: Row, record: Row = {}) => ({ before: (standIn: StandIn) => {
    const { tables } = standIn;
    hisRecord(standIn, record);
    tables.ats_cv_intake_events.push({ candidate_id: OTHER_ID, channel: "whatsapp", id: "his-event", outcome: "candidate_created", provider_message_id: "wamid.his" });
    tables[SESSIONS].push({ ...tables[SESSIONS][0], ...answered(1, { applied_candidate_id: OTHER_ID, cv_wamid: "wamid.his", expected_salary: "20000" }), id: OTHER_ID, started_at: minutesAgo(3), ...over });
  } });
  const open = { completed_at: null, expected_salary: null };

  const his = await reads({ arrived: 4, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...hisChat({}) });
  assert.deepEqual([answersOf(his.second).salary, said(his.read)], ["20000", []], "his second file has his own answers, not hers, and he is not asked twice");
  assert.equal(his.standIn.tables[SESSIONS][1].applied_candidate_id, OTHER_ID);

  const hers = await reads({ arrived: 4, first: HER, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], ...hisChat(open) });
  assert.deepEqual([answersOf(hers.second), said(hers.read)], [HER_ANSWERS, []], "hers has hers, while he is being asked");

  for (const [why, page] of [["he is being asked already", ["Karim Fathy Nabil", "Mobile: 01222222222"]], ["one person at a time", ["Mona Hany Sabry", "Mobile: 01111111111"]]] as Array<[string, string[]]>) {
    const { read, second, standIn } = await reads({ arrived: 4, first: HER, page, ...hisChat(open) });
    assert.deepEqual([second?.declared_role_family ?? null, said(read), standIn.tables[SESSIONS].length], [null, [], 2], why);
  }

  // He has not chosen a job yet, and this is his newer CV: his answers will be on the one he sent last.
  const newer = await reads({ arrived: 4, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...hisChat({ ...atQuestionOne(), applied_candidate_id: null }) });
  assert.deepEqual([newer.standIn.tables[SESSIONS].map((chat) => chat.cv_wamid), said(newer.read)], [["wamid.cv", "wamid.second"], []]);

  // She, then he, then another file of hers: she has answered as well, though his conversation is the last one.
  const herPage = ["Sara Adel Mahmoud", "Mobile: 01000000001"];
  const back = await reads({ arrived: 0, first: HER, page: herPage, ...hisChat({}) });
  assert.deepEqual([answersOf(back.second), said(back.read), back.standIn.tables[SESSIONS].length], [HER_ANSWERS, [], 2]);
  const hoursAgo = await reads({ arrived: 0, first: HER, page: herPage, session: answered(70), ...hisChat({}) });
  assert.deepEqual([answersOf(hoursAgo.second).salary ?? null, said(hoursAgo.read)], [null, ["list"]], "her own hour is over");

  // Last week he applied from this phone: what he said then is not an answer to today's application.
  const lastWeek = minutesAgo(7 * 24 * 60);
  const old = await reads({ arrived: 4, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...hisChat({ completed_at: lastWeek, started_at: lastWeek, updated_at: lastWeek }) });
  assert.deepEqual([answersOf(old.second).salary ?? null, said(old.read)], [null, ["list"]]);

  // An answer turned him away, and she finished after him: his next file is asked, as if she had never been there.
  for (const [why, over, record] of [
    ["turned away", { extra_answers: { cairo: "No", car: "Yes" } }, {}],
    ["stopped half-way", { expected_salary: null }, {}],
    ["rejected since", {}, { status: "rejected", status_changed_at: minutesAgo(1) }],
  ] as Array<[string, Row, Row]>) {
    const away = await reads({ arrived: 0, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], session: answered(2), ...hisChat({ ...answered(20), applied_candidate_id: OTHER_ID, started_at: minutesAgo(25), ...over }, record) });
    assert.deepEqual([away.second?.declared_role_family ?? null, said(away.read), away.standIn.tables[SESSIONS].length], [null, ["list"], 3], why);
  }

  // His file opened a conversation of its own, and an answer ended it before the file was read.
  const ended = await reads({ arrived: 4, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...hisChat({ applied_at: null, applied_candidate_id: null, cv_wamid: "wamid.second", extra_answers: { cairo: "No", car: "Yes" } }) });
  assert.deepEqual([ended.second?.declared_role_family, said(ended.read), ended.standIn.tables[SESSIONS].length], ["medical_rep", [], 2]);

  // His file did open a conversation, and he has begun to answer it: that is the one his record follows.
  const own = await reads({ arrived: 4, first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...hisChat({
    applied_at: null, applied_candidate_id: null, background: null, completed_at: null, cv_wamid: "wamid.second", expected_salary: null, extra_answers: {}, job_title_family: "personnel", step: "background",
  }) });
  assert.deepEqual([own.second?.declared_role_family, said(own.read)], ["personnel", []]);
  assert.equal(own.standIn.tables[SESSIONS][1].applied_candidate_id, own.second?.id);

  // She applied again before the file was read: the newer answers are the ones it gets.
  const again = await reads({ arrived: 4, first: HER, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], ...hisChat({ applied_candidate_id: CANDIDATE_ID, expected_salary: "17000" }) });
  assert.equal(answersOf(again.second).salary, "17000");
}

/** A read or a write that fails, or a server that restarts, is tried again and finished. */
async function aFailureIsTriedAgain(): Promise<void> {
  const karim = { first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"] };
  const itsRecord = (seen: Seen) => seen.params.get("select") === "extracted_fields";
  const laterChats = (seen: Seen) => seen.params.get("limit") === "20";
  const itsRole = (seen: Seen) => Boolean(seen.params.get("select")?.endsWith(",archived_at,status"));
  for (const failing of [{ reads: "ats_candidate_cv_extractions", when: itsRecord }, { reads: SESSIONS, when: laterChats }, { reads: "ats_whatsapp_screening_questions" }, { reads: "ats_candidates", when: itsRole }, { writes: SESSIONS }] as Failing[]) {
    const asked = await reads({ ...karim, failing });
    assert.deepEqual([said(asked.read), asked.standIn.tables[SESSIONS].length, asked.standIn.tables.ats_candidates.length], [["list"], 2, 2], JSON.stringify(failing));
    assert.equal(asked.second?.declared_role_family ?? null, null);
  }

  // Her chats could not be read, and her record had answers already: never a reason to leave her answers behind.
  const hers = await reads({
    before: ({ tables }) => void tables.ats_candidates.push({ answer_marks: {}, archived_at: null, declared_expected_salary: "9000", declared_role_family: "personnel", email: "sara.second@example.test", email_norm: "sara.second@example.test", full_name: "Sara Adel Mahmoud", id: OTHER_ID, screening_extra_answers: {}, status: "new" }),
    failing: { reads: SESSIONS, when: laterChats }, first: HER, page: ["Sara Adel Mahmoud", "Mobile: 01000000001", "sara.second@example.test"], ...USERNAME,
  });
  assert.deepEqual(answersOf(hers.standIn.tables.ats_candidates.find((candidate) => candidate.id === OTHER_ID)), HER_ANSWERS);

  // Stopped between his own questions and the six, or before the link: the second try does all of it.
  const session = { applied_at: null, applied_candidate_id: null };
  for (const failing of [
    { when: (seen) => seen.method === "PATCH" && "declared_role_family" in (seen.body as Row), writes: "ats_candidates" },
    { reads: "ats_inbound_intake_queue", when: (seen) => seen.params.get("provider_message_id") === "eq.wamid.cv" },
  ] as Failing[]) {
    const half = await reads({ failing, first: null, page: ["Sara Adel Mahmoud", "Mobile: 01555555555"], payload: { contactName: "Sara" }, session });
    assert.deepEqual(answersOf(half.second), HER_ANSWERS);
    assert.deepEqual(half.second?.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" });
    assert.equal(row(half.standIn).applied_candidate_id, half.second?.id);
  }

  // The last try, and whose it is still cannot be told: he is asked, and nobody is told that the CV was lost.
  const lastTry = { ...karim, attempt: 5, failing: { reads: "ats_candidate_cv_extractions", when: itsRecord } };
  const last = await reads(lastTry);
  assert.deepEqual([last.second?.declared_role_family ?? null, said(last.read), last.standIn.tables[SESSIONS].map((chat) => chat.cv_wamid)], [null, ["list"], ["wamid.cv", "wamid.second"]]);
  assert.deepEqual(said((await reads({ ...lastTry, before: hrIsWriting })).read), [], "but not over somebody from HR");
  const broken = await reads({ ...lastTry, failing: { reads: SESSIONS, when: (seen) => laterChats(seen) || seen.method === "POST", writes: SESSIONS } });
  assert.deepEqual([Boolean(broken.second), said(broken.read)], [true, []], "nothing works: the CV is still on file");

  // The file that opened the conversation was never read: the answers can be anybody's, so she is asked.
  const stuck = await reads({
    attempt: 5, before: ({ tables }) => void tables.ats_inbound_intake_queue.push({ channel: "whatsapp", finished_at: null, id: "queue-0", provider_message_id: "wamid.cv" }),
    first: null, page: ["Sara Adel Mahmoud", "Mobile: 01555555555"], payload: { contactName: "Sara Adel" }, session,
  });
  assert.deepEqual([stuck.second?.declared_role_family ?? null, said(stuck.read), row(stuck.standIn).applied_candidate_id], [null, ["list"], null]);
}

async function onlyWhatTheHourIsFor(): Promise<void> {
  const page = ["Karim Fathy Nabil", "Mobile: 01222222222", "karim@example.test"];

  // Already on file with his answers: he was asked before.
  const known = { ...ALL_SIX, archived_at: null, answer_marks: {}, declared_role_family: "medical_rep", email: "karim@example.test", email_norm: "karim@example.test", full_name: "Karim Fathy Nabil", id: OTHER_ID, screening_extra_answers: HIS_OWN_THREE, status: "new" };
  const again = await reads({ before: ({ tables }) => void tables.ats_candidates.push({ ...known }), first: HER, page, ...USERNAME });
  assert.equal(again.second, undefined, "matched, not made again");
  assert.deepEqual(said(again.read), [], "somebody whose answers we have is not asked for them");
  assert.deepEqual(again.standIn.tables.ats_candidates.find((candidate) => candidate.id === OTHER_ID)?.screening_extra_answers, HIS_OWN_THREE);

  // Turned down before, he is applying again. Or he stopped half-way, at one of the six or at one of the owner's own
  // questions, or an answer ended it: his CV is here again, and saying nothing would lose him.
  for (const over of [
    { status: "rejected" }, { archived_at: minutesAgo(9000) }, { declared_expected_salary: null }, { preferred_area_name: null },
    { screening_extra_answers: {} }, { screening_extra_answers: { cairo: "Yes", car: "No" } }, { screening_extra_answers: { ...HIS_OWN_THREE, cairo: "No" } },
  ]) {
    const before = ({ tables }: StandIn) => void tables.ats_candidates.push({ ...known, ...over });
    assert.deepEqual(said((await reads({ before, first: HER, page, ...USERNAME })).read), ["list"], JSON.stringify(over));
  }

  // An HR Section Head is never asked the salary, so having answered is every question of that role, the owner's own too.
  const HR_HEAD = { ...known, declared_expected_salary: null, declared_role_family: "hr_section_head" };
  const others = { applies_to_role_families: ["medical_rep"], body_text: null, hidden_options: null, option_labels: null };
  for (const [answers, expected] of [[{ hrsh: "Yes" }, []], [{ hrsh: "No" }, ["list"]], [{}, ["list"]]] as Array<[Row, string[]]>) {
    const before = ({ tables }: StandIn) => {
      tables.ats_candidates.push({ ...HR_HEAD, screening_extra_answers: answers });
      tables.ats_whatsapp_question_prompts = ["background", "region", "area", "experience", "salary"].map((question_key) => ({ ...others, question_key }));
      tables.ats_whatsapp_screening_questions.push(question("hrsh", 1, { applies_to_role_families: ["hr_section_head"], end_on: { message: "Thank you.", values: ["no"] } }));
    };
    assert.deepEqual(said((await reads({ before, first: HER, page, ...USERNAME })).read), expected, `HR Section Head, ${JSON.stringify(answers)}`);
  }

  // The same file again joins her own record.
  const hers = await reads({ before: ({ tables }) => void Object.assign(tables.ats_candidates[0], { email: HER.email, email_norm: HER.email }), first: HER, page: ["Sara Adel Mahmoud", HER.email], ...USERNAME });
  assert.equal(hers.second, undefined);
  assert.deepEqual(said(hers.read), []);
  assert.equal(hers.read.filter((entry) => entry.rpc === "ats_merge_screening_answer").length, 3, "her three answers are written to her own record once");

  // An answer HR corrected on her second record is the newer word.
  const corrected = await reads({
    before: ({ tables }) =>
      void tables.ats_candidates.push({ ...known, answer_marks: { salary: { at: minutesAgo(1), by: "T-1" } }, declared_expected_salary: "18000", declared_role_family: null, email: "sara.second@example.test", email_norm: "sara.second@example.test", full_name: "Sara Adel Mahmoud" }),
    first: HER,
    page: ["Sara Adel Mahmoud", "Mobile: 01000000001", "sara.second@example.test"],
    ...USERNAME,
  });
  const second = corrected.standIn.tables.ats_candidates.find((candidate) => candidate.id === OTHER_ID);
  assert.deepEqual([second?.declared_role_family, second?.declared_expected_salary], ["medical_rep", "18000"]);

  for (const [why, over] of [
    ["a file that came before they finished has the conversation it came in", { arrived: 6 }],
    ["an old chat read back from the phone asks nobody", { payload: { historical: true } }],
    ["after an hour the file opened a conversation of its own", { session: answered(70) }],
  ] as Array<[string, Partial<Parameters<typeof reads>[0]>]>) {
    const { read, second: his, standIn } = await reads({ first: HER, page, ...over });
    assert.ok(his, why);
    assert.deepEqual([said(read), standIn.tables[SESSIONS].length, his.declared_role_family ?? null], [[], 1, null], why);
  }

  // Somebody on another phone is being asked too: no reason to keep him waiting.
  const elsewhere = await reads({ before: ({ tables }) => void tables[SESSIONS].push({ ...tables[SESSIONS][0], ...atQuestionOne(), cv_wamid: "wamid.theirs", id: OTHER_ID, wa_id: "201099999999" }), first: HER, page });
  assert.deepEqual(said(elsewhere.read), ["list"]);

  // They were answered with the closing line. Then HR decided on her, or a question was added, and only then was his
  // file read: he is asked all the same.
  for (const [why, before] of [
    ["rejected", ({ tables }) => void Object.assign(tables.ats_candidates[0], { status: "rejected", status_changed_at: minutesAgo(0) })],
    ["a new question", ({ tables }) => void tables.ats_whatsapp_screening_questions.push(question("bike", 4))],
  ] as Array<[string, (standIn: StandIn) => void]>) {
    assert.deepEqual(said((await reads({ before, first: HER, page })).read), ["list"], why);
  }
  // She has the job since, and this is a paper for it.
  const hired = await reads({ before: ({ tables }) => void Object.assign(tables.ats_candidates[0], { status: "hired", status_changed_at: minutesAgo(1) }), first: HER, page });
  assert.deepEqual([said(hired.read), hired.standIn.tables[SESSIONS].length], [[], 1]);

  // Sent inside the hour and delivered after it. The webhook went by when it was sent, and so does this.
  const late = await reads({ arrived: 0, first: HER, page, payload: { sentAt: minutesAgo(3) }, session: answered(62, { completed_at: minutesAgo(62) }) });
  assert.deepEqual(said(late.read), ["list"]);
  // The last answer landed while the file was being queued.
  const together = await reads({ arrived: 5.03, first: HER, page });
  assert.deepEqual(said(together.read), ["list"]);

  const withHr = await reads({ before: hrIsWriting, first: HER, page });
  assert.deepEqual([said(withHr.read), withHr.standIn.tables[SESSIONS].length], [[], 1]);
}

/** Meta gives no number for them, so their conversation is kept on their user id, and no safe link reaches it. */
async function aUsernameSendersAnswers(): Promise<void> {
  const { payload } = USERNAME;
  const unlinked = { applied_at: null, applied_candidate_id: null, wa_id: USER_ID };

  const during = await reads({ arrived: 8, first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], payload, session: { ...unlinked, cv_wamid: "wamid.second" } });
  assert.deepEqual(answersOf(during.second), HER_ANSWERS, "finished before their CV was read: the answers reach their record");
  assert.deepEqual(during.second?.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" });

  // Their first file was a photo, and their CV came while they were answering: it is the only one they sent.
  const photo = await reads({ arrived: 8, first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], payload, session: { ...unlinked, cv_wamid: "wamid.photo" } });
  assert.deepEqual(answersOf(photo.second), HER_ANSWERS);

  const after = await reads({ first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], payload: { ...payload, contactName: "Sara A." }, session: unlinked });
  assert.deepEqual(answersOf(after.second), HER_ANSWERS);
  assert.equal(row(after.standIn).applied_candidate_id, after.second?.id, "and the conversation is hers from now on");

  const friend = await reads({ first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...USERNAME });
  assert.deepEqual(said(friend.read), ["list"]);
  assert.equal(friend.standIn.tables[SESSIONS][1].wa_id, USER_ID);
}

function tellsOnePersonsCvs(): void {
  type Page = Record<string, string> | null;
  const read = (page: Page) => page && { fields: printed(page) };
  const inCommon: Array<Record<string, string>> = [{ phone: "01000000001" }, { email: "family@example.test" }, {}];
  const him = { email: "karim@example.test", fullName: "Karim Fathy Nabil", phone: "01222222222" };
  for (const [expected, left, right, why] of [
    [true, HER, { fullName: "Sara Mahmoud" }, "the shorter name is inside the longer one, and nothing speaks against it"],
    [true, HER, { fullName: "سارة عادل محمود" }, "in Arabic and in English"],
    [true, HER, { fullName: "Sara Mahmoud", phone: "+20 100 000 0001" }, "her own number, and no word of her name another"],
    [false, HER, { fullName: "Sara Refaat", phone: "+20 100 000 0001" }, "the family's number, and another Sara"],
    [false, HER, { email: HER.email }, "no name to read: an agency prints its own email on every CV it sends"],
    [false, HER, { email: HER.email, fullName: "Sara Refaat" }, "and two of them can be called Sara"],
    [false, HER, { email: HER.email, fullName: "Karim Adel Mahmoud" }, "her email on her brother's CV"],
    [true, HER, { email: "SARA@example.test", fullName: "Sara Mahmoud", phone: "01222222222" }, "her own email, in capitals"],
    [false, HER, { phone: "01000000001" }, "no name to read: a family's number is not a name"],
    [true, HER, { fullName: "Sara Adel", phone: "01000000001 / 01555555555" }, "two numbers run together"],
    [true, HER, { ...HER, email: "sara.2026@example.test", phone: "01222222222" }, "three words of a name, a new number and a new email"],
    [true, HER, { email: HER.email, fullName: "Sara Mahmoud", phone: "01222222222" }, "a new number, the same email"],
    [false, HER, him, "another name, another number"],
    [false, HER, { fullName: "Karim Adel Mahmoud", phone: "01222222222" }, "her brother"],
    [false, HER, { fullName: "Karim Adel Mahmoud", phone: "01000000001" }, "her brother, with the family's number on his CV"],
    [false, { email: "a@example.test", fullName: "Ahmed Mohamed", phone: "01000000001" }, { email: "b@example.test", fullName: "Ahmed Mohamed Ali", phone: "01222222222" }, "two of the many called Ahmed Mohamed"],
    [false, { fullName: "Samer Adel Mahmoud", phone: "01000000001" }, { fullName: "Sameer Adel Mahmoud", phone: "01222222222" }, "two brothers a letter apart"],
    ...[
      ["Samer", "Sameer"], ["Amer", "Ameer"], ["Salem", "Saleem"], ["سامر", "Sameer"], ["عامر", "Ameer"], ["عمار", "Omar"], ["عامر", "Amr"],
      ["سامر", "Samar"], ["سمر", "Samer"], ["ساهر", "Sahar"], ["سحر", "Saher"], ["سامح", "Samah"], ["صالح", "Salah"], ["كارم", "Karem"], ["راشد", "Rashid"], ["رفعت", "Raafat"], ["Menna", "Mena"],
      ["Osama", "أسماء"], ["Eman", "أيمن"], ["Mona", "منة"], ["كارم", "Kareem"], ["كامل", "Kamal"], ["Alaa", "علا"], ["نصر", "Nasser"], ["Sayed", "سعيد"], ["سالمة", "Salma"],
      ["أكرم", "Ekram"], ["محسن", "Mahasen"], ["أنس", "Ines"], ["حسن", "Hassaan"], ["Amal", "Amaal"], ["Hamad", "Hammad"], ["Ismat", "Esmat"], ["يسرى", "يسري"], ["يسرى", "Yousry"], ["بشرى", "بشري"],
      ["Nour", "Nour El Din"], ["نور", "Nour El-Deen"], ["Alaa", "علاء الدين"], ["Abdel Rahman", "Abdel Rahim"], ["M.", "K."], ["M.", "M."], ["ك.", "م."], ["نبراس", "Nebras"],
      ["A'laa", "علاء"], ["Said", "سعيد"], ["Ekram", "إكرام"], ["Malak", "ملك"], ["Hassan", "حسن"], ["Hana", "هنا"], ["Hala", "هالة"], ["Amal", "أمل"], ["Sahar", "سحر"], ["حسنى", "حسني"],
      ["Dr. M.", "Dr. K."], ["د. م.", "د. س."], ["د. م.", ""], ["Eng. Dr. S.", ""], ["Dr. M.", ""], ["CV of M.", ""], ["Mrs. M.", ""], ["د. يسرى", "يسري"], ["دكتورة يسرى", "يسري"], ["ص/ يسرى", "Yousry"], ["يُسرى", "يسري"], ["يسـرى", "يسري"], ["د. بشرى", "بشري"],
      ["د. Sameer", "Samer"], ["د/ Kareem", "Karem"], ["م. Saleem", "Salem"], ["د. Hanaa", "Hana"], ["Sameer سمير", "Samer سامر"], ["Mrs. M.", "Mrs. S."], ["Madam M.", "Madam S."], ["Cap. Sameer", "Cap. Samer"],
      ["Pharm.D M.", "Pharm.D S."], ["Ph.D. M.", ""],
    ].flatMap(([one, another]) =>
      inCommon.map((shared) => [
        false, { ...shared, fullName: `${one} Adel Mahmoud` }, { ...shared, fullName: `${another} Adel Mahmoud` }, `${one} and ${another}, with ${Object.keys(shared)[0] ?? "nothing"} in common`,
      ] as [boolean, Page, Page, string]),
    ),
    ...[["Omar", "عمر"], ["Amr", "عمرو"], ["Kareem", "Karim"], ["Samir", "سمير"], ["Amer", "عامر"], ["إيمان", "Iman"], ["منى", "Mona"], ["Saeed", "سعيد"], ["Hassan", "Hasan"], ["Seif", "سيف"], ["سمر", "Samar"], ["عمرو", "Amrou"], ["مريم", "Mariam"], ["آية", "Aya"], ["Alaa Eldin", "علاء الدين"], ["Kamal Eldin", "كمال الدين"], ["Alaa Eldin", "Alaaeldin"], ["Nour El Din", "نور الدين"], ["Nour El-Deen", "Noureddin"], ["Abd El Rahman", "عبد الرحمن"], ["Abdel Rahman", "Abdulrahman"], ["Menna Allah", "منة الله"], ["El Sayed", "سيد"],
      ["Akram", "أكرم"], ["Enas", "إيناس"], ["Yousry", "يسري"], ["Nebras", "Nebras"], ["م. سارة", "Sara"], ["D/ Sara", "سارة"], ["د. سارة", "Dr. Sara"], ["ص/ مُحمـد", "Mohamed"], ["Yousra", "يسرا"],
      ["د. Hanaa", "Hanaa"], ["د. Doaa", "دعاء"], ["Sameer سمير", "Sameer"], ["Pharm.D Sara", "Sara"], ["Pharm D Sara", "سارة"], ["Ph.D. Sara", "Ph.D. Sara"], ["M.Sc. Sara", "Sara"]].map(
      ([one, another]) => [true, { fullName: `${one} Adel Mahmoud` }, { fullName: `${another} Adel Mahmoud` }, `${one} is ${another}`] as [boolean, Page, Page, string],
    ),
    ...[["Mohamed Ali Hassan", "Mohammed Aly Hassan"], ["Ahmed Mostafa Kamel", "Ahmed Moustafa Kamil"], ["Youssef Gamal Tarek", "Yousef Jamal Tareq"]].flatMap(([one, another]) => [
      [true, { fullName: one, phone: "01000000001" }, { fullName: another, phone: "01000000001" }, `${one}, spelled another way, with the same number`],
      [false, { fullName: one }, { fullName: another }, "and with nothing to go by"],
    ] as Array<[boolean, Page, Page, string]>),
    [false, { fullName: "Hany Adel Mahmoud", phone: "01000000001" }, { fullName: "Hana Adel Mahmoud", phone: "01000000001" }, "a given name is never judged by its consonants"],
    [false, HER, { fullName: "Karim Fathy Nabil" }, "no number and no email to go by"],
    [false, HER, { fullName: "Sara Refaat", phone: "01222222222" }, "two people called Sara, or one who changed her number"],
    [false, { email: "a@example.test", fullName: "Ahmed Mohamed" }, { email: "b@example.test", fullName: "Ahmed Mohamed Ali" }, "two of them again, by their emails"],
    [true, { fullName: "Mohamed Samir Fathy" }, { fullName: "Mohammed Samir Fathy" }, "one name spelled two ways"],
    [false, { fullName: "Mohamed Samir Fathy", phone: "01000000001" }, { fullName: "Mohammed Samir Fathy", phone: "01222222222" }, "and with two numbers, a doubt"],
    [false, { fullName: "Ahmed Mohamed", phone: "01000000001" }, { fullName: "Ahmed Mohamed Ali", phone: "01000000" }, "a piece of a number is nobody's"],
    [false, { fullName: "Ph. Sara Adel", phone: "01000000001" }, { fullName: "Ph. Karim Adel", phone: "01000000001" }, "two pharmacists in one house: a title is nobody's name"],
    [false, { fullName: "ص/ سارة عادل", phone: "01000000001" }, { fullName: "ص/ كريم عادل", phone: "01000000001" }, "in Arabic too"],
    [false, { fullName: "Lifeguard Sara Adel", phone: "01000000001" }, { fullName: "Lifeguard Karim Adel", phone: "01000000001" }, "nor one nobody thought of"],
    [false, { fullName: "أَحمد عادل محمود" }, { fullName: "مُحمد عادل محمود" }, "a letter with a vowel mark is the name, not a title"],
    [true, { fullName: "مُحمد عادل محمود" }, { fullName: "محمد عادل" }, "with the vowel marks and without"],
    [true, { fullName: "أحمد عادل".normalize("NFD") }, { fullName: "أحمد عادل محمود" }, "a hamza kept on its own"],
    [true, { fullName: "A'laa Hassan" }, { fullName: "Alaa Hassan Aly" }, "an apostrophe is part of the name"],
    [true, { fullName: "الصيدلي/ كريم عادل" }, { fullName: "كريم عادل محمود" }, "a title with its article"],
    [true, { fullName: "CV of Karim Adel" }, { fullName: "Karim Adel Mahmoud" }, "or the word on top of the page"],
    [false, { fullName: "السيد عادل محمود", phone: "01000000001" }, { fullName: "عادل محمود", phone: "01000000001" }, "El-Sayed is a name, and this is his father"],
    [true, HER, { fullName: "Name: Eng. Sara Adel" }, "with a title on one of them"],
    [true, HER, { fullName: "Ph. Sara Adel Mahmoud", phone: "01222222222" }, "and a new number"],
    [false, HER, null, "never read"],
    [false, null, null, "neither read"],
  ] as Array<[boolean, Page, Page, string]>) {
    assert.equal(clearlyOnePersonsCvs(read(left), read(right), null), expected, why);
    assert.equal(clearlyOnePersonsCvs(read(right), read(left), null), expected, `${why}, the other way round`);
  }
  // No spelling may stand for two names: a brother's CV would take his sister's answers.
  const spellings = GIVEN_NAME_LINES.flat();
  assert.deepEqual(spellings.filter((spelling, at) => spellings.indexOf(spelling) !== at), []);
  assert.deepEqual(GIVEN_NAME_LINES.filter((line) => line.length < 2), [], "a name alone on its line says nothing");
  assert.equal(clearlyOneGivenName("", ""), false, "no name is nobody's");
  const unsure = (fullName: string) => ({ fields: { fullName: { confidence: "low" as const, value: fullName } } });
  assert.equal(clearlyOnePersonsCvs(read(HER), unsure("Sara Adel"), "Sara Adel"), false, "the chat's name is not on the page");

  for (const [expected, page, chatName, phone, why] of [
    [true, HER, "🌸", "+201000000001", "the number she writes from, and no name to speak against it"],
    [true, HER, "Sara Refaat", "+201000000001", "her number, her family name written another way"],
    ...["S", "Dr. S", "د. س", "K."].map((chatName) => [false, HER, chatName, "+201000000001", `her number, and "${chatName}" may be her brother`] as [boolean, Page, string, string, string]),
    [false, { fullName: "Samer Adel Mahmoud" }, "د. Sameer", null, "his brother's CV, a title in front of his own name"],
    [false, { phone: "01000000001" }, "Sara Adel", "+201000000001", "her number, and no name to read"],
    [false, { phone: "01000000001" }, "🌸", "+201000000001", "nor one on WhatsApp"],
    [false, { ...him, phone: "01000000001" }, "Sara Karim", "+201000000001", "his CV and her number: Karim is her father's name"],
    [false, HER, "𝓚𝓪𝓻𝓲𝓶", "+201000000001", "her CV, from his phone, his name in a fancy font"],
    [true, HER, "𝓢𝓪𝓻𝓪", null, "and hers"],
    [false, him, "Mrs. Karim", null, "his wife"],
    [false, { ...him, phone: "01000000001" }, "Sara", "+201000000001", "her brother, with her number on his CV"],
    [false, HER, "Ph. Karim", "+201000000001", "her CV, from his phone, with his number on it"],
    [true, HER, "Sara Adel", "+201555555555", "her whole name on WhatsApp"],
    [false, { fullName: "Mohamed Samir Fathy" }, "Mohamed Adel", null, "another Mohamed"],
    [false, { fullName: "Mohamed Samir Fathy" }, "Ph. Karim", null, "nor is a title his name"],
    [true, HER, "Dr. Sara", "+201555555555", "her name on WhatsApp, and her other number"],
    [true, { fullName: "سارة عادل محمود" }, "Sara 🌸", null, "in the other script, from a username"],
    [false, him, "Sara Adel", "+201000000001", "his CV, from her phone"],
    [false, { fullName: "Sameer Adel Mahmoud", phone: "01000000001" }, "Samer", "+201000000001", "his brother's CV, with the family's number"],
    [false, { fullName: "Sameer Adel Mahmoud" }, "Samer Adel", null, "and with his father's name too"],
    [false, { fullName: "أكرم عادل محمود", phone: "01000000001" }, "Ekram", "+201000000001", "his sister's phone: her name is his but for a vowel"],
    [false, { fullName: "Adel Mahmoud Hassan" }, "Dr. S. Adel", null, "her father's CV: her own name is only a letter"],
    [true, { fullName: "Kareem Adel Mahmoud" }, "كريم", null, "one name, in either script"],
    [false, HER, "🌸", "+201555555555", "nothing to go by"],
    [false, HER, null, null, "nor here"],
    [false, null, "Sara", "+201000000001", "never read"],
  ] as Array<[boolean, Page, string | null, string | null, string]>) {
    assert.equal(clearlyTheSendersCv(read(page), { chatName, phone }), expected, why);
  }
  assert.equal(clearlyTheSendersCv(unsure("Sara Adel"), { chatName: "Sara Adel", phone: null }), false, "the chat's name is not on the page");
}

export async function runWhatsAppAnsweredChatTests(): Promise<void> {
  await asksNothingAgain();
  await asksWhoeverHasNotAnswered();
  await throughTheWebhook();
  tellsOnePersonsCvs();
  await theAnswersFollowTheFile();
  await theFirstFileWasNeverACv();
  await theFirstFileIsReadFirst();
  await aFacebookApplicant();
  await aFileWhileQuestionOneWaits();
  await theRecordItWentTo();
  await somebodyElseWasAskedSince();
  await aFailureIsTriedAgain();
  await onlyWhatTheHourIsFor();
  await aUsernameSendersAnswers();
}
