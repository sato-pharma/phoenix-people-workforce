// The Satoslim pharmacists' campaign (owner, 1 Jan 2027: the same number that confirms the orders). Whose message it is, what
// is answered, the real webhook path on the in-memory database, and the paid message with every door injected. No network, no
// send; every name and number is made up.

import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

import { handleSatoslimInbound, takeSatoslimMessages } from "../src/lib/satoslim-orders/whatsapp/inbound.ts";
import { writeToPharmacists, type PharmacistsSendDeps } from "../src/lib/satoslim-orders/whatsapp/pharmacists-send.ts";
import {
  decidePharmacistStep,
  PHARMACIST_ALERTED,
  pharmacistAlertDue,
  pharmacistComesFirst,
  pharmacistOpens,
  NO_PHARMACISTS_PRIVATE,
  pharmacistsGroupLink,
  pharmacistsRoom,
  pharmacistsTemplateMessage,
  pharmacistTakes,
  SATOSLIM_PHARMACISTS_PAYLOADS as PRESS,
  SATOSLIM_PHARMACISTS_PICTURES,
  SATOSLIM_PHARMACISTS_TEMPLATE,
  SATOSLIM_PHARMACISTS_WORDS,
  type PharmacistRow,
} from "../src/lib/satoslim-orders/whatsapp/pharmacists-shape.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { defaultTelegramPolicyFor } from "../src/lib/notifications/telegram-governance.ts";
import { canDoSatoslimPharmacistWork, SATOSLIM_PHARMACIST_HR_IDS } from "../src/lib/satoslim-orders/access.ts";
import { handlePharmacist } from "../src/lib/satoslim-orders/whatsapp/pharmacists.ts";
import { markPharmacistDone, pharmacistsToWrite, readPharmacistsList } from "../src/lib/satoslim-orders/whatsapp/pharmacists-store.ts";
import type { SatoslimInbound } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

const LINE = "1319071451278873";
const ENV = { RECRUITMENT_WHATSAPP_PHONE_NUMBER_ID: LINE, WHATSAPP_ACCESS_TOKEN: "test-token" };
const DAY = 24 * 60 * 60 * 1000;
const WHO = "201000000001";
/** 14:00 in Cairo, inside January. */
const NOON = new Date("2027-01-05T12:00:00.000Z");
const ago = (ms: number, from = NOON) => new Date(from.getTime() - ms).toISOString();
const OPENING = "من صيدلية، وعايزين الحسبة والعرض";

const row = (over: Partial<PharmacistRow> = {}): PharmacistRow => ({ agreed_at: null, answers: {}, created_at: ago(DAY), invoices_checked_through: null, last_inbound_at: null, last_sent_at: ago(DAY), pharmacy: null, source: "written_to", team_answered_through: null, wa_id: WHO, ...over });
const inbound = (over: Partial<SatoslimInbound>): SatoslimInbound => ({ messageType: "text", phoneNumberId: LINE, replyId: null, text: null, waId: WHO, wamid: "w", ...over });
const typed = (text: string) => inbound({ text });
const press = (replyId: string) => inbound({ messageType: "button", replyId, text: "زرار" });

