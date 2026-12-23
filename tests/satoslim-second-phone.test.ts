// A Satoslim buyer's SECOND phone (owner, 23 Dec 2026, on the alert "Satoslim buyers are not getting their WhatsApp
// confirmation"). Easy Orders' checkout takes two phones and Phoenix sent the confirmation to the first only; when Meta
// answers that the first cannot take WhatsApp, the same confirmation now goes once to the second. The pure rules, the
// run with every door injected, and the claim's conditional write on the in-memory database. No network, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { SATOSLIM_UNDELIVERABLE_FAILURE, undeliveredFailure } from "../src/lib/satoslim-orders/whatsapp/delivery-shape.ts";
import { unreachableOnWhatsApp } from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
import { SATOSLIM_GREET_WITHIN_MS, SATOSLIM_TEMPLATE_EVENT, settingsFromRow } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { readSecondPhone, secondPhoneDue, secondPhoneWaId, withSecondPhone, type SatoslimSecondPhoneChat } from "../src/lib/satoslim-orders/whatsapp/second-phone-shape.ts";
import { SATOSLIM_SECOND_PHONE_TIME_MS, SATOSLIM_SECOND_PHONES_PER_RUN, sendSatoslimToSecondPhones, type SatoslimSecondPhoneDeps } from "../src/lib/satoslim-orders/whatsapp/second-phone.ts";
import { claimSatoslimSecondPhone, satoslimChatsForSecondPhone, type SatoslimChatForSecondPhone, type SatoslimConversationRow } from "../src/lib/satoslim-orders/whatsapp/store.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

const FIRST = "201012345678";
const SECOND = "201112345678";
const NOW = new Date("2026-12-23T19:00:00.000Z");
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const NO_PAYMENT = undeliveredFailure("Message failed to send because no payment method is set up for your WhatsApp Business account.");

function chat(over: Partial<SatoslimSecondPhoneChat> = {}): SatoslimSecondPhoneChat {
  return { answers: {}, buyer_decision: null, failure: SATOSLIM_UNDELIVERABLE_FAILURE, last_inbound_at: null, status: "failed", wa_id: FIRST, ...over };
}
const order = { customer_phone: `+${FIRST}`, ordered_at: ago(4) };

function row(id: string, over: Partial<SatoslimConversationRow> = {}): SatoslimConversationRow {
  return {
    answers: {},
    buyer_decision: null,
    created_at: ago(4),
    current_question_key: null,
    done_reply_sent_at: null,
    easy_orders_id: `eo-${id}`,
    failure: SATOSLIM_UNDELIVERABLE_FAILURE,
    id,
    last_inbound_at: null,
    last_outbound_at: ago(4),
    reminder_sent_at: null,
    status: "failed",
    team_answered_at: null,
    team_answered_by_hr_id: null,
    team_answered_through: null,
    template_sent_at: ago(4),
    wa_id: FIRST,
    ...over,
  };
}
function due(id: string, orderNumber: number, over: Partial<SatoslimConversationRow> = {}): SatoslimChatForSecondPhone {
  return {
    chat: row(id, over),
    order: { customer_first_name: "صلاح", customer_phone: `+${FIRST}`, easy_orders_id: `eo-${id}`, governorate: "القاهرة", order_number: orderNumber, ordered_at: ago(4), total_value: 735, units: 3 },
  };
}
const storeOrder = (orderNumber: number, phoneAlt: string | null) =>
  ({ kind: "found", order: { created_at: ago(4), id: `eo-${orderNumber}`, phone: "01012345678", phone_alt: phoneAlt, short_id: orderNumber } }) as const;

type Trace = { steps: string[]; claims: Array<{ id: string; waId: string; answers: Record<string, unknown> }>; records: Array<{ id: string; answers: Record<string, unknown> }>; sends: Array<{ toWaId: string; orderNumber: number }>; updates: Array<{ id: string; patch: Record<string, unknown> }>; fetched: number[] };

