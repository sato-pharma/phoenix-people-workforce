// The Satoslim message to earlier buyers (owner, 1 Jan 2027). The rules, the run with every door injected, then the real
// reads and the buyer's answer on the in-memory database. No network, no send; every name and number is made up.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  earlierFirst,
  earlierHealthStop,
  earlierMessage,
  earlierOffer,
  earlierOfferWords,
  earlierRefusal,
  earlierSubmissionRequest,
  SATOSLIM_EARLIER_EVENT,
  SATOSLIM_EARLIER_TEMPLATE,
  type EarlierFacts,
  type EarlierRefusal,
} from "../src/lib/satoslim-orders/whatsapp/earlier-shape.ts";
import { earlierCandidates, type EarlierCandidate } from "../src/lib/satoslim-orders/whatsapp/earlier-store.ts";
import { handleSatoslimInbound, takeSatoslimMessages } from "../src/lib/satoslim-orders/whatsapp/inbound.ts";
import { sendSatoslimEarlierMessages, type SatoslimReorderDeps } from "../src/lib/satoslim-orders/whatsapp/reorder.ts";
import { reorderLink, SATOSLIM_REORDER_PAYLOADS, SATOSLIM_REORDERS_PER_RUN } from "../src/lib/satoslim-orders/whatsapp/reorder-shape.ts";
import { claimReorderReminder } from "../src/lib/satoslim-orders/whatsapp/reorder-store.ts";
import { effectiveAutoReplies, offerReplyId, SATOSLIM_OFFERS, settingsFromRow, type SatoslimSettingsRow } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

const LINE = "1319071451278873";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** 14:00 in Cairo. */
const NOON = new Date("2027-01-05T12:00:00.000Z");
const before = (ms: number, from = NOON) => new Date(from.getTime() - ms).toISOString();

const WAITS: EarlierFacts = { answers: [], boxes: 1, cancelledInChat: false, optedOut: false, orderedAt: before(31 * DAY), returned: false, statuses: ["pending"], unreachable: false, waId: "201000000001", writtenTo: false };

function checkWho() {
  assert.equal(earlierRefusal(WAITS, NOON), null, "one box, a month ago");
  assert.equal(earlierRefusal({ ...WAITS, boxes: 2, orderedAt: before(61 * DAY) }, NOON), null, "two boxes, two months ago");
  const refusals: Array<[string, Partial<EarlierFacts>, EarlierRefusal]> = [
    ["no mobile number", { waId: null }, "no_number"],
    ["boxes unknown", { boxes: 0 }, "boxes_unknown"],
    ["a shop's order", { boxes: 12 }, "boxes_unknown"],
    ["one box, 29 days ago", { orderedAt: before(29 * DAY) }, "too_soon"],
    ["two boxes, 59 days ago", { boxes: 2, orderedAt: before(59 * DAY) }, "too_soon"],
    ["nine months ago", { orderedAt: before(270 * DAY) }, "too_old"],
    ["their order had its paid message", { writtenTo: true }, "already_written_to"],
    ["an older order was cancelled", { statuses: ["pending", "canceled"] }, "cancelled"],
    ["cancelled on WhatsApp", { cancelledInChat: true }, "cancelled"],
    ["refunded", { statuses: ["Refunded"] }, "cancelled"],
    ["no status", { statuses: [null] }, "cancelled"],
    ["returned", { returned: true }, "returned"],
    ["our message could not reach them", { unreachable: true }, "not_on_whatsapp"],
    ["asked for no more", { optedOut: true }, "opted_out"],
    ["told not to take it", { answers: [{ told_not_to_take: true }] }, "do_not_take_it"],
    ["pregnant", { answers: [null, { later_messages: ["انا حامل"] }] }, "do_not_take_it"],
    ["a side effect", { answers: [{ unanswered: ["جالي مغص بعد ما اخدته"] }] }, "side_effect"],
    ["diabetes", { answers: [{ needs_human: ["عندي سكر"] }] }, "illness"],
  ];
  for (const [why, over, refusal] of refusals) assert.equal(earlierRefusal({ ...WAITS, ...over }, NOON), refusal, why);
  assert.equal(earlierHealthStop(["شكرا", "عايز اعرف السعر"]), null);

  const line = [{ orderedAt: before(70 * DAY), orders: 1 }, { orderedAt: before(90 * DAY), orders: 3 }, { orderedAt: before(40 * DAY), orders: 1 }, { orderedAt: before(50 * DAY), orders: 2 }];
  assert.deepEqual(line.sort(earlierFirst).map((buyer) => [buyer.orders > 1, Math.round((NOON.getTime() - Date.parse(buyer.orderedAt)) / DAY)]), [[true, 50], [true, 90], [false, 40], [false, 70]], "more than once first, then the latest order");
}