function checkWhoseMessage() {
  for (const words of [OPENING, "Satoslim Pharmacy", "انا من صيدليه وعايز اعرف عن ساتو سليم", "صيدلية النور محتاجين ساتوسليم"]) assert.equal(pharmacistOpens(typed(words)), true, words);
  // This number is where people apply for a job: an applicant's degree, or a buyer's question, opens nothing.
  for (const words of ["صيدلية", "بكالوريوس صيدلة", "انا صيدلي وعايز اقدم على الوظيفة", "عايز ساتوسليم", "فيه في الصيدلية؟"]) assert.equal(pharmacistOpens(typed(words)), false, `🔴 ${words}`);

  assert.equal(pharmacistTakes(typed("السلام عليكم"), null, NOON), false, "🔴 a stranger goes on to recruitment as before");
  assert.equal(pharmacistTakes(typed(OPENING), null, NOON), true);
  assert.equal(pharmacistTakes(press(PRESS.profit), null, NOON), true);
  assert.equal(pharmacistTakes(press(SATOSLIM_PHARMACISTS_TEMPLATE.buttons.stop), null, NOON), true, "a template sent with no payload hands back its label");
  assert.equal(pharmacistTakes(press("SATOSLIM_CONFIRM"), row(), NOON), false, "🔴 the press that confirms an order is the buyer's");
  assert.equal(pharmacistTakes(typed("السلام عليكم"), row(), NOON), true, "whoever we wrote to is never asked for a CV");
  assert.equal(pharmacistTakes(typed("السلام عليكم"), row({ created_at: ago(60 * DAY), last_sent_at: ago(46 * DAY) }), NOON), false, "45 days");
  assert.equal(pharmacistTakes(typed("ساتوسليم"), row({ created_at: ago(90 * DAY), last_sent_at: ago(90 * DAY) }), NOON), true, "the name opens the chat again, as the stop message says");
  const file = inbound({ messageType: "document" });
  assert.equal(pharmacistTakes(file, row(), NOON), false, "🔴 a CV from a pharmacist who never answered here reaches recruitment");
  assert.equal(pharmacistTakes(file, row({ last_inbound_at: ago(DAY) }), NOON), true);

  assert.equal(pharmacistComesFirst(typed("تمام"), row(), ago(1000)), false, "🔴 a newer order confirmation is what the buyer answers");
  assert.equal(pharmacistComesFirst(typed("تمام"), row(), ago(3 * DAY)), true);
  assert.equal(pharmacistComesFirst(press(PRESS.inside), row(), ago(1000)), true);
}

type Button = { interactive?: { body: { text: string }; header?: { image: { link: string } }; action: { buttons: Array<{ reply: { id: string; title: string } }> } }; text?: { body: string } };

