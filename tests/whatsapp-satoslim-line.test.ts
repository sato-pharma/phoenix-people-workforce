import assert from "node:assert/strict";

import { startClassification, handleClassifyReply } from "../src/lib/recruitment/inbound/whatsapp-classify-session.ts";
import { askForWorkingEmail } from "../src/lib/recruitment/inbound/whatsapp-email-check.ts";
import { handleUnreadableWhatsAppCv } from "../src/lib/recruitment/inbound/whatsapp-unreadable-cv.ts";
import { startsJobChats } from "../src/lib/whatsapp-inbox/lines.ts";
import type { Row, StandIn } from "./support/postgrest-stand-in.ts";
import { CANDIDATE_ID, deliver, kinds, LINE, row, run, SATOSLIM_LINE, scene, SESSIONS, WA_ID } from "./support/whatsapp-screening-form-scene.ts";

// +20 10 98500699 is Satoslim's number (owner, 2 Jan 2027: "THIS NUMBER I AM NOT USING IT FOR RECRUITMENT", then "وقّفه").
// A pharmacist who writes to it must never be asked for a CV. Every case runs on both lines: the HR handset still hires.

const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const now = () => String(Math.floor(Date.now() / 1000));

/** Nobody is in a conversation, unless `over` says so, and the Super Admin is there to be told. */
function chat(over: Record<string, Row[]> = {}, candidate?: Row): StandIn {
  const standIn = scene({ candidate, enabled: false });
  Object.assign(standIn.tables, {
    app_auth_users: [{ auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" }],
    ats_candidate_placements: [],
    ats_inbound_intake_queue: [],
    notification_deliveries: [],
    notification_events: [],
    whatsapp_inbox_conversations: [],
    whatsapp_inbox_messages: [],
    [SESSIONS]: [],
    ...over,
  });
  return standIn;
}

async function writes(standIn: StandIn, line: string, message: Row) {
  let outcomes: string[] = [];
  const seen = await run(standIn, async () => {
    const answer = await deliver({ messages: [{ from: WA_ID, id: "wamid.this", timestamp: now(), ...message }], metadata: { phone_number_id: line } });
    outcomes = answer.outcomes;
  });
  return { notices: standIn.tables.notification_events.length, outcomes, told: kinds(seen).length };
}

const hello: Row = { text: { body: "السلام عليكم، عايز أعرف التفاصيل" }, type: "text" };
const cv: Row = { document: { filename: "cv.pdf", id: "media-1", mime_type: "application/pdf" }, type: "document" };

async function aStranger(): Promise<void> {
  const silent = chat();
  assert.deepEqual(await writes(silent, SATOSLIM_LINE, hello), { notices: 1, outcomes: ["text_only_reply_disabled"], told: 0 }, "nobody is asked for a CV, and a person still hears of them");
  assert.equal(silent.tables.ats_cv_intake_events.length, 1, "what they wrote is kept");
  assert.deepEqual(await writes(chat(), LINE, hello), { notices: 1, outcomes: ["text_only_new_contact"], told: 1 }, "the HR handset answers as before");
}

async function aCv(): Promise<void> {
  for (const [line, chats, told] of [[SATOSLIM_LINE, 0, 0], [LINE, 1, 1]] as const) {
    const standIn = chat();
    const result = await writes(standIn, line, cv);
    assert.deepEqual([result.outcomes, result.told], [["enqueued"], told], line);
    assert.equal(standIn.tables.ats_inbound_intake_queue.length, 1, `${line}: the CV is filed either way`);
    assert.equal(standIn.tables[SESSIONS].length, chats, `${line}: conversations opened`);
  }

  const start = (phoneNumberId: string | null, waId = WA_ID) => startClassification({ cvWamid: "wamid.cv", historical: false, isImportSender: false, phoneNumberId, sentAt: ago(0), waId });
  await run(chat(), async () => {
    assert.equal(await start(SATOSLIM_LINE), "skipped_line");
    assert.equal(await start(SATOSLIM_LINE, "EG.55001000000001"), "skipped_line", "somebody with a WhatsApp username");
    assert.equal(await start(null), "skipped_line", "no line on the message: it would be answered from the default number, which is this one");
  });
}

async function aPhotoAndABrokenAddress(): Promise<void> {
  for (const [line, asked] of [[SATOSLIM_LINE, false], [LINE, true]] as const) {
    const standIn = chat();
    const seen = await run(standIn, async () => {
      const result = await handleUnreadableWhatsAppCv({
        cause: "not_recognised", contactName: "Test", deliveredToPhoneNumberId: line, filename: null, historical: false, importSenders: [], waId: WA_ID, wamid: "wamid.photo",
      });
      assert.equal(result.asked, asked, line);
    });
    assert.equal(kinds(seen).length, asked ? 1 : 0, line);
    assert.equal(standIn.tables.notification_events.length, 1, `${line}: a person hears about the photo`);
  }

  const broken = chat({}, { email: "sara@gmial.com" });
  const seen = await run(broken, async () => {
    assert.equal(await askForWorkingEmail({ candidateId: CANDIDATE_ID, phoneNumberId: SATOSLIM_LINE, waId: WA_ID }), "off");
  });
  assert.equal(seen.length, 0, "not even looked up");
}

/** Somebody already answering the questions there is not left in the middle of them. */
async function aChatAlreadyOpen(): Promise<void> {
  const standIn = scene({ enabled: false, session: { phone_number_id: SATOSLIM_LINE } });
  const seen = await run(standIn, async () => {
    assert.equal(await handleClassifyReply({ phoneNumberId: SATOSLIM_LINE, rowId: "phx:job_title:medical_rep", waId: WA_ID }), "advanced");
  });
  assert.equal(kinds(seen).length, 1, "the next question");
  assert.equal(row(standIn).job_title_family, "medical_rep");
}

/** "Ask again" goes out from this number when HR presses it, so its answer is picked up. Anything else they write is not. */
async function anAnswerToAskAgain(): Promise<void> {
  const half = (followup_sent_at: string | null): Row => ({ followup_sent_at, missing_answer_keys: ["area"], phone: `+${WA_ID}`, status: "new" });
  const linked = { whatsapp_inbox_conversations: [{ candidate_id: CANDIDATE_ID, candidate_linked_by: "B-10", contact_key: WA_ID }] };
  for (const [why, line, askedAt, outcome, told] of [
    ["HR asked two days ago", SATOSLIM_LINE, ago(2 * DAY), "text_only_resume", 1],
    ["HR never asked", SATOSLIM_LINE, null, "text_only_already_applied", 0],
    ["HR asked six weeks ago", SATOSLIM_LINE, ago(42 * DAY), "text_only_already_applied", 0],
    ["the HR handset, and HR never asked", LINE, null, "text_only_resume", 1],
  ] as const) {
    const standIn = chat(structuredClone(linked), half(askedAt));
    standIn.tables.ats_cv_intake_events = [
      { candidate_id: CANDIDATE_ID, channel: "whatsapp", created_at: ago(20 * DAY), id: "e-1", outcome: "candidate_created", provider_message_id: "wamid.cv", sender_identifier: `+${WA_ID}` },
    ];
    const result = await writes(standIn, line, hello);
    assert.deepEqual([result.outcomes, result.told], [[outcome], told], why);
  }
}

export async function runWhatsAppSatoslimLineTests(): Promise<void> {
  assert.equal(startsJobChats(SATOSLIM_LINE), false);
  assert.equal(startsJobChats(LINE), true);
  await aStranger();
  await aCv();
  await aPhotoAndABrokenAddress();
  await aChatAlreadyOpen();
  await anAnswerToAskAgain();
}
