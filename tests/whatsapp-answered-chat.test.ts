import assert from "node:assert/strict";

import { onePersonsCvs } from "../src/lib/recruitment/inbound/facebook-cv-join.ts";
import { drainInboundIntake } from "../src/lib/recruitment/inbound/intake-worker.ts";
import { chatJustAnswered } from "../src/lib/recruitment/inbound/whatsapp-answered-chat.ts";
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
// with the closing line, and once it is read the answers follow it, or its own person is asked.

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

/**
 * The file, read by the real worker: queued, claimed, downloaded, opened and filed. `first` is what the CV
 * already on file prints, and `page` what this one does.
 */
async function reads(input: {
  arrived?: number;
  before?: (standIn: StandIn) => void;
  first?: Record<string, string> | null;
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
  const waiting = [
    {
      attempts: 1, channel: "whatsapp", created_at: minutesAgo(input.arrived ?? 1), id: "queue-1", max_attempts: 5, provider_message_id: "wamid.second",
      payload: {
        caption: null, contactName: "Somebody's handset", deliveredToDisplayNumber: null, deliveredToPhoneNumberId: LINE, filename: "scan0001.docx",
        forwarded: false, from: WA_ID, historical: false, kind: "whatsapp", mediaId: "media-1", messageType: "document", mimeType: DOCX,
        sourceContext: null, userId: null, username: null, wamid: "wamid.second", ...input.payload,
      },
    },
  ];
  standIn.rpc = {
    ats_merge_screening_answer: ({ p_candidate_id, p_key, p_value }, { tables }) => {
      const person = tables.ats_candidates.find((candidate) => candidate.id === p_candidate_id)!;
      person.screening_extra_answers = { ...(person.screening_extra_answers as Row), [String(p_key)]: p_value };
      return null;
    },
    claim_next_inbound_intake: () => waiting.splice(0, 1),
  };
  standIn.storage = () => ({ body: { Id: "stand-in", Key: "stand-in" }, status: 200 });
  Object.assign(standIn.tables, { ats_candidate_cv_extractions: [], ats_files: [], ats_inbound_intake_queue: [...waiting] });
  if (input.first) standIn.tables.ats_candidate_cv_extractions.push({ candidate_id: CANDIDATE_ID, created_at: minutesAgo(6), extracted_fields: printed(input.first), id: "first-read" });
  if (input.first === null) standIn.tables.ats_candidates = [];
  input.before?.(standIn);
  const had = new Set(standIn.tables.ats_candidates.map((candidate) => candidate.id));

  const read = await run(standIn, async () => {
    const { results } = await drainInboundIntake(1);
    assert.equal(results[0]?.status, "done", JSON.stringify(results));
  });
  return { read, second: standIn.tables.ats_candidates.find((candidate) => !had.has(candidate.id)), standIn };
}
const printed = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { confidence: "high" as const, value }]));

const HER = { email: "sara@example.test", fullName: "Sara Adel Mahmoud", phone: "01000000001" };
const HER_ANSWERS = { background: "Pharmacy", role: "medical_rep", salary: "15000" };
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

  // The first file was never a CV, so nobody was on the conversation: this is the person it was about.
  const firstCv = await reads({ first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], session: { applied_at: null, applied_candidate_id: null } });
  assert.deepEqual(answersOf(firstCv.second), HER_ANSWERS);
  assert.deepEqual(firstCv.second?.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" });
  assert.equal(row(firstCv.standIn).applied_candidate_id, firstCv.second?.id);
  assert.deepEqual(said(firstCv.read), []);
  assert.equal(row(firstCv.standIn).updated_at, firstCv.standIn.tables[SESSIONS][0].completed_at, "reading a CV is not the bot writing to them");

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

  // Not to be told: nobody is given her answers and nobody is asked.
  const unclear = await reads({ first: HER, page: ["Karim Fathy Nabil"] });
  assert.ok(unclear.second);
  assert.equal(unclear.second.declared_role_family ?? null, null);
  assert.deepEqual([said(unclear.read), unclear.standIn.tables[SESSIONS].length], [[], 1]);
}