function checkAnswers() {
  const closed = { body: "رسالة بالسعر", file: null, groupLink: null, profit: "سطر الصورة", profitPicture: "https://store.example/signed/profit" };
  const ctx = { baseUrl: "https://app.example/", closed, now: NOON };
  const step = (message: SatoslimInbound, held: PharmacistRow | null = row(), now = NOON) => decidePharmacistStep(held, message, { ...ctx, now });
  const only = (result: ReturnType<typeof step>) => (assert.equal(result.send.length, 1), result.send[0] as Button);

  const inside = only(step(press(PRESS.inside)));
  assert.equal(inside.interactive!.header!.image.link, `https://app.example${SATOSLIM_PHARMACISTS_PICTURES.inside}`, "🔴 a press is answered by his picture");
  const profit = only(step(press(PRESS.profit)));
  assert.deepEqual([profit.interactive!.header!.image.link, profit.interactive!.body.text], [closed.profitPicture, closed.profit]);
  assert.equal(decidePharmacistStep(row(), press(PRESS.profit), { ...ctx, closed: NO_PHARMACISTS_PRIVATE }).outcome, "handed_over", "🔴 no picture saved: a person answers, and no figure is guessed");
  // The group's link: under the offer only, and only WhatsApp's own invitation.
  const group = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv";
  assert.equal(pharmacistsGroupLink(` ${group} `), group);
  for (const wrong of [undefined, "", "chat.whatsapp.com/AbCdEfGhIjKl", "https://chat.whatsapp.com.evil.example/AbCdEfGhIjKl", "https://example.com/AbCdEfGhIjKl"]) assert.equal(pharmacistsGroupLink(wrong), null, `🔴 ${wrong}`);
  const words = (message: SatoslimInbound, groupLink: string | null) => (decidePharmacistStep(row(), message, { ...ctx, closed: { ...closed, groupLink } }).send[0] as Button).interactive!.body.text;
  assert.ok(words(press(PRESS.profit), group).endsWith(group));
  assert.equal(words(press(PRESS.profit), null), closed.profit, "no link yet: the reply as it was");
  for (const other of [press(PRESS.inside), press(PRESS.notNow)]) assert.ok(!words(other, group).includes(group));
  for (const words of ["بكام العلبة؟", "ايه العرض", "المكسب كام"]) assert.equal(step(typed(words)).outcome, "profit", words);
  for (const words of ["مكوناته ايه", "فيه كافيين؟"]) assert.equal(step(typed(words)).outcome, "inside", words);
  // Money, a delay, a health word, a long message: a person, never a picture.
  for (const words of ["الكاش باك موصلش", "العرض مش عند الموزع", "ينفع للحامل وبكام", "فيه كافيين؟ الزبون عنده الكبد", "جواه ايه وبكام وايه العرض وممكن نقعد مع حد من عندكم بكره الصبح"]) assert.equal(step(typed(words)).outcome, "handed_over", `🔴 ${words}`);

  const welcome = step(typed(OPENING), null);
  assert.equal(welcome.outcome, "welcomed");
  assert.deepEqual(only(welcome).interactive!.action.buttons.map((button) => button.reply.id), [PRESS.agree, PRESS.notNow], "🔴 the yes is asked for, not assumed");
  const welcomed = row({ answers: { welcomed: false }, last_inbound_at: ago(1000), source: "wrote_first" });
  assert.deepEqual([step(press(PRESS.agree), welcomed).agreed, step(press(PRESS.notNow), welcomed).agreed, step(typed("صيدلية النور، الجيزة"), welcomed).agreed], [true, undefined, undefined], "🔴 only the button is a yes");
  assert.equal(step(typed("صيدلية النور، الجيزة"), welcomed).pharmacy, "صيدلية النور، الجيزة");
  const message = only(step(press(PRESS.notNow), welcomed));
  assert.equal(message.interactive!.body.text, closed.body);
  const unsaved = decidePharmacistStep(welcomed, press(PRESS.notNow), { ...ctx, closed: NO_PHARMACISTS_PRIVATE }).send[0] as Button;
  assert.equal(unsaved.interactive!.body.text, SATOSLIM_PHARMACISTS_TEMPLATE.body);
  assert.equal(message.interactive!.action.buttons.length, 3);

  const first = step(typed("عايز اكلم حد"));
  assert.deepEqual([first.outcome, only(first).text!.body], ["handed_over", SATOSLIM_PHARMACISTS_WORDS.handoff]);
  const second = step(typed("الو"), row({ answers: first.answers }));
  assert.deepEqual([second.outcome, second.send.length, (second.answers.needs_human as string[]).length], ["kept", 0, 2], "told once; the words join the list");
  assert.equal(step(typed("الو"), row({ answers: first.answers, team_answered_through: NOON.toISOString() })).outcome, "handed_over", "after Answered, a new question is acknowledged again");

  const photo = step(inbound({ messageType: "image" }));
  assert.deepEqual([photo.outcome, only(photo).text!.body], ["file", SATOSLIM_PHARMACISTS_WORDS.file]);
  const more = step(inbound({ messageType: "image" }), row({ answers: photo.answers }));
  assert.deepEqual([more.send.length, (more.answers.files as string[]).length], [0, 2], "three photos at once are thanked once and all counted");
  assert.deepEqual([step(typed("شكرا")).send.length, step(inbound({ messageType: "reaction" })).send.length], [0, 0]);

  // Each list has its own six hours.
  const told = { [PHARMACIST_ALERTED.questions]: ago(60 * 60 * 1000) };
  assert.deepEqual([pharmacistAlertDue("questions", told, NOON), pharmacistAlertDue("invoices", told, NOON), pharmacistAlertDue("questions", { alerted_at: ago(7 * 60 * 60 * 1000) }, NOON)], [false, true, true]);

  // February: no message states January's offer.
  const february = new Date("2027-02-01T10:00:00.000Z");
  for (const late of [press(PRESS.profit), typed("بكام"), typed("ساتوسليم")]) {
    const result = step(late, row(), february);
    assert.deepEqual([result.outcome, only(result).text?.body], ["handed_over", SATOSLIM_PHARMACISTS_WORDS.offerOver], "🔴 an offer that ended is never promised");
  }
  assert.ok(!JSON.stringify(step(press(PRESS.inside), row(), february).send).includes(PRESS.profit));
  assert.equal(step(inbound({ messageType: "image" }), row(), february).outcome, "file", "an invoice of January may still arrive");
}