function doors(chats: SatoslimChatForSecondPhone[], over: Partial<SatoslimSecondPhoneDeps> = {}): { deps: Partial<SatoslimSecondPhoneDeps>; trace: Trace } {
  const trace: Trace = { claims: [], fetched: [], records: [], sends: [], steps: [], updates: [] };
  const deps: Partial<SatoslimSecondPhoneDeps> = {
    apiKey: () => "key",
    chats: async () => chats,
    claim: (async (id: string, input: { waId: string; answers: Record<string, unknown> }) => {
      trace.steps.push("claim");
      trace.claims.push({ id, ...input });
      return true;
    }) as SatoslimSecondPhoneDeps["claim"],
    claimsToNumber: async () => [],
    fetchOrder: async (_key, orderNumber) => {
      trace.steps.push("fetch");
      trace.fetched.push(orderNumber);
      return storeOrder(orderNumber, "01112345678");
    },
    line: () => ({ phoneNumberId: "line" }),
    now: () => NOW,
    production: () => true,
    record: async (id, answers) => {
      trace.records.push({ answers, id });
      return true;
    },
    send: async ({ orderNumber, toWaId }) => {
      trace.steps.push("send");
      trace.sends.push({ orderNumber, toWaId });
      return { ok: true, wamid: "w1" };
    },
    settings: async () => settingsFromRow({ enabled: true }),
    token: () => "token",
    update: (async (id: string, patch: Record<string, unknown>) => {
      trace.steps.push("save");
      trace.updates.push({ id, patch });
    }) as unknown as SatoslimSecondPhoneDeps["update"],
    ...over,
  };
  return { deps, trace };
}