function checkWords() {
  assert.deepEqual([1, 2, 3, 4, 5].map((boxes) => earlierOffer(boxes)?.boxes), [2, 3, 3, 5, 5], "one box: two; two boxes: three");
  assert.deepEqual([0, 6].map(earlierOffer), [null, null]);
  for (const boxes of [1, 2, 3, 5]) {
    const offer = earlierOffer(boxes)!;
    assert.ok(SATOSLIM_OFFERS.includes(offer) && offer.was > offer.price, "🔴 only an offer the store sells, and its real saving");
  }
  assert.equal(earlierOfferWords(earlierOffer(2)!), "3 علب بـ 660 جنيه بدل 990، والشحن 75 جنيه");

  const { body, buttons, name } = SATOSLIM_EARLIER_TEMPLATE;
  const submitted = earlierSubmissionRequest() as { category: string; components: Array<{ buttons?: Array<{ text: string }>; example?: { body_text: string[][] } }>; name: string };
  assert.deepEqual([submitted.category, submitted.name], ["MARKETING", name], "🔴 it is an advert, and is submitted as one");
  assert.deepEqual(submitted.components[0]!.example!.body_text[0]!.length, 2, "an example for each blank");
  assert.deepEqual(submitted.components[1]!.buttons!.map((button) => button.text), [buttons.again, buttons.stop], "the same two buttons, the way out among them");
  assert.ok(body.length <= 1024 && !/^\{\{|\}\}$/.test(body), "Meta's limits: no blank at either end");
  // 🔴 No claim, no figure of weight, no free delivery, no time; and no verb addressed to a woman or to a man.
  assert.doesNotMatch(body, /[0-9٠-٩٪%](?!\}\})|كيلو|وزن|تخسيس|تخس|رجيم|دايت|دهون|حرق|شهية|أكل|صحة|صحي|علاج|مضمون|نتيج|مجان|يوم|شهر/);
  assert.doesNotMatch(body, /اضغطي|اضغط |اطلبي|ابعتي|اكتبي|عايزة|حبيبتي|دوسي/);

  const message = earlierMessage("تجربة", 1) as unknown as { template: { components: Array<{ parameters: Array<Record<string, string>> }>; name: string } };
  assert.equal(message.template.name, name);
  assert.deepEqual(message.template.components[0]!.parameters.map((value) => value.text), ["تجربة", "علبتين بـ 495 جنيه بدل 660، والشحن 75 جنيه"]);
  assert.deepEqual(message.template.components.slice(1).map((component) => component.parameters[0]!.payload), [SATOSLIM_REORDER_PAYLOADS.again, SATOSLIM_REORDER_PAYLOADS.stop]);
  assert.equal(earlierMessage("تجربة", 9), null, "no offer, no message");
}

const candidate = (id: number, over: Partial<EarlierFacts> = {}): EarlierCandidate => {
  const waId = `2010000${String(id).padStart(5, "0")}`;
  return { easyOrdersId: `eo-${id}`, facts: { ...WAITS, waId, ...over }, firstName: "تجربة", orderNumber: 90000 + id, waId };
};