function checkWordsAndPictures() {
  const { body, buttons, footer } = SATOSLIM_PHARMACISTS_TEMPLATE;
  const all = [body, footer, ...Object.values(buttons), ...Object.values(SATOSLIM_PHARMACISTS_WORDS)];
  assert.ok(body.length <= 1024 && footer.length <= 60);
  for (const title of [...Object.values(buttons), SATOSLIM_PHARMACISTS_WORDS.welcomeYes, SATOSLIM_PHARMACISTS_WORDS.welcomeNo]) assert.ok(title.length <= 20, `WhatsApp's button limit: ${title}`);
  for (const banned of ["آمن", "أمان", "كيلو", "حرق", "دهون", "شهية", "تخسيس", "مضمون", "كورس", "نص ساعة", "قبل الأكل", "6059"]) assert.ok(!all.some((words) => words.includes(banned)), `🔴 ${banned}`);
  // 🔴 The repository is public: no price, margin or offer, and no group link, in anything it holds.
  const here = ["pharmacists-shape.ts", "pharmacists-store.ts", "pharmacists.ts", "pharmacists-send.ts", "pharmacists-bell.ts"].map((file) => readFileSync(`src/lib/satoslim-orders/whatsapp/${file}`, "utf8"));
  here.push(readFileSync("supabase/migrations/20270101141500_satoslim_pharmacists.sql", "utf8"));
  for (const source of here) assert.doesNotMatch(source, /جنيه|كاش باك|\bEGP\b|\d \+ \d|chat\.whatsapp\.com\/[A-Za-z0-9]{10}/, "🔴 the trade price or the group's link is in the open code");
  assert.ok(body.includes("الكبد") && footer.includes("2025/12088"), "the warning and the current number");
  for (const path of Object.values(SATOSLIM_PHARMACISTS_PICTURES)) assert.ok(existsSync(`public${path}`) && statSync(`public${path}`).size < 1_000_000, path);
  const sent = JSON.stringify(pharmacistsTemplateMessage("https://app.example"));
  for (const id of [PRESS.inside, PRESS.profit, PRESS.stop]) assert.ok(sent.includes(id), "our own payloads behind the template's buttons");
}

const empty = (): Record<string, Row[]> => ({
  satoslim_online_orders: [],
  satoslim_pharmacist_sends: [],
  satoslim_pharmacists: [],
  satoslim_reorder_reminders: [],
  satoslim_whatsapp_auto_replies: [],
  satoslim_whatsapp_conversations: [],
  satoslim_whatsapp_opt_outs: [],
  satoslim_whatsapp_settings: [{ enabled: true, id: 1, smart_replies: false, team_alerts: false }],
  whatsapp_inbox_messages: [],
});

