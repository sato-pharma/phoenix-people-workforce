// The Satoslim reorder reminder (owner, 31 Dec 2026: "WhatsApp reorder reminder, before the box ends"): one paid message to
// a buyer who confirmed, shortly before the boxes run out. The rules, the run with every door injected, then the real
// reads, the claim and the buyer's answer on the in-memory database. No network, no send; every name and number is made up.

import assert from "node:assert/strict";

import { handleSatoslimInbound, takeSatoslimMessages } from "../src/lib/satoslim-orders/whatsapp/inbound.ts";
import { sendSatoslimReorderReminders, type SatoslimReorderDeps } from "../src/lib/satoslim-orders/whatsapp/reorder.ts";
import {
  asksToStopMessages,
  healthStop,
  isReorderTap,
  reorderDueAt,
  reorderForecast,
  reorderLink,
  reorderMessage,
  reorderRefusal,
  reorderRoom,
  reorderSubmissionRequest,
  SATOSLIM_REORDER_BOXES_MAX,
  SATOSLIM_REORDER_COST_USD,
  SATOSLIM_REORDER_LATE_MS,
  SATOSLIM_REORDER_PAYLOADS,
  SATOSLIM_REORDER_STARTED_CHATS_STOP,
  SATOSLIM_REORDER_TEMPLATE,
  SATOSLIM_REORDERS_PER_RUN,
  type ReorderFacts,
  type ReorderRefusal,
} from "../src/lib/satoslim-orders/whatsapp/reorder-shape.ts";
import { decideReorderStep } from "../src/lib/satoslim-orders/whatsapp/reorder-chat.ts";
import { buyerWords, claimReorderReminder, reorderCandidates, reorderRemindersToday, type ReorderCandidate } from "../src/lib/satoslim-orders/whatsapp/reorder-store.ts";
import {
  effectiveAutoReplies,
  offerReplyId,
  replyVars,
  SATOSLIM_AUTO_REPLIES,
  SATOSLIM_DECISION_STEP,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_REORDER_CAP_DEFAULT,
  settingsFromRow,
  type SatoslimAnswers,
  type SatoslimSettingsRow,
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

const LINE = "1319071451278873";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** 14:00 in Cairo. */
const NOON = new Date("2026-12-31T12:00:00.000Z");
const before = (ms: number, from = NOON) => new Date(from.getTime() - ms).toISOString();

const REPLIES = effectiveAutoReplies(new Map());
const ORDER = { customer_first_name: "تجربة", customer_phone: "+201000000001", easy_orders_id: "eo-1", governorate: "Cairo", order_number: 90001, ordered_at: before(16 * DAY), total_value: 330, units: 1 };
const CTX: SatoslimStepContext = { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: REPLIES, vars: replyVars(ORDER) };

// ── The rules ──

function checkTiming() {
  const confirmed = "2026-12-01T09:00:00.000Z";
  const days = (boxes: number) => (reorderDueAt(confirmed, boxes)!.getTime() - Date.parse(confirmed)) / DAY;
  assert.deepEqual([1, 2, 3, 5].map(days), [15, 30, 45, 75], "two tablets a day, 30 in a box: 15 days a box, 3 to arrive, 3 before the end");
  assert.deepEqual([0, 6, 1.5, Number.NaN].map((boxes) => reorderDueAt(confirmed, boxes)), [null, null, null, null], "no whole number of boxes, or a shop's order: never");
  assert.equal(SATOSLIM_REORDER_BOXES_MAX, 5);
  assert.equal(reorderDueAt("soon", 1), null);
}

const DUE: ReorderFacts = { answers: {}, boxes: 1, confirmedAt: before(15 * DAY + HOUR), decision: "confirmed", optedOut: false, orderStatus: "confirmed", orderedAgain: false, reminded: false, returned: false, waId: "201000000001" };

function checkExclusions() {
  assert.equal(reorderRefusal(DUE, NOON), null, "a buyer who confirmed and is due gets it");
  const refusals: Array<[string, Partial<ReorderFacts>, ReorderRefusal]> = [
    ["no decision", { decision: null }, "not_confirmed"],
    ["cancelled on WhatsApp", { decision: "cancel" }, "not_confirmed"],
    ["asked for a change", { decision: "change" }, "not_confirmed"],
    ["no number", { waId: null }, "no_number"],
    ["boxes unknown", { boxes: 0 }, "boxes_unknown"],
    ["a shop's order", { boxes: 12 }, "boxes_unknown"],
    ["reminded before", { reminded: true }, "already_reminded"],
    ["cancelled on Easy Orders", { orderStatus: "canceled" }, "cancelled"],
    ["coming back", { orderStatus: "returning_from_delivery" }, "cancelled"],
    ["refunded", { orderStatus: "Refunded" }, "cancelled"],
    ["no copy of the order", { orderStatus: null }, "cancelled"],
    ["on the returns sheet", { returned: true }, "returned"],
    ["ordered again", { orderedAgain: true }, "ordered_again"],
    ["asked for no more", { optedOut: true }, "opted_out"],
    ["told not to take it", { answers: { told_not_to_take: true } }, "do_not_take_it"],
    ["pregnant, in a later message", { answers: { later_messages: ["انا حامل"] } }, "do_not_take_it"],
    ["breastfeeding, passed to the team", { answers: { needs_human: ["انا برضع ينفع؟"] } }, "do_not_take_it"],
    ["liver, in a voice note", { answers: { voice_notes: { w: "عندي الكبد" } } }, "do_not_take_it"],
    ["a side effect", { answers: { unanswered: ["جالي مغص بعد ما اخدته"] } }, "side_effect"],
    ["not due yet", { confirmedAt: before(15 * DAY - HOUR) }, "not_due_yet"],
    ["long past due", { confirmedAt: before(15 * DAY + SATOSLIM_REORDER_LATE_MS + HOUR) }, "too_late"],
  ];
  for (const [why, over, refusal] of refusals) assert.equal(reorderRefusal({ ...DUE, ...over }, NOON), refusal, why);
  assert.equal(healthStop(["تمام", "شكرا", "عايز اعرف السعر"]), null, "ordinary words stop nothing");
  assert.equal(healthStop(["عندي دوخه من ساعة ما خدته"]), "side_effect");
  // Diabetes, kidneys and "another condition" are answered "with your doctor", not "do not take it".
  assert.equal(healthStop(["عندي سكر"]), null);
}

function checkRoomAndForecast() {
  assert.equal(reorderRoom({ cap: 20, sentToday: 0, startedChats: 0 }), SATOSLIM_REORDERS_PER_RUN);
  assert.equal(reorderRoom({ cap: 20, sentToday: 18, startedChats: 0 }), 2, "the day's cap");
  assert.equal(reorderRoom({ cap: 20, sentToday: 20, startedChats: 0 }), 0);
  assert.equal(SATOSLIM_REORDER_STARTED_CHATS_STOP, 150);
  assert.equal(reorderRoom({ cap: 100, sentToday: 0, startedChats: 147 }), 3, "🔴 the order confirmations keep their room on the line");
  assert.equal(reorderRoom({ cap: 100, sentToday: 0, startedChats: 151 }), 0);

  const at = (days: number) => NOON.getTime() + days * DAY;
  assert.deepEqual(reorderForecast([at(1), at(2), at(29), at(31)], 20, NOON), { buyers: 3, costUsd: 0.19 }, "only what falls in the next 30 days");
  assert.deepEqual(reorderForecast(Array.from({ length: 50 }, () => at(0)), 2, NOON).buyers, 12, "a small cap loses whoever stays five days past due");
  assert.equal(SATOSLIM_REORDER_COST_USD, 0.0644);
  assert.deepEqual(reorderForecast([], 20, NOON), { buyers: 0, costUsd: 0 });
}

function checkMessage() {
  const { body, buttons, name } = SATOSLIM_REORDER_TEMPLATE;
  const submitted = reorderSubmissionRequest() as { category: string; components: Array<{ type: string; text?: string; buttons?: Array<{ text: string; type: string }>; example?: { body_text: string[][] } }>; language: string; name: string };
  assert.deepEqual([submitted.category, submitted.language, submitted.name], ["MARKETING", "ar", name], "🔴 it is an advert, and is submitted as one");
  assert.deepEqual(submitted.components[1]!.buttons, [{ text: buttons.again, type: "QUICK_REPLY" }, { text: buttons.stop, type: "QUICK_REPLY" }], "every reminder carries its own way out");
  assert.ok([buttons.again, buttons.stop].every((text) => text.length <= 25 && body.includes(`«${text}»`)), "each button fits, and the words name it as it reads");
  assert.deepEqual(submitted.components[0]!.example, { body_text: [["منى"]] });
  assert.ok(body.length <= 1024 && !/^\{\{|\}\}$/.test(body) && (body.match(/\{\{/g) ?? []).length === 1, "Meta's limits: one blank, not at either end");
  // 🔴 No claim, no figure, no price, no time, nothing about eating; and no verb addressed to a woman or to a man.
  assert.doesNotMatch(body.replace("{{1}}", ""), /[0-9٠-٩٪%]|كيلو|وزن|تخسيس|تخس|رجيم|دايت|دهون|حرق|شهية|أكل|الأكل|فطار|غدا|صحة|صحي|علاج|مضمون|نتيج|جنيه|خصم|توصيل|يوم/);
  assert.doesNotMatch(body, /اضغطي|اضغط |اطلبي|ابعتي|اكتبي|عايزة|حبيبتي|دوسي/);
  for (const key of ["reorder_chosen", "reorder_stopped"] as const) {
    const reply = SATOSLIM_AUTO_REPLIES.find((entry) => entry.key === key)!;
    assert.doesNotMatch(reply.defaultBody, /اضغطي|اكتبي|ابعتي|عايزة/, key);
  }

  const message = reorderMessage("تجربة") as { template: { components: Array<{ type: string; parameters: Array<Record<string, string>> }>; name: string }; type: string };
  assert.equal(message.type, "template");
  assert.deepEqual(message.template.components.map((component) => component.parameters[0]!.payload ?? component.parameters[0]!.text), ["تجربة", SATOSLIM_REORDER_PAYLOADS.again, SATOSLIM_REORDER_PAYLOADS.stop]);
  assert.ok(JSON.stringify(reorderMessage("  ")).includes('"text":"'), "a buyer with no name still gets a filled blank");
}

function checkLink() {
  const tail = "utm_source=whatsapp&utm_medium=again&utm_campaign=order_again#sx-order";
  for (const boxes of [1, 2, 3, 5]) assert.equal(reorderLink(boxes), `https://satoslim.myeasyorders.com/products/SatoSlim?boxes=${boxes}&${tail}`);
  for (const boxes of [4, 0, 6, 1.5, Number.NaN, null, undefined]) assert.equal(reorderLink(boxes), `https://satoslim.myeasyorders.com/products/SatoSlim?${tail}`, `${boxes}: no offer of that many, so the store asks`);
  assert.doesNotMatch(REPLIES.reorder_link, /[0-9٠-٩]|جنيه|وزن|تخسيس|صحة|اضغطي|اطلبي|تقدري|مضمون|هيوصل/, "one plain sentence: no price, no promise, no health, to a woman and to a man alike");
}

function checkAnswers() {
  const step = (inbound: { replyId: string | null; text: string | null }, answers: SatoslimAnswers = {}) => decideReorderStep(answers, inbound, CTX, 1);
  const typed = (text: string) => ({ replyId: null, text });
  const again = step({ replyId: SATOSLIM_REORDER_PAYLOADS.again, text: SATOSLIM_REORDER_TEMPLATE.buttons.again });
  assert.deepEqual([again.outcome, again.send.map((outgoing) => outgoing.kind)], ["offers_sent", ["offer_list", "text"]], "أطلب تاني brings the offers list that exists");
  assert.deepEqual(again.send[1], { kind: "text", text: `${REPLIES.reorder_link}\n${reorderLink(1)}` }, "and the store's link, as a message of its own");
  assert.ok(!JSON.stringify([step(typed("اه عايز")).send, reorderMessage("تجربة"), reorderSubmissionRequest()]).includes("http"), "the link goes in that one answer, never in the paid message");
  const picked = step({ replyId: offerReplyId(3), text: null }, again.answers);
  assert.equal(picked.outcome, "handed_over");
  assert.match(picked.forTheTeam ?? "", /طلب جديد: .*660/, "the team is told a new order and its price");
  assert.deepEqual(picked.answers.needs_human, [picked.forTheTeam]);
  assert.ok(!("offer_choice" in picked.answers) && !("offer" in picked.answers), "🔴 nothing is written that would change the old order");
  assert.equal(step(typed("2"), again.answers).outcome, "handed_over", "a bare number after the list is an offer");
  assert.equal(step(typed("اه عايز")).outcome, "offers_sent");
  for (const text of ["شكرا", "لا شكرا"]) assert.deepEqual([step(typed(text)).outcome, step(typed(text)).send], ["kept", []], `${text}: left in peace`);
  assert.equal(step(typed("المندوب كان متأخر")).outcome, "handed_over");
  assert.deepEqual(step(typed("المندوب كان متأخر"), { reorder: { handed: true } }).send, [], "the team's number is given once");
  for (const inbound of [{ replyId: SATOSLIM_REORDER_PAYLOADS.stop, text: SATOSLIM_REORDER_TEMPLATE.buttons.stop }, typed("وقف"), typed("بلاش رسايل"), typed("وقفوا الرسايل دي لو سمحت")]) {
    assert.deepEqual([step(inbound).outcome, step(inbound).send], ["opted_out", [{ kind: "text", text: REPLIES.reorder_stopped }]]);
  }

  assert.equal(asksToStopMessages(typed("وقف"), false), false, "🔴 while an order waits for its answer a bare وقف may mean the order");
  assert.equal(asksToStopMessages(typed("بلاش رسايل تاني"), false), true, "words that name the messages count anywhere");
  for (const text of ["الرسايل وصلت", "بلاش الطلب", "الغي الطلب", "شكرا", "وقف الطلب"]) assert.equal(asksToStopMessages(typed(text), true), false, text);
  assert.ok(isReorderTap({ replyId: SATOSLIM_REORDER_PAYLOADS.stop }) && !isReorderTap({ replyId: "SATOSLIM_CONFIRM" }) && !isReorderTap({ replyId: null }));
}

// ── The run, every door injected ──

const candidate = (id: string, over: Partial<ReorderFacts> = {}, waId = `2010000${id.padStart(5, "0")}`): ReorderCandidate => ({
  dueAt: reorderDueAt((over.confirmedAt ?? DUE.confirmedAt)!, over.boxes ?? 1) ?? NOON,
  easyOrdersId: `eo-${id}`,
  facts: { ...DUE, waId, ...over },
  firstName: "تجربة",
  orderNumber: 90000 + Number(id),
  waId,
});

async function checkRun() {
  const ON: SatoslimSettingsRow = { enabled: true, reorder_enabled: true };
  const calls: string[] = [];
  const run = (over: Partial<SatoslimReorderDeps> = {}, row: SatoslimSettingsRow = ON) => {
    calls.length = 0;
    return sendSatoslimReorderReminders({
      deps: {
        candidates: async () => (calls.push("read"), [candidate("1")]),
        claim: async ({ easyOrdersId }) => (calls.push(`claim:${easyOrdersId}`), true),
        line: () => ({ businessAccountId: "waba", phoneNumberId: "line-1" }),
        lineHealthy: async () => true,
        now: () => NOON,
        production: () => true,
        refused: async (id, failure) => void calls.push(`refused:${id}:${failure}`),
        send: async ({ orderNumber }) => (calls.push(`send:${orderNumber}`), { ok: true, wamid: "w" }),
        sentToday: async () => 0,
        settings: async () => settingsFromRow(row),
        startedChats: async () => 0,
        templateStatus: async () => "approved",
        token: () => "t",
        words: async () => [],
        ...over,
      },
    });
  };

  assert.deepEqual([settingsFromRow({}).reorderEnabled, settingsFromRow(null).reorderEnabled, settingsFromRow({ enabled: true }).reorderEnabled], [false, false, false], "🔴 off until he turns it on");
  assert.deepEqual([settingsFromRow({}).reorderDailyCap, settingsFromRow({ reorder_daily_cap: 7 }).reorderDailyCap, settingsFromRow({ reorder_daily_cap: 0 }).reorderDailyCap, settingsFromRow({ reorder_daily_cap: 5000 }).reorderDailyCap], [SATOSLIM_REORDER_CAP_DEFAULT, 7, SATOSLIM_REORDER_CAP_DEFAULT, SATOSLIM_REORDER_CAP_DEFAULT]);

  const locks: Array<[string, Partial<SatoslimReorderDeps>, SatoslimSettingsRow]> = [
    ["its own switch", {}, { enabled: true }],
    ["the main switch", {}, { reorder_enabled: true }],
    ["production only", { production: () => false }, ON],
    ["a token", { token: () => null }, ON],
    ["the line", { line: () => null }, ON],
    ["09:59 in Cairo", { now: () => new Date("2026-12-31T07:59:00.000Z") }, ON],
    ["21:00 in Cairo", { now: () => new Date("2026-12-31T19:00:00.000Z") }, ON],
  ];
  for (const [why, over, row] of locks) {
    const result = await run(over, row);
    assert.deepEqual([result.outcome, result.sent, calls], ["off", 0, []], `🔴 locked by ${why}`);
  }
  assert.equal((await run({ now: () => new Date("2026-12-31T08:52:00.000Z") })).outcome, "ran", "10:52 in Cairo is inside the hours");
  for (const status of ["pending", "missing", "rejected"] as const) {
    assert.deepEqual([(await run({ templateStatus: async () => status })).outcome, calls], ["off", ["read"]], `${status}: nobody is claimed before Meta approves`);
  }

  const sent = await run();
  assert.deepEqual([sent.outcome, sent.sent, calls], ["ran", 1, ["read", "claim:eo-1", "send:90001"]], "🔴 the claim is written before the send");
  assert.deepEqual([(await run({ claim: async () => false })).alreadyClaimed, calls], [1, ["read"]], "🔴 a lost claim sends nothing");
  assert.equal(await run({ claim: async () => { throw new Error("down"); } }).catch(() => "threw"), "threw", "a claim that could not be written sends nothing");
  assert.ok(!calls.some((call) => call.startsWith("send")));

  const refused = await run({ send: async () => ({ detail: "not allowed", ok: false, reason: "failed" }) });
  assert.deepEqual([refused.failed, calls.at(-1)], [1, "refused:eo-1:failed: not allowed"], "a refusal is kept on its order, and never sent again");

  // The caps.
  const many = async () => Array.from({ length: 30 }, (_, index) => candidate(String(index + 1)));
  assert.equal((await run({ candidates: many })).sent, SATOSLIM_REORDERS_PER_RUN, "a run's own limit");
  assert.equal((await run({ candidates: many, sentToday: async () => 17 })).sent, 3, "🔴 the day's cap");
  assert.deepEqual([(await run({ candidates: many, sentToday: async () => 20 })).sent, calls], [0, []]);
  assert.equal((await run({ candidates: many }, { ...ON, reorder_daily_cap: 4 })).sent, 4, "the cap he set");
  assert.deepEqual([(await run({ candidates: many, startedChats: async () => 150 })).sent, calls], [0, []], "🔴 the order confirmations come first");
  assert.equal(await run({ startedChats: async () => { throw new Error("unread"); } }).catch(() => "threw"), "threw", "a count that could not be read sends nothing");
  assert.equal((await run({ candidates: async () => [candidate("1"), candidate("2", {}, "201000000001"), candidate("3")] })).sent, 2, "one message a number in a run");

  // Who is refused, whatever the list says; and the last look at everything the buyer ever wrote.
  assert.deepEqual([(await run({ candidates: async () => [candidate("1", { orderedAgain: true }), candidate("2", { optedOut: true })] })).due, calls], [0, []]);
  assert.deepEqual([(await run({ words: async () => ["الو", "انا حامل"] })).heldBack, calls], [1, ["read"]], "🔴 a health word said anywhere on the line holds it back, and claims nothing");
  assert.deepEqual([(await run({ words: async () => { throw new Error("unread"); } })).heldBack, calls], [1, ["read"]], "🔴 unread words send nothing");
}

// ── The reads, the claim and the buyer's answer, on the in-memory database ──

function chatRow(n: number, over: Row = {}): Row {
  return { answers: { confirmed_at: before(15 * DAY + HOUR) }, buyer_decision: "confirmed", created_at: before(16 * DAY), current_question_key: null, done_reply_sent_at: null, easy_orders_id: `eo-${n}`, id: `chat-${n}`, last_inbound_at: before(15 * DAY + HOUR), status: "done", template_sent_at: before(15 * DAY + 2 * HOUR), wa_id: `20100000000${n}`, ...over };
}
const orderRow = (n: number, over: Row = {}): Row => ({ customer_first_name: "تجربة", customer_phone: `+20100000000${n}`, easy_orders_id: `eo-${n}`, governorate: "Cairo", order_number: 90000 + n, ordered_at: before(15 * DAY + 3 * HOUR), status: "confirmed", total_value: 330, units: 1, ...over });
const empty = (): Record<string, Row[]> => ({
  satoslim_online_orders: [],
  satoslim_order_returns: [],
  satoslim_reorder_reminders: [],
  satoslim_whatsapp_auto_replies: [],
  satoslim_whatsapp_conversations: [],
  satoslim_whatsapp_opt_outs: [],
  satoslim_whatsapp_settings: [{ enabled: true, id: 1, smart_replies: false, team_alerts: false }],
  whatsapp_inbox_messages: [],
});

async function checkStore() {
  const tables = empty();
  tables.satoslim_whatsapp_conversations = [
    chatRow(1),
    chatRow(2),
    chatRow(3),
    chatRow(4),
    chatRow(5),
    // Phoenix replaced one box with three: the boxes that ship count, and the replacement is not "an order since".
    chatRow(6, { answers: { confirmed_at: before(45 * DAY + HOUR), easy_orders: { replacement: { at: before(46 * DAY), boxes: 3, confirmed: true, old_canceled: true, old_noted: true, order_id: "eo-60", order_number: 90060, phone: "+201000000006", price: 660, replaces_id: "eo-6", replaces_number: 90006, undone: false } } }, template_sent_at: before(45 * DAY + 2 * HOUR) }),
    chatRow(7, { buyer_decision: "cancel" }),
    // A chat from before the confirmation was stamped counts from its first message.
    chatRow(8, { answers: {} }),
  ];
  tables.satoslim_online_orders = [
    ...[1, 2, 3, 4, 5, 7, 8].map((n) => orderRow(n)),
    orderRow(6, { ordered_at: before(45 * DAY + 3 * HOUR), status: "canceled" }),
    orderRow(60, { customer_phone: "+201000000006", easy_orders_id: "eo-60", order_number: 90060, ordered_at: before(45 * DAY), units: 3 }),
    orderRow(20, { customer_phone: "+201000000002", easy_orders_id: "eo-20", order_number: 90020, ordered_at: before(2 * DAY) }),
  ];
  tables.satoslim_order_returns = [{ order_number: 90003 }];
  tables.satoslim_whatsapp_opt_outs = [{ how: "button", wa_id: "201000000004" }];
  tables.satoslim_reorder_reminders = [{ easy_orders_id: "eo-5", failure: "failed", sent_at: before(DAY), wa_id: "201000000005" }];
  tables.whatsapp_inbox_messages = [{ body: "الو", contact_wa_id: "201000000001", direction: "inbound", phone_number_id: LINE, sent_at: before(DAY) }, { body: "الرد", contact_wa_id: "201000000001", direction: "outbound", phone_number_id: LINE, sent_at: before(DAY) }];
  await withPostgrestStandIn({ tables }, async () => {
    const found = await reorderCandidates({ from: new Date(NOON.getTime() - SATOSLIM_REORDER_LATE_MS), until: NOON }, NOON);
    const verdicts = Object.fromEntries(found.map((entry) => [entry.easyOrdersId, reorderRefusal(entry.facts, NOON)]));
    assert.deepEqual(verdicts, { "eo-1": null, "eo-2": "ordered_again", "eo-3": "returned", "eo-4": "opted_out", "eo-5": "already_reminded", "eo-6": null, "eo-8": null }, "each reason, read from its own table; a refused reminder counts as sent");
    assert.equal(found.find((entry) => entry.easyOrdersId === "eo-6")!.facts.boxes, 3);
    assert.deepEqual(await buyerWords("201000000001"), ["الو"], "the buyer's own words only");

    assert.equal(await claimReorderReminder({ at: NOON.toISOString(), easyOrdersId: "eo-1", kind: "reminder", waId: "201000000001" }), true);
    assert.equal(await reorderRemindersToday(NOON), 1, "yesterday's are not today's");
  });
  // Two runs at once: the order is the table's key, so the second insert is refused.
  await withPostgrestStandIn({ failWrites: { satoslim_reorder_reminders: { body: { code: "23505", message: "duplicate key" }, status: 409 } }, tables: empty() }, async () => {
    assert.equal(await claimReorderReminder({ at: NOON.toISOString(), easyOrdersId: "eo-1", kind: "reminder", waId: "201000000001" }), false, "🔴 one reminder for each order, ever");
  });
  await withPostgrestStandIn({ failReads: { satoslim_whatsapp_opt_outs: { body: { message: "down" }, status: 500 } }, tables }, async () => {
    await assert.rejects(reorderCandidates({ from: new Date(NOON.getTime() - SATOSLIM_REORDER_LATE_MS), until: NOON }, NOON), /opt-outs could not be read/, "🔴 an unread stop list messages nobody");
  });
}

const ENV = { WHATSAPP_ACCESS_TOKEN: "stand-in-token-never-sent" };

async function checkReplies() {
  const now = new Date();
  const buyer = "201000000001";
  const sent: Array<{ interactive?: { type: string }; text?: { body: string } }> = [];
  const world = (reminderAge: number): StandIn => {
    sent.length = 0;
    const tables = empty();
    tables.satoslim_online_orders = [orderRow(1, { ordered_at: before(16 * DAY, now) })];
    tables.satoslim_whatsapp_conversations = [chatRow(1, { template_sent_at: before(15 * DAY + reminderAge, now) })];
    tables.satoslim_reorder_reminders = [{ easy_orders_id: "eo-1", failure: null, sent_at: before(reminderAge, now), wa_id: buyer }];
    return { outbound: (seen) => (sent.push(seen.body as (typeof sent)[number]), { body: { messages: [{ id: `out.${sent.length}` }] }, status: 200 }), tables };
  };
  const say = async (message: Row) => {
    const payload = { entry: [{ changes: [{ value: { messages: [{ from: buyer, ...message }], metadata: { phone_number_id: LINE } } }] }] };
    const { taken } = await takeSatoslimMessages(payload, now);
    return (await handleSatoslimInbound(taken, now)).map((entry) => entry.outcome);
  };
  const text = (id: string, body: string) => ({ id, text: { body }, type: "text" });
  const tap = (id: string, payload: string) => ({ button: { payload, text: "زرار" }, id, type: "button" });

  // A yes: the offers, an offer picked, and the old order left exactly as it was.
  const yes = world(HOUR);
  await withPostgrestStandIn(yes, async () => {
    const chat = yes.tables.satoslim_whatsapp_conversations![0]! as Row & { answers: Record<string, unknown> };
    assert.deepEqual(await say(tap("w1", SATOSLIM_REORDER_PAYLOADS.again)), ["satoslim_reorder_offers_sent"]);
    assert.deepEqual(await say({ id: "w2", interactive: { list_reply: { id: offerReplyId(2), title: "علبتين" }, type: "list_reply" }, type: "interactive" }), ["satoslim_reorder_handed_over"]);
    assert.deepEqual([chat.buyer_decision, chat.status], ["confirmed", "done"], "🔴 the old order's decision is not touched");
    assert.match(String((chat.answers.needs_human as string[])[0]), /طلب جديد/, "it waits for a person on the chats page");
    assert.ok(!("easy_orders" in chat.answers));
    assert.deepEqual(sent.map((message) => message.interactive?.type ?? "text"), ["list", "text", "text"]);
    const link = sent[1]!.text!.body;
    assert.ok(link.endsWith(reorderLink(1)), "the boxes of the order the reminder was about");
    for (const secret of [buyer, "90001", "eo-1", "chat-1", "تجربة"]) assert.ok(!link.includes(secret), "🔴 the link names nobody");
    assert.deepEqual(await say(tap("w1", SATOSLIM_REORDER_PAYLOADS.again)), ["satoslim_duplicate"], "a delivery Meta sends twice is answered once");
  }, { env: ENV });

  // An order Phoenix replaced: the boxes that shipped.
  const swapped = world(HOUR);
  const replacement = { at: before(16 * DAY, now), boxes: 3, confirmed: true, old_canceled: true, old_noted: true, order_id: "eo-60", order_number: 90060, phone: null, price: 660, replaces_id: "eo-1", replaces_number: 90001, undone: false };
  Object.assign(swapped.tables.satoslim_whatsapp_conversations![0]!, { answers: { easy_orders: { replacement } } });
  await withPostgrestStandIn(swapped, async () => {
    await say(tap("w1", SATOSLIM_REORDER_PAYLOADS.again));
    assert.ok(sent[1]?.text?.body.endsWith(reorderLink(3)));
  }, { env: ENV });

  // The stop, by the button long after, and in words.
  for (const [age, message, how] of [[40 * DAY, tap("w1", SATOSLIM_REORDER_PAYLOADS.stop), "button"], [HOUR, text("w1", "بلاش رسايل"), "typed"]] as const) {
    const stopping = world(age);
    await withPostgrestStandIn(stopping, async () => {
      assert.deepEqual(await say(message), ["satoslim_reorder_opted_out"]);
      assert.deepEqual(stopping.tables.satoslim_whatsapp_opt_outs!.map((row) => [row.wa_id, row.how]), [[buyer, how]], "🔴 the number is kept");
      assert.deepEqual(sent.map((entry) => entry.text?.body), [REPLIES.reorder_stopped]);
    }, { env: ENV });
  }
  const unkept = world(HOUR);
  unkept.failWrites = { satoslim_whatsapp_opt_outs: { body: { message: "down" }, status: 500 } };
  await withPostgrestStandIn(unkept, async () => {
    assert.deepEqual(await say(tap("w1", SATOSLIM_REORDER_PAYLOADS.stop)), ["satoslim_error"]);
    assert.equal(sent.length, 0, "🔴 a buyer is never told it stopped when it could not be kept");
  }, { env: ENV });

  // Words more than seven days after the reminder are not the bot's: they go on to recruitment, as before.
  const old = world(8 * DAY);
  await withPostgrestStandIn(old, async () => {
    assert.deepEqual(await say(text("w1", "السلام عليكم")), []);
  }, { env: ENV });

  // The same stop in an ordinary chat whose order still waits: kept, and the chat's question asked again.
  const asking = world(HOUR);
  asking.tables.satoslim_reorder_reminders = [];
  asking.tables.satoslim_whatsapp_conversations = [chatRow(1, { answers: {}, buyer_decision: null, current_question_key: SATOSLIM_DECISION_STEP, last_inbound_at: null, status: "sent", template_sent_at: before(HOUR, now) })];
  await withPostgrestStandIn(asking, async () => {
    assert.deepEqual(await say(text("w1", "بلاش رسايل")), ["satoslim_opted_out"]);
    assert.equal(asking.tables.satoslim_whatsapp_opt_outs!.length, 1);
    assert.deepEqual(sent.map((message) => message.interactive?.type ?? "text"), ["text", "button"]);
  }, { env: ENV });

  // A confirmation is stamped with its time, and an answer "do not take it" is remembered: what the reminder counts from.
  const confirming = world(HOUR);
  confirming.tables.satoslim_reorder_reminders = [];
  confirming.tables.satoslim_whatsapp_conversations = [chatRow(1, { answers: {}, buyer_decision: null, current_question_key: SATOSLIM_DECISION_STEP, last_inbound_at: null, status: "sent", template_sent_at: before(HOUR, now) })];
  await withPostgrestStandIn(confirming, async () => {
    const chat = confirming.tables.satoslim_whatsapp_conversations![0]! as Row & { answers: Record<string, unknown> };
    await say(text("w1", "انا حامل ينفع اخده؟"));
    assert.equal(chat.answers.told_not_to_take, true, "🔴 a buyer told not to take it is never asked to buy again");
    await say(tap("w2", "SATOSLIM_CONFIRM"));
    assert.ok(Math.abs(Date.parse(String(chat.answers.confirmed_at)) - Date.now()) < 60_000);
  }, { env: ENV });
}

export async function runSatoslimReorderReminderTests() {
  checkTiming();
  checkExclusions();
  checkRoomAndForecast();
  checkMessage();
  checkLink();
  checkAnswers();
  await checkRun();
  await checkStore();
  await checkReplies();
}