export async function runSatoslimSecondPhoneTests() {
  // ── 1. Which second phone is worth a message ──
  assert.equal(secondPhoneWaId("01112345678", FIRST), SECOND, "a different Egyptian mobile, as WhatsApp takes it");
  assert.equal(secondPhoneWaId("٠١١١٢٣٤٥٦٧٨", FIRST), SECOND, "typed in Arabic digits, as the store's checkout keeps it");
  assert.equal(secondPhoneWaId("+20 111 234 5678", FIRST), SECOND);
  assert.equal(secondPhoneWaId("01012345678", FIRST), null, "🔴 the first number typed again is nothing to try (orders 25977 and 26004, 23 Dec 2026)");
  assert.equal(secondPhoneWaId("201012345678", FIRST), null, "…also when typed with the country code (order 26014)");
  for (const nothing of [null, undefined, "", "   ", "مفيش", "12345"]) assert.equal(secondPhoneWaId(nothing, FIRST), null, `nothing to try in ${JSON.stringify(nothing)}`);

  // ── 2. Which chats are read from the store for it ──
  assert.equal(secondPhoneDue(chat(), order, NOW), true, "🔴 Meta refused the first number itself, the buyer is silent, the order is minutes old");
  assert.equal(secondPhoneDue(chat({ failure: NO_PAYMENT }), order, NOW), false, "🔴 a payment outage is Phoenix's to resend, never a reason to write to another number");
  assert.equal(secondPhoneDue(chat({ failure: "failed: the send threw" }), order, NOW), false, "a send Phoenix never made is not the number's fault");
  assert.equal(secondPhoneDue(chat({ status: "sent" }), order, NOW), false, "a chat that reached the buyer is left alone");
  assert.equal(secondPhoneDue(chat({ last_inbound_at: ago(1) }), order, NOW), false, "a buyer who wrote was reached");
  assert.equal(secondPhoneDue(chat({ buyer_decision: "confirmed" }), order, NOW), false);
  assert.equal(secondPhoneDue(chat({ answers: withSecondPhone({}, { at: ago(1), first: FIRST, outcome: "none" }) }), order, NOW), false, "🔴 looked at once: the store is never asked twice for one chat");
  assert.equal(secondPhoneDue(chat({ wa_id: SECOND }), order, NOW), false, "🔴 a chat already moved to the second phone is never moved again");
  assert.equal(secondPhoneDue(chat(), { ...order, ordered_at: new Date(NOW.getTime() - SATOSLIM_GREET_WITHIN_MS - 60_000).toISOString() }, NOW), false, "🔴 never an order older than two hours");
  assert.equal(secondPhoneDue(chat(), { ...order, customer_phone: null }, NOW), false);

  // ── 3. The record of the look keeps every other answer ──
  const kept = withSecondPhone({ easy_orders: { state: "sent" }, voice: ["x"] }, { at: ago(1), first: FIRST, outcome: "sent" });
  assert.deepEqual([kept.easy_orders, kept.voice], [{ state: "sent" }, ["x"]], "the bot's and the store's keys stay as they were");
  assert.deepEqual(readSecondPhone(kept), { at: ago(1), first: FIRST, outcome: "sent" });
  assert.equal(readSecondPhone({ second_phone: { outcome: "whatever" } }), null, "a record this code did not write is not a look");
  assert.equal(readSecondPhone(null), null);

  // ── 4. 🔴 The run: claim, then send, then the chat lives on the second number ──
  const happy = doors([due("c1", 26016)]);
  const ran = await sendSatoslimToSecondPhones({ deps: happy.deps });
  assert.deepEqual(ran, { because: null, looked: 1, nothingToTry: 0, outcome: "ran", refused: 0, sent: 1, unread: 0 });
  assert.deepEqual(happy.trace.steps, ["fetch", "claim", "send", "save"], "🔴 the claim is written before anything is sent");
  assert.deepEqual(happy.trace.sends, [{ orderNumber: 26016, toWaId: SECOND }], "the confirmation goes to the second phone");
  assert.equal(happy.trace.claims[0]!.waId, SECOND, "the claim moves the chat onto the second number, so the buyer's taps route to it");
  assert.deepEqual(
    [readSecondPhone(happy.trace.claims[0]!.answers)?.outcome, readSecondPhone(happy.trace.claims[0]!.answers)?.first],
    ["sent", FIRST],
    "and records the look with the first number it left",
  );
  const saved = happy.trace.updates[0]!.patch;
  assert.deepEqual([saved.status, saved.failure, saved.current_question_key], ["sent", null, null], "the chat reads sent again, with no failure left");
  assert.equal(saved.template_sent_at, saved.last_outbound_at, "stamped with the new send, so a refusal of it finds this chat");
  assert.equal(unreachableOnWhatsApp({ failure: null, status: "sent" }), null, "🔴 and the note asking the store's team to phone is no longer owed");

  // The message is the first message's own template, addressed by the send, never by the order's first phone.
  let message: Record<string, unknown> | null = null;
  await sendSatoslimToSecondPhones({
    deps: doors([due("c1", 26016)], {
      send: async (input) => {
        message = input.message;
        return { ok: true, wamid: "w2" };
      },
    }).deps,
  });
  assert.equal((message as unknown as { type: string }).type, "template");
  assert.equal(((message as unknown as { template: { name: string } }).template).name, "satoslim_order_confirmation", "the approved confirmation, word for word");
  assert.equal(SATOSLIM_TEMPLATE_EVENT, "satoslim_order_confirmation_template");

  // ── 5. 🔴 Behind every lock the first message has ──
  for (const [why, over] of [
    ["off production", { production: () => false }],
    ["the bot's switch off", { settings: async () => settingsFromRow({ enabled: false }) }],
    ["no WhatsApp token", { token: () => null }],
    ["no line", { line: () => null }],
    ["no Easy Orders key", { apiKey: () => null }],
  ] as Array<[string, Partial<SatoslimSecondPhoneDeps>]>) {
    const locked = doors([due("c1", 26016)], over);
    const result = await sendSatoslimToSecondPhones({ deps: locked.deps });
    assert.equal(result.outcome, "off", `${why}: the run is off`);
    assert.deepEqual([locked.trace.fetched.length, locked.trace.sends.length, locked.trace.claims.length], [0, 0, 0], `🔒 ${why}: nothing is read from the store, claimed or sent`);
  }

  // ── 6. Nothing to try is recorded once, and nothing is sent ──
  const same = doors([due("c1", 26004)], { fetchOrder: async (_key, orderNumber) => storeOrder(orderNumber, "01012345678") });
  assert.deepEqual(await sendSatoslimToSecondPhones({ deps: same.deps }), { because: null, looked: 1, nothingToTry: 1, outcome: "ran", refused: 0, sent: 0, unread: 0 });
  assert.deepEqual([same.trace.sends.length, same.trace.claims.length], [0, 0], "🔴 the first number typed twice is never messaged again");
  assert.deepEqual([same.trace.records[0]!.id, readSecondPhone(same.trace.records[0]!.answers)?.outcome], ["c1", "none"], "the look is recorded, so the store is not asked again");

  const none = doors([due("c1", 25953)], { fetchOrder: async (_key, orderNumber) => storeOrder(orderNumber, null) });
  await sendSatoslimToSecondPhones({ deps: none.deps });
  assert.deepEqual([none.trace.sends.length, readSecondPhone(none.trace.records[0]!.answers)?.outcome], [0, "none"]);

  const gone = doors([due("c1", 25000)], { fetchOrder: async () => ({ kind: "missing" }) });
  await sendSatoslimToSecondPhones({ deps: gone.deps });
  assert.deepEqual([gone.trace.sends.length, readSecondPhone(gone.trace.records[0]!.answers)?.outcome], [0, "gone"]);

  const capped = doors([due("c1", 26016)], { claimsToNumber: async () => [1, 2, 3].map((n) => ({ created_at: ago(n), status: "sent" })) });
  await sendSatoslimToSecondPhones({ deps: capped.deps });
  assert.deepEqual([capped.trace.sends.length, readSecondPhone(capped.trace.records[0]!.answers)?.outcome], [0, "cap"], "🔴 the second number's own three a day still hold");

  // ── 7. 🔴 A run that loses the claim sends nothing ──
  const raced = doors([due("c1", 26016)], { claim: (async () => false) as SatoslimSecondPhoneDeps["claim"] });
  const lost = await sendSatoslimToSecondPhones({ deps: raced.deps });
  assert.deepEqual([raced.trace.sends.length, raced.trace.updates.length, lost.sent], [0, 0, 0], "another run (or the buyer's own message) got there first");

  // ── 8. A send Meta refuses at once puts the chat back exactly as it was, and is never tried again ──
  const refusedDoors = doors([due("c1", 26016)], { send: async () => ({ detail: "(#131000) Something went wrong", ok: false, reason: "failed" }) });
  const refusedRun = await sendSatoslimToSecondPhones({ deps: refusedDoors.deps });
  assert.deepEqual([refusedRun.sent, refusedRun.refused], [0, 1]);
  const back = refusedDoors.trace.updates[0]!.patch;
  assert.deepEqual([back.status, back.failure, back.wa_id], ["failed", SATOSLIM_UNDELIVERABLE_FAILURE, FIRST], "🔴 never left claimed: back on the first number, still not delivered");
  assert.equal(unreachableOnWhatsApp({ failure: String(back.failure), status: String(back.status) }), "undeliverable", "so the store's team is still asked to phone the buyer");
  assert.equal(readSecondPhone(back.answers as Record<string, unknown>)?.outcome, "refused");
  assert.equal(secondPhoneDue(chat({ answers: back.answers as Record<string, unknown> }), order, NOW), false, "and it is not tried a second time");

  const threw = doors([due("c1", 26016)], {
    send: async () => {
      throw new Error("network down");
    },
  });
  assert.equal((await sendSatoslimToSecondPhones({ deps: threw.deps })).refused, 1, "a send that threw is a refused send, never a chat left claimed");
  assert.equal(threw.trace.updates[0]!.patch.status, "failed");

  // ── 9. The store's budget: unread orders wait for the next run, unrecorded ──
  const unread = doors([due("c1", 26016), due("c2", 26017)], {
    fetchOrder: async (_key, orderNumber) => (orderNumber === 26016 ? { kind: "failed", message: "boom", status: 500 } : storeOrder(orderNumber, "01112345678")),
  });
  const unreadRun = await sendSatoslimToSecondPhones({ deps: unread.deps });
  assert.deepEqual([unreadRun.unread, unreadRun.sent, unread.trace.records.length], [1, 1, 0], "a store that did not answer records no look, so the next run asks again; the next chat still goes");

  let asked = 0;
  const limited = doors([due("c1", 26016), due("c2", 26017)], {
    fetchOrder: async () => {
      asked += 1;
      return { kind: "rate-limited" };
    },
  });
  await sendSatoslimToSecondPhones({ deps: limited.deps });
  assert.equal(asked, 1, "🔴 the store's minute is spent: the run stops asking");

  const many = doors([1, 2, 3, 4, 5].map((n) => due(`c${n}`, 26000 + n)));
  await sendSatoslimToSecondPhones({ deps: many.deps });
  assert.equal(SATOSLIM_SECOND_PHONES_PER_RUN, 3);
  assert.deepEqual(many.trace.fetched, [26001, 26002, 26003], "at most three store reads a run, oldest first");

  let ticks = 0;
  const slow = doors([due("c1", 26016), due("c2", 26017)], { clock: () => (ticks++ < 2 ? 0 : SATOSLIM_SECOND_PHONE_TIME_MS + 1) });
  await sendSatoslimToSecondPhones({ deps: slow.deps });
  assert.deepEqual(slow.trace.fetched, [26016], "🔴 a slow store never holds the two-minute run: no new chat is started past the time limit");

  // ── 10. 🔴 The read and the claim against the database: only the refused, silent chat, and only once ──
  const world: StandIn = {
    tables: {
      satoslim_online_orders: ["due", "payment", "answered", "old"].map((id, index) => ({
        customer_first_name: "منى",
        customer_phone: `+${FIRST}`,
        easy_orders_id: `eo-${id}`,
        governorate: "الجيزة",
        order_number: 26100 + index,
        ordered_at: id === "old" ? ago(300) : ago(4),
        total_value: 570,
        units: 2,
      })),
      satoslim_whatsapp_conversations: [
        { ...row("due") },
        { ...row("payment", { failure: NO_PAYMENT }) },
        { ...row("answered", { last_inbound_at: ago(1), status: "open" }) },
        { ...row("old", { created_at: ago(300), template_sent_at: ago(300) }) },
      ],
    },
  };
  await withPostgrestStandIn(world, async () => {
    const read = await satoslimChatsForSecondPhone(NOW);
    assert.deepEqual(read.map((entry) => entry.chat.id), ["due"], "🔴 only the chat Meta refused for the number, still silent, made inside the greeting window");
    assert.equal(read[0]!.order.order_number, 26100, "with its own order");

    const answers = withSecondPhone({}, { at: ago(0), first: FIRST, outcome: "sent" });
    assert.equal(await claimSatoslimSecondPhone("due", { answers, waId: SECOND }), true);
    const claimed = world.tables.satoslim_whatsapp_conversations!.find((entry) => entry.id === "due")!;
    assert.deepEqual([claimed.status, claimed.wa_id, readSecondPhone(claimed.answers as Record<string, unknown>)?.outcome], ["claimed", SECOND, "sent"]);
    assert.equal(await claimSatoslimSecondPhone("due", { answers, waId: SECOND }), false, "🔴 a second run finds it claimed and sends nothing");
    assert.equal(await claimSatoslimSecondPhone("payment", { answers, waId: SECOND }), false, "🔴 a chat refused for the account is never moved to another number");
    assert.equal(await claimSatoslimSecondPhone("answered", { answers, waId: SECOND }), false, "a buyer who wrote keeps their own number");
    assert.equal(world.tables.satoslim_whatsapp_conversations!.find((entry) => entry.id === "payment")!.wa_id, FIRST);
    assert.deepEqual((await satoslimChatsForSecondPhone(NOW)).map((entry) => entry.chat.id), [], "once claimed it is no longer read");
  });

  // ── 11. Wired into the two-minute run, right after the refusals are marked ──
  const cron = readFileSync("app/api/cron/satoslim-orders-sync/route.ts", "utf8");
  const flag = cron.indexOf("await flagUndeliveredSatoslimConfirmations(");
  const second = cron.indexOf("await sendSatoslimToSecondPhones(");
  assert.ok(flag > 0 && second > flag, "🔴 the second phone is tried in the same run that marks the refusal, before the next run writes the phone-call note");
}