async function checkTheWebhook() {
  const now = new Date("2027-01-05T12:00:00.000Z");
  const sent: Button[] = [];
  const world = (rows: Row[] = []): StandIn => {
    sent.length = 0;
    return { outbound: (seen) => (sent.push(seen.body as Button), { body: { messages: [{ id: `out.${sent.length}` }] }, status: 200 }), tables: { ...empty(), satoslim_pharmacists: rows } };
  };
  const delivery = (message: Row, from = WHO) => ({ entry: [{ changes: [{ value: { messages: [{ from, ...message }], metadata: { phone_number_id: LINE } } }] }] });
  const say = async (message: Row) => (await handleSatoslimInbound((await takeSatoslimMessages(delivery(message), now)).taken, now)).map((entry) => entry.outcome);
  const text = (id: string, body: string) => ({ id, text: { body }, type: "text" });
  const tap = (id: string, title: string, replyId: string) => ({ id, interactive: { button_reply: { id: replyId, title }, type: "button_reply" }, type: "interactive" });

  // From the opening words to the invoice, the group's link under the offer.
  const whole = world();
  const group = "https://chat.whatsapp.com/AbCdEfGhIjKlMnOpQrStUv";
  whole.tables.satoslim_whatsapp_settings![0]!.pharmacists_private = { group_link: group, profit: "سطر", profit_picture: "satoslim-pharmacists/p.jpg" };
  whole.storage = (seen) => (/\/object\/sign\/whatsapp-inbox-media\/(?:satoslim-pharmacists\/p|in\/invoice)\.jpg/.test(seen.target) ? { body: { signedURL: "/object/sign/p?token=t" }, status: 200 } : null);
  await withPostgrestStandIn(whole, async () => {
    const held = () => whole.tables.satoslim_pharmacists![0]! as Row & { answers: Record<string, unknown> };
    assert.deepEqual(await say(text("w1", OPENING)), ["satoslim_pharmacist_welcomed"]);
    assert.deepEqual([held().wa_id, held().source, held().agreed_at ?? null], [WHO, "wrote_first", null]);
    assert.deepEqual(await say(tap("w2", "أيوه، ابعتوا", PRESS.agree)), ["satoslim_pharmacist_message"]);
    assert.ok(held().agreed_at && held().agreed_how === "button", "the yes is kept with its time");
    assert.deepEqual(await say(tap("w3", "هنكسب كام؟", PRESS.profit)), ["satoslim_pharmacist_profit"]);
    assert.ok(sent.at(-1)!.interactive!.body.text.endsWith(group));
    assert.match(sent.at(-1)!.interactive!.header!.image.link, /\/object\/sign\/p\?token=t$/, "the picture comes from the closed store, by a link that expires");
    assert.deepEqual(await say({ id: "w4", image: { id: "media-1", mime_type: "image/jpeg" }, type: "image" }), ["satoslim_pharmacist_file"]);
    assert.deepEqual(await say({ id: "w4", image: { id: "media-1", mime_type: "image/jpeg" }, type: "image" }), ["satoslim_duplicate"], "a delivery Meta sends twice is answered once");
    assert.equal(sent.length, 4);

    // Two people, two lists: the invoice is not a question, and one mark never clears the other's work.
    whole.tables.whatsapp_inbox_messages!.push({ contact_wa_id: WHO, direction: "inbound", media_storage_path: "in/invoice.jpg", message_type: "image", phone_number_id: LINE, sent_at: new Date(Date.now() + 60_000).toISOString() });
    assert.equal((await readPharmacistsList("questions"))!.waiting.length, 0);
    const invoices = (await readPharmacistsList("invoices"))!.waiting;
    assert.deepEqual([invoices.length, invoices[0]!.waId, invoices[0]!.pictures.length], [1, WHO, 1], "🔴 an invoice waits, with its picture");
    assert.match(String(invoices[0]!.pictures[0]!.url), /\/object\/sign\/p\?token=t$/, "the picture opens from the closed store");
    assert.deepEqual(await say(text("w4b", "الكاش باك هيوصل امتى؟")), ["satoslim_pharmacist_handed_over"]);
    assert.equal((await readPharmacistsList("questions"))!.waiting[0]!.words[0], "الكاش باك هيوصل امتى؟");
    assert.equal(await markPharmacistDone("invoices", WHO, { byHrId: "OF-0001", through: String(held().last_inbound_at) }), true);
    assert.deepEqual([(await readPharmacistsList("questions"))!.waiting.length, (await readPharmacistsList("invoices"))!.waiting.length], [1, 0], "🔴 a checked invoice leaves the question waiting");
    assert.deepEqual(await say({ id: "w4c", image: { id: "media-2", mime_type: "image/jpeg" }, type: "image" }), ["satoslim_pharmacist_file"]);
    assert.equal(await markPharmacistDone("questions", WHO, { byHrId: "A-9", through: "2030-01-01T00:00:00.000Z" }), true);
    assert.equal(held().team_answered_through, held().last_inbound_at, "🔒 never past the last message");
    assert.deepEqual([(await readPharmacistsList("questions"))!.waiting.length, (await readPharmacistsList("invoices"))!.waiting.length], [0, 1], "🔴 an answered question leaves the invoice waiting");
    assert.equal(await markPharmacistDone("invoices", WHO, { byHrId: "OF-0001", through: String(held().last_inbound_at) }), true);
    assert.deepEqual([(await readPharmacistsList("invoices"))!.waiting.length, held().invoices_checked_by_hr_id, held().team_answered_by_hr_id], [0, "OF-0001", "A-9"]);
    assert.equal(await markPharmacistDone("invoices", "201099999999", { byHrId: null, through: NOON.toISOString() }), false);

    assert.deepEqual(await pharmacistsToWrite("t"), [WHO]);
    assert.deepEqual(await say(tap("w5", "وقّفوا الرسايل", PRESS.stop)), ["satoslim_pharmacist_opted_out"]);
    assert.deepEqual(whole.tables.satoslim_whatsapp_opt_outs!.map((entry) => entry.wa_id), [WHO], "🔴 the stop is kept");
  }, { env: ENV });

  const unkept = world([{ ...row() }]);
  unkept.failWrites = { satoslim_whatsapp_opt_outs: { body: { message: "down" }, status: 500 } };
  await withPostgrestStandIn(unkept, async () => {
    assert.deepEqual(await say(text("w1", "وقفوا الرسايل")), ["satoslim_error"]);
    assert.equal(sent.length, 0, "🔴 never told it stopped when it could not be kept");
  }, { env: ENV });

  // Whose bell: a question rings one person, an invoice the other, each once in six hours.
  const ringing = world([{ ...row({ last_inbound_at: ago(DAY) }) }]);
  await withPostgrestStandIn(ringing, async () => {
    const rung: string[] = [];
    const turn = (over: Partial<SatoslimInbound>) => handlePharmacist(inbound(over), new Date(), async (work, wamid) => void rung.push(`${work}:${wamid}`));
    await turn({ text: "عندي سؤال", wamid: "r1" });
    await turn({ messageType: "image", wamid: "r2" });
    await turn({ text: "الو", wamid: "r3" });
    await turn({ messageType: "image", wamid: "r4" });
    await turn({ replyId: PRESS.profit, wamid: "r5" });
    assert.deepEqual(rung, ["questions:r1", "invoices:r2"], "🔴 each rings its own person, and never twice in a row");
  }, { env: ENV });

  // A stranger, and a database without the tables: the delivery goes on exactly as it came.
  const stranger = delivery(text("w1", "عايز اقدم على وظيفة"));
  await withPostgrestStandIn(world(), async () => assert.equal((await takeSatoslimMessages(stranger, now)).payload, stranger, "🔴 the same delivery, untouched"), { env: ENV });
  const without = world();
  without.failReads = { satoslim_pharmacists: { body: { code: "PGRST205", message: "no such table" }, status: 404 } };
  await withPostgrestStandIn(without, async () => {
    assert.equal((await takeSatoslimMessages(stranger, now)).payload, stranger);
    assert.equal(await readPharmacistsList("questions"), null);
  }, { env: ENV });
}