async function checkRun() {
  const ON: SatoslimSettingsRow = { earlier_enabled: true, enabled: true };
  const calls: string[] = [];
  const run = (over: Partial<SatoslimReorderDeps> = {}, row: SatoslimSettingsRow = ON) => {
    calls.length = 0;
    return sendSatoslimEarlierMessages({
      deps: {
        candidates: async () => assert.fail("the reminder's list is not this message's"),
        claim: async ({ easyOrdersId, kind }) => (calls.push(`claim:${easyOrdersId}:${kind}`), true),
        earlier: async () => (calls.push("read"), [candidate(1)]),
        line: () => ({ businessAccountId: "waba", phoneNumberId: "line-1" }),
        lineHealthy: async () => true,
        now: () => NOON,
        production: () => true,
        refused: async (id, failure) => void calls.push(`refused:${id}:${failure}`),
        send: async ({ event, orderNumber }) => (calls.push(`send:${orderNumber}:${event}`), { ok: true, wamid: "w" }),
        sentToday: async () => 0,
        settings: async () => settingsFromRow(row),
        startedChats: async () => 0,
        templateStatus: async (_line, template) => (template.name === SATOSLIM_EARLIER_TEMPLATE.name ? "approved" : "missing"),
        token: () => "t",
        words: async () => [],
        ...over,
      },
    });
  };

  assert.deepEqual([settingsFromRow({}).earlierEnabled, settingsFromRow(null).earlierEnabled, settingsFromRow({ enabled: true, reorder_enabled: true }).earlierEnabled], [false, false, false], "🔴 off until he turns it on, whatever the reminder's switch says");
  const sent = await run();
  assert.deepEqual([sent.sent, calls], [1, ["read", "claim:eo-1:earlier", `send:90001:${SATOSLIM_EARLIER_EVENT}`]], "🔴 the claim is written before the send");

  const locks: Array<[string, Partial<SatoslimReorderDeps>, SatoslimSettingsRow]> = [
    ["its own switch", {}, { enabled: true, reorder_enabled: true }],
    ["the main switch", {}, { earlier_enabled: true }],
    ["production only", { production: () => false }, ON],
    ["21:00 in Cairo", { now: () => new Date("2027-01-05T19:00:00.000Z") }, ON],
  ];
  for (const [why, over, row] of locks) assert.deepEqual([(await run(over, row)).outcome, calls], ["off", []], `🔴 locked by ${why}`);
  assert.deepEqual([(await run({ templateStatus: async () => "pending" })).outcome, calls], ["off", ["read"]], "nobody is claimed before Meta approves");
  assert.deepEqual([(await run({ lineHealthy: async () => false })).outcome, calls], ["off", ["read"]], "🔴 it stops when Meta does not call the number healthy: the confirmations live on it");
  assert.deepEqual([(await run({ lineHealthy: async () => { throw new Error("unread"); } })).outcome, calls], ["off", ["read"]], "🔴 an unread answer is not a healthy one");

  const many = async () => Array.from({ length: 30 }, (_, index) => candidate(index + 1));
  assert.equal((await run({ earlier: many })).sent, SATOSLIM_REORDERS_PER_RUN);
  assert.equal((await run({ earlier: many, sentToday: async () => 16 })).sent, 4, "🔴 one daily cap with the reminder, which goes first");
  assert.deepEqual([(await run({ earlier: many, sentToday: async () => 20 })).sent, calls], [0, []]);
  assert.deepEqual([(await run({ earlier: many, startedChats: async () => 150 })).sent, calls], [0, []], "🔴 the order confirmations come first");

  assert.deepEqual([(await run({ earlier: async () => [candidate(1, { cancelledInChat: true }), candidate(2, { optedOut: true })] })).due, calls], [0, []], "refused whatever the list says");
  assert.deepEqual([(await run({ words: async () => ["عندي سكر"] })).heldBack, calls], [1, ["read"]], "🔴 an illness named anywhere on the line holds it back, and claims nothing");
  assert.deepEqual([(await run({ words: async () => { throw new Error("unread"); } })).heldBack, calls], [1, ["read"]], "🔴 unread words send nothing");
}