async function onlyWhatTheHourIsFor(): Promise<void> {
  const page = ["Karim Fathy Nabil", "Mobile: 01222222222", "karim@example.test"];

  // Already on file with a role of his own: he was asked before.
  const known = { archived_at: null, answer_marks: {}, declared_role_family: "personnel", email: "karim@example.test", email_norm: "karim@example.test", full_name: "Karim Fathy Nabil", id: OTHER_ID, screening_extra_answers: {}, status: "new" };
  const again = await reads({ before: ({ tables }) => void tables.ats_candidates.push({ ...known }), first: HER, page, ...USERNAME });
  assert.equal(again.second, undefined, "matched, not made again");
  assert.deepEqual(said(again.read), [], "somebody whose role we have is not asked it");
  assert.equal(again.standIn.tables.ats_candidates.find((candidate) => candidate.id === OTHER_ID)?.declared_role_family, "personnel");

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

  // One read that fails costs the CV nothing.
  const down = await reads({
    before: (standIn) => void (standIn.failReads = { ats_candidate_cv_extractions: (seen) => (seen.params.get("select") === "extracted_fields" ? { body: { message: "down" }, status: 500 } : null) }),
    first: HER,
    page,
  });
  assert.ok(down.second);
  assert.deepEqual(said(down.read), []);
}

/** Meta gives no number for them, so their conversation is kept on their user id, and no safe link reaches it. */
async function aUsernameSendersAnswers(): Promise<void> {
  const { payload } = USERNAME;
  const unlinked = { applied_at: null, applied_candidate_id: null, wa_id: USER_ID };

  const during = await reads({ arrived: 8, first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], payload, session: { ...unlinked, cv_wamid: "wamid.second" } });
  assert.deepEqual(answersOf(during.second), HER_ANSWERS, "finished before their CV was read: the answers reach their record");
  assert.deepEqual(during.second?.screening_extra_answers, { cairo: "Yes", car: "Yes", notice: "Two weeks" });

  const after = await reads({ first: null, page: ["Sara Adel Mahmoud", "Mobile: 01000000001"], payload, session: unlinked });
  assert.deepEqual(answersOf(after.second), HER_ANSWERS);
  assert.equal(row(after.standIn).applied_candidate_id, after.second?.id, "and the conversation is hers from now on");

  const friend = await reads({ first: HER, page: ["Karim Fathy Nabil", "Mobile: 01222222222"], ...USERNAME });
  assert.deepEqual(said(friend.read), ["list"]);
  assert.equal(friend.standIn.tables[SESSIONS][1].wa_id, USER_ID);
}

function tellsOnePersonsCvs(): void {
  type Page = Record<string, string> | null;
  const whose = (left: Page, right: Page, chatName: string | null = null) =>
    onePersonsCvs(left && { fields: printed(left) }, right && { fields: printed(right) }, chatName);
  const him = { email: "karim@example.test", fullName: "Karim Fathy Nabil", phone: "01222222222" };
  for (const [expected, left, right, why] of [
    ["same", HER, { fullName: "Sara Mahmoud" }, "the shorter name is inside the longer one"],
    ["same", HER, { fullName: "سارة عادل محمود" }, "in Arabic and in English"],
    ["same", HER, { fullName: "Sara Refaat", phone: "+20 100 000 0001" }, "her own number, her family name written another way"],
    ["same", HER, { email: "SARA@example.test" }, "no name to read, her own email"],
    ["same", HER, { phone: "01000000001 / 01555555555" }, "two numbers run together"],
    ["other", HER, him, "another name, another number"],
    ["other", HER, { fullName: "Karim Adel Mahmoud", phone: "01222222222" }, "her brother"],
    ["unsure", HER, { fullName: "Karim Adel Mahmoud", phone: "01000000001" }, "her brother, with her number on his CV"],
    ["unsure", HER, { fullName: "Karim Fathy Nabil" }, "no number and no email to go by"],
    ["unsure", HER, { fullName: "Karim", phone: "01222222222" }, "one word is not a name"],
    ["unsure", HER, { fullName: "Sara Refaat", phone: "01222222222" }, "two people called Sara, or one who changed her number"],
    ["unsure", HER, null, "never read"],
    ["unsure", null, null, "neither read"],
  ] as Array<["same" | "other" | "unsure", Page, Page, string]>) {
    assert.equal(whose(left, right), expected, why);
    assert.equal(whose(right, left), expected, `${why}, the other way round`);
  }
  const guessed = { fields: { fullName: { confidence: "low" as const, value: "Sara Adel" }, phone: { confidence: "high" as const, value: "01222222222" } } };
  assert.equal(onePersonsCvs({ fields: printed(HER) }, guessed, "Sara Adel"), "unsure", "the chat's name is not on the page");
}

export async function runWhatsAppAnsweredChatTests(): Promise<void> {
  await asksNothingAgain();
  await asksWhoeverHasNotAnswered();
  await throughTheWebhook();
  tellsOnePersonsCvs();
  await theAnswersFollowTheFile();
  await onlyWhatTheHourIsFor();
  await aUsernameSendersAnswers();
}