async function checkThePaidMessage() {
  let calls: string[] = [];
  const run = (deps: Partial<PharmacistsSendDeps> = {}, apply = true, most = 50) => {
    calls = [];
    return writeToPharmacists({
      apply,
      deps: {
        claim: async (waId) => (calls.push(`claim:${waId}`), true),
        line: () => ({ businessAccountId: "b", phoneNumberId: LINE }),
        now: () => NOON,
        optedOut: async () => new Set(["2"]),
        production: () => true,
        refused: async (waId) => void calls.push(`refused:${waId}`),
        send: async (waId) => (calls.push(`send:${waId}`), { ok: true, wamid: "w" }),
        startedChats: async () => 40,
        templateStatus: async () => "approved",
        toWrite: async () => ["1", "2", "3"],
        ...deps,
      },
      most,
    });
  };
  assert.deepEqual([(await run()).sent, calls], [2, ["claim:1", "send:1", "claim:3", "send:3"]], "🔴 claimed before the send, and never to one who asked us to stop");
  const locks: Array<[string, Partial<PharmacistsSendDeps>, boolean]> = [
    ["a dry run", {}, false],
    ["production only", { production: () => false }, true],
    ["21:00 in Cairo", { now: () => new Date("2027-01-05T19:00:00.000Z") }, true],
    ["February", { now: () => new Date("2027-02-01T10:00:00.000Z") }, true],
    ["Meta's review", { templateStatus: async () => "pending" }, true],
    ["the order confirmations' room", { startedChats: async () => 190 }, true],
    ["nobody agreed", { toWrite: async () => [] }, true],
  ];
  for (const [why, deps, apply] of locks) {
    const result = await run(deps, apply);
    assert.deepEqual([result.sent, calls], [0, []], `🔴 locked by ${why}`);
    assert.ok(result.because, why);
  }
  assert.deepEqual([pharmacistsRoom({ asked: 500, startedChats: 50 }), pharmacistsRoom({ asked: 10, startedChats: 50 }), pharmacistsRoom({ asked: 10, startedChats: 300 })], [140, 10, 0]);
  const refusing = await run({ optedOut: async () => new Set(), send: async () => ({ detail: "no", ok: false, reason: "failed" }), toWrite: async () => ["1", "2", "3", "4", "5"] });
  assert.deepEqual([refusing.failed, calls.filter((call) => call.startsWith("refused")).length], [3, 3], "🔴 three refusals in a row is the account: it stops");

  // Only a recorded yes is ever on the list.
  const tables = { ...empty(), satoslim_pharmacist_sends: [{ sent_at: ago(DAY), template: "t", wa_id: "201000000003" }], satoslim_pharmacists: [{ ...row() }, { ...row({ agreed_at: ago(DAY), wa_id: "201000000002" }) }, { ...row({ agreed_at: ago(DAY), wa_id: "201000000003" }) }] };
  await withPostgrestStandIn({ tables }, async () => assert.deepEqual(await pharmacistsToWrite("t"), ["201000000002"], "🔴 a number that never said yes is not written to, nor one that has had it"));
}