const phone = (n: number) => `+20100000000${n}`;
const orderRow = (number: number, buyer: number, days: number, over: Row = {}): Row => ({ customer_first_name: "تجربة", customer_phone: phone(buyer), easy_orders_id: `eo-${number}`, governorate: "Cairo", order_number: 90000 + number, ordered_at: before(days * DAY), status: "pending", total_value: 330, units: 1, ...over });
const chatRow = (number: number, buyer: number, over: Row = {}): Row => ({ answers: {}, buyer_decision: "confirmed", created_at: before(40 * DAY), current_question_key: null, done_reply_sent_at: null, easy_orders_id: `eo-${number}`, id: `chat-${number}`, last_inbound_at: before(40 * DAY), status: "done", template_sent_at: before(40 * DAY), wa_id: phone(buyer).slice(1), ...over });
const empty = (): Record<string, Row[]> => ({
  satoslim_online_orders: [],
  satoslim_order_returns: [],
  satoslim_pharmacists: [],
  satoslim_reorder_reminders: [],
  satoslim_whatsapp_auto_replies: [],
  satoslim_whatsapp_conversations: [],
  satoslim_whatsapp_opt_outs: [],
  satoslim_whatsapp_settings: [{ enabled: true, id: 1, smart_replies: false, team_alerts: false }],
  whatsapp_inbox_messages: [],
});

async function checkReads() {
  const tables = empty();
  tables.satoslim_online_orders = [
    orderRow(1, 1, 35),
    // Twice, the last one 70 days ago with two boxes: ahead of whoever bought once.
    orderRow(2, 2, 200),
    orderRow(3, 2, 70, { units: 2 }),
    // Ordered again last week: the older order no longer counts.
    orderRow(4, 3, 60),
    orderRow(5, 3, 7),
    orderRow(6, 4, 40),
    orderRow(7, 5, 40),
    orderRow(8, 6, 40),
    orderRow(9, 7, 40),
    orderRow(10, 8, 40, { customer_phone: "+20225551234" }),
    orderRow(11, 9, 41),
  ];
  tables.satoslim_order_returns = [{ order_number: 90006 }];
  tables.satoslim_whatsapp_opt_outs = [{ how: "button", wa_id: phone(5).slice(1) }];
  tables.satoslim_reorder_reminders = [{ easy_orders_id: "eo-8", failure: null, kind: "reminder", sent_at: before(DAY), wa_id: phone(6).slice(1) }];
  tables.satoslim_whatsapp_conversations = [chatRow(9, 7, { buyer_decision: "cancel" }), chatRow(11, 9, { buyer_decision: null, status: "failed" })];
  await withPostgrestStandIn({ tables }, async () => {
    const { first, waiting } = await earlierCandidates(NOON);
    assert.deepEqual(first.map((buyer) => [buyer.easyOrdersId, earlierRefusal(buyer.facts, NOON)]), [["eo-3", null], ["eo-1", null], ["eo-9", "cancelled"], ["eo-11", "not_on_whatsapp"]], "ordered again, returned, stopped, already written to and no mobile are never listed");
    assert.equal(waiting, 4);
    assert.equal(first[0]!.facts.boxes, 2, "the boxes of the latest order");
    assert.equal(await claimReorderReminder({ at: NOON.toISOString(), easyOrdersId: "eo-3", kind: "earlier", waId: phone(2).slice(1) }), true);
    assert.equal(tables.satoslim_reorder_reminders!.at(-1)!.kind, "earlier");
    assert.ok(!(await earlierCandidates(NOON)).first.some((buyer) => buyer.easyOrdersId === "eo-3"), "🔴 one message for each order, ever");
  });
  for (const table of ["satoslim_online_orders", "satoslim_order_returns", "satoslim_reorder_reminders", "satoslim_whatsapp_opt_outs", "satoslim_whatsapp_conversations"]) {
    await withPostgrestStandIn({ failReads: { [table]: { body: { message: "down" }, status: 500 } }, tables }, async () => {
      await assert.rejects(earlierCandidates(NOON), /could not be read/, `🔴 ${table} unread writes to nobody`);
    });
  }
}

async function checkAnswer() {
  const now = new Date();
  const buyer = phone(1).slice(1);
  const sent: Array<{ interactive?: { type: string }; text?: { body: string } }> = [];
  const world: StandIn = { outbound: (seen) => (sent.push(seen.body as (typeof sent)[number]), { body: { messages: [{ id: `out.${sent.length}` }] }, status: 200 }), tables: empty() };
  const writtenAt = before(HOUR, now);
  // The real table fills these for a new row; the in-memory one keeps only what it is given.
  const chats: Row[] = [];
  chats.push = (...rows: Row[]) => Array.prototype.push.apply(chats, rows.map((row, index) => ({ buyer_decision: null, id: `chat-new-${chats.length + index}`, last_inbound_at: null, template_sent_at: null, ...row })));
  world.tables.satoslim_whatsapp_conversations = chats;
  world.tables.satoslim_online_orders = [orderRow(1, 1, 60, { ordered_at: before(60 * DAY, now), units: 2 })];
  world.tables.satoslim_reorder_reminders = [{ easy_orders_id: "eo-1", failure: null, kind: "earlier", sent_at: writtenAt, wa_id: buyer }];
  const say = async (message: Row) => {
    const { taken } = await takeSatoslimMessages({ entry: [{ changes: [{ value: { messages: [{ from: buyer, ...message }], metadata: { phone_number_id: LINE } } }] }] }, now);
    return (await handleSatoslimInbound(taken, now)).map((entry) => entry.outcome);
  };
  await withPostgrestStandIn(world, async () => {
    assert.deepEqual(await say({ button: { payload: SATOSLIM_REORDER_PAYLOADS.again, text: "أطلب تاني" }, id: "w1", type: "button" }), ["satoslim_reorder_offers_sent"], "🔴 a buyer older than the bot has no chat, and is answered all the same");
    const chat = world.tables.satoslim_whatsapp_conversations![0]!;
    assert.deepEqual([chat.status, chat.wa_id, chat.created_at, chat.buyer_decision ?? null], ["done", buyer, writtenAt, null]);
    assert.equal(chat.template_sent_at ?? null, null, "🔴 the order is never counted as one that was asked to confirm");
    assert.ok(sent[1]!.text!.body.endsWith(reorderLink(3)), "the store opens at the boxes they were offered");
    assert.deepEqual(await say({ id: "w2", interactive: { list_reply: { id: offerReplyId(3), title: "3 علب" }, type: "list_reply" }, type: "interactive" }), ["satoslim_reorder_handed_over"]);
    assert.equal(world.tables.satoslim_whatsapp_conversations!.length, 1);
    assert.deepEqual(await say({ button: { payload: SATOSLIM_REORDER_PAYLOADS.stop, text: "وقف الرسايل" }, id: "w3", type: "button" }), ["satoslim_reorder_opted_out"]);
    assert.deepEqual(world.tables.satoslim_whatsapp_opt_outs!.map((row) => row.wa_id), [buyer]);
    assert.equal(sent.at(-1)!.text!.body, effectiveAutoReplies(new Map()).reorder_stopped);
  }, { env: { WHATSAPP_ACCESS_TOKEN: "stand-in-token-never-sent" } });
}

function checkAround() {
  const fence = readFileSync("src/lib/recruitment/workspace/fence.ts", "utf8");
  assert.match(fence, /\.from\("satoslim_reorder_reminders"\)\.select\("wa_id"\)\.in\("wa_id", batch\)/, "🔴 a buyer written to is never on the recruiter's list");
  const cron = readFileSync("app/api/cron/satoslim-reorder-reminder/route.ts", "utf8");
  assert.ok(cron.indexOf("await sendSatoslimReorderReminders()") < cron.indexOf("await sendSatoslimEarlierMessages()"), "🔴 the reminder takes its share of the cap first");
}

export async function runSatoslimEarlierBuyersTests() {
  checkWho();
  checkWords();
  await checkRun();
  await checkReads();
  await checkAnswer();
  checkAround();
}