function checkTheDoors() {
  const fence = readFileSync("src/lib/recruitment/workspace/fence.ts", "utf8");
  assert.match(fence, /\.from\("satoslim_pharmacists"\)\.select\("wa_id"\)\.in\("wa_id", batch\)/, "🔴 trade prices and invoices are hidden from the Talent Acquisition seat");
  const route = readFileSync("app/api/admin/satoslim/chats/answered/route.ts", "utf8");
  assert.doesNotMatch(route, /harmacist/, "the buyers' button marks buyers only");
  const done = readFileSync("app/api/admin/satoslim/pharmacists/done/route.ts", "utf8");
  const gate = done.indexOf("!canDoSatoslimPharmacistWork(work, access.role, access.hrId)");
  assert.ok(gate > done.indexOf("assertSameOriginMutation(request)") && gate < done.indexOf("await markPharmacistDone("), "same origin, then the seat, then the mark");
  assert.ok(done.indexOf("await writeAuditLog(") > gate, "every press is audited");

  // One person for each list, by HR ID, and the Super Admin for both.
  const may = (role: Parameters<typeof canDoSatoslimPharmacistWork>[1], hrId: string) => (["questions", "invoices"] as const).map((work) => canDoSatoslimPharmacistWork(work, role, hrId));
  assert.deepEqual([may("Marketing Manager", "A-9"), may("Employee", "OF-0001"), may("Super Admin", "B-10")], [[true, false], [false, true], [true, true]], "🔒 each his own list");
  assert.deepEqual([may("Employee", "OF-0002"), may("Marketing Manager", "A-10"), may("CEO", "AA"), may("Talent Acquisition" as never, "B-1")], [[false, false], [false, false], [false, false], [false, false]], "🔒 never a role");
  assert.deepEqual(SATOSLIM_PHARMACIST_HR_IDS, { invoices: ["OF-0001"], questions: ["A-9"] });
  assert.match(readFileSync("app/employee-portals/satoslim/comments/page.tsx", "utf8"), /canDoSatoslimPharmacistWork\("questions", access\.role, access\.hrId\) \? <SatoslimPharmacistsPanel work="questions" \/>/);
  assert.match(readFileSync("src/components/admin/satoslim/satoslim-whatsapp-chats.tsx", "utf8"), /<SatoslimPharmacistsPanel work="invoices" \/>/);
  // Each bell opens the page its list stands on, and names nobody.
  const bell = readFileSync("src/lib/satoslim-orders/whatsapp/pharmacists-bell.ts", "utf8");
  assert.match(bell, /invoices: \{\s*actionUrl: "\/employee-portals\/satoslim\/chats"/);
  assert.match(bell, /questions: \{\s*actionUrl: "\/employee-portals\/satoslim\/comments"/);
  // Telegram and the bell, both (owner, 1 Jan 2027). Three places must agree, or the Telegram copy is dropped without a word.
  assert.match(bell, /channels: \["in_app", "telegram"\]/);
  for (const eventType of ["satoslim_pharmacist_question", "satoslim_pharmacist_invoice"]) {
    assert.deepEqual(resolveNotificationPolicy({ eventType, module: "satoslim" }).channels, ["in_app", "telegram"], eventType);
    assert.equal(operatorWatchBlocksTelegramFallback(eventType), true, `${eventType}: a failed Telegram never becomes an email`);
  }
  const allowed = defaultTelegramPolicyFor("satoslim");
  assert.deepEqual([allowed.enabled, allowed.genericOnly], [true, false], "🔒 Telegram is allowed for Satoslim, or the fail-safe drops it");
  assert.deepEqual(resolveNotificationPolicy({ eventType: "satoslim_comments_waiting", module: "satoslim" }).channels, ["in_app"], "the comments keep the bell alone");
}

export async function runSatoslimPharmacistsTests() {
  checkWhoseMessage();
  checkAnswers();
  checkWordsAndPictures();
  await checkTheWebhook();
  await checkThePaidMessage();
  checkTheDoors();
}
