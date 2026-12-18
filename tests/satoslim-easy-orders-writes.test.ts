// Satoslim WhatsApp → Easy Orders (owner, 8 Dec 2026: "an offer picked on WhatsApp doesn't register in Easy Orders";
// his pick: "Note + confirm/cancel status"; then, 17:05: "I made the order as one box … I choose the 3 boxes offer. In
// easy order doesn't change", his pick "Replace the order"). What each chat owes the agency's store, the never-backwards
// rule on a status, the replacement order, and the writer and the greeter run against fakes for Easy Orders, the
// database and WhatsApp: no network, no database, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { addOrderNote, createOrder, setOrderStatus, type CreateOrderResult, type EasyOrdersWriteResult, type FetchOrderResult, type NewEasyOrder } from "../src/lib/satoslim-orders/easy-orders-client.ts";
import { easyOrdersPhone, type EasyOrdersOrder } from "../src/lib/satoslim-orders/normalize.ts";
import {
  EASY_ORDERS_CHATS_PER_RUN,
  EASY_ORDERS_CREATE_RETRY_MS,
  EASY_ORDERS_LOST_CREATE_MS,
  EASY_ORDERS_MAX_TRIES,
  EASY_ORDERS_NOTES,
  EASY_ORDERS_WRITE_CALLS_PER_RUN,
  easyOrdersSentLabel,
  isPhoenixReplacementOrder,
  owedToEasyOrders,
  pendingEasyOrdersWrites,
  readEasyOrdersRecord,
  replacementBlocker,
  replacementOrderBody,
  statusWriteAllowed,
  type SatoslimEasyOrdersRecord,
} from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
import { settingsFromRow } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { startSatoslimConfirmations } from "../src/lib/satoslim-orders/whatsapp/start.ts";
import { writeSatoslimChatsToEasyOrders, type SatoslimEasyOrdersDeps } from "../src/lib/satoslim-orders/whatsapp/easy-orders-writes.ts";
import type { SatoslimChatForEasyOrders } from "../src/lib/satoslim-orders/whatsapp/store.ts";

const NOW = new Date("2026-12-08T12:00:00Z");
const SENT_AT = "2026-12-08T10:00:00Z";

function chat(n: number, over: Partial<SatoslimChatForEasyOrders> = {}): SatoslimChatForEasyOrders {
  return {
    answers: {},
    buyer_decision: "confirmed",
    created_at: SENT_AT,
    current_question_key: null,
    done_reply_sent_at: null,
    easy_orders_id: `eo-${n}`,
    failure: null,
    id: `chat-${n}`,
    last_inbound_at: "2026-12-08T10:05:00Z",
    last_outbound_at: null,
    order_number: 25400 + n,
    order_status: "pending",
    reminder_sent_at: null,
    team_answered_at: null,
    team_answered_by_hr_id: null,
    team_answered_through: null,
    status: "done",
    template_sent_at: SENT_AT,
    wa_id: `2010000000${n}`,
    ...over,
  };
}

type Call = { kind: "fetch" | "status" | "note" | "create"; order: string | number; value?: string };

/**
 * Easy Orders and the database, stood in. Order n has the id Phoenix keeps for it (`eo-<n - 25400>`, as Phoenix's
 * easy_orders_id IS Easy Orders' order id) and reads `statuses[n]`, with `orders[n]` laid over it; the answers are
 * scripted per call kind.
 */
function fakes(input: {
  chats: SatoslimChatForEasyOrders[];
  statuses?: Record<number, string>;
  orders?: Record<number, Partial<EasyOrdersOrder>>;
  storeId?: string | null;
  fetchResult?: (orderNumber: number) => FetchOrderResult | null;
  statusResult?: (orderId: string, status: string) => EasyOrdersWriteResult;
  noteResult?: () => EasyOrdersWriteResult;
  createResult?: () => CreateOrderResult;
  found?: () => { id: string; orderNumber: number } | null;
  saveResult?: (saveNumber: number) => boolean;
  enabled?: boolean;
  production?: boolean;
  key?: string | null;
}) {
  const calls: Call[] = [];
  const created: NewEasyOrder[] = [];
  const lookups: Array<{ phone: string; since: string; units: number; afterOrderNumber: number }> = [];
  const saves: SatoslimEasyOrdersRecord[] = [];
  const saved = new Map<string, SatoslimEasyOrdersRecord>();
  const localStatus = new Map<string, string>();
  const deps: SatoslimEasyOrdersDeps = {
    addNote: async (_key, note) => {
      calls.push({ kind: "note", order: note.orderId, value: note.note });
      return input.noteResult ? input.noteResult() : { kind: "done" };
    },
    apiKey: () => (input.key === undefined ? "test-key" : input.key),
    chats: async () => input.chats,
    clock: () => 0,
    createOrder: async (_key, body) => {
      calls.push({ kind: "create", order: body.ref ?? "" });
      created.push(body);
      return input.createResult ? input.createResult() : { id: "new-1", kind: "created", orderNumber: 25500 };
    },
    enabled: async () => input.enabled ?? true,
    fetchOrder: async (_key, orderNumber) => {
      calls.push({ kind: "fetch", order: orderNumber });
      const scripted = input.fetchResult?.(orderNumber);
      if (scripted) return scripted;
      const order: EasyOrdersOrder = {
        created_at: SENT_AT,
        id: `eo-${orderNumber - 25400}`,
        short_id: orderNumber,
        status: input.statuses?.[orderNumber] ?? "pending",
        store_id: input.storeId === undefined ? "store-1" : input.storeId,
        ...input.orders?.[orderNumber],
      };
      return { kind: "found", order };
    },
    findPlacedOrder: async (query) => {
      lookups.push(query);
      return input.found ? input.found() : null;
    },
    production: () => input.production ?? true,
    saveRecord: async (row, record) => {
      saves.push(structuredClone(record));
      if (input.saveResult && !input.saveResult(saves.length)) return false;
      saved.set(row.id, structuredClone(record));
      return true;
    },
    setLocalStatus: async (easyOrdersId, status) => {
      localStatus.set(easyOrdersId, status);
    },
    setStatus: async (_key, orderId, status) => {
      calls.push({ kind: "status", order: orderId, value: status });
      return input.statusResult ? input.statusResult(orderId, status) : { kind: "done" };
    },
  };
  return { calls, created, deps, localStatus, lookups, saved, saves };
}

/** A one-box SatoSlim order as Easy Orders answers it (8 Dec 2026): one box at 330, shipping 75, cash on delivery. */
const ONE_BOX: Partial<EasyOrdersOrder> = {
  address: "١٢ شارع التجربة",
  cart_items: [{ price: 330, product: { name: "SatoSlim" }, product_id: "prod-satoslim", quantity: 1 }],
  cost: 330,
  full_name: "عميل تجربة",
  government: "القاهرة - مدينة نصر",
  metadata: { tracking: { referrer: "https://facebook.com/" } },
  note: "اتصل قبل ما تيجي",
  payment_method: "cod",
  payment_status: "pending_payment",
  phone: "01000000040",
  shipping_cost: 75,
  status: "confirmed",
  total_cost: 405,
  utm_source: "fb",
};
const withBoxes = (boxes: number, unit: number): Partial<EasyOrdersOrder> => ({ ...ONE_BOX, cart_items: [{ price: unit, product: { name: "SatoSlim" }, product_id: "prod-satoslim", quantity: boxes }], cost: boxes * unit });
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60 * 1000);
/** A chat as today's four stood: confirmed, the offer picked, its status and notes already written. */
function pickedChat(n: number, boxes: number, price: number, over: Partial<SatoslimChatForEasyOrders> = {}): SatoslimChatForEasyOrders {
  return chat(n, { answers: { easy_orders: { done: ["status:confirmed", "note:confirmed", `note:offer:${boxes}`], state: "sent" }, offer_choice: { boxes, price } }, order_status: "confirmed", ...over });
}

export async function runSatoslimEasyOrdersWritesTests() {
  // ── What each chat owes ──
  assert.deepEqual(owedToEasyOrders({ answers: {}, buyer_decision: "confirmed" }).map((write) => write.key), ["status:confirmed", "note:confirmed"], "a confirm: the status, then a note");
  assert.deepEqual(owedToEasyOrders({ answers: {}, buyer_decision: "cancel" }).map((write) => write.key), ["status:canceled", "note:cancel"]);
  assert.deepEqual(owedToEasyOrders({ answers: { change_request: "عايز اغير العنوان" }, buyer_decision: "change" }).map((write) => write.kind), ["note", "note"], "a change: no status, a note and the words typed");
  assert.equal(owedToEasyOrders({ answers: {}, buyer_decision: null }).length, 0, "no decision, nothing owed");
  const offerOwed = owedToEasyOrders({ answers: { offer_choice: { boxes: 3, price: 660 } }, buyer_decision: "confirmed" });
  const offerNote = offerOwed.find((write) => write.key === "note:offer:3");
  assert.ok(offerNote && offerNote.kind === "note", "an offer picked is a note");
  assert.equal(offerNote.kind === "note" ? offerNote.note : "", "العميل اختار على واتساب: 3 علب بـ 660 جنيه.");
  assert.equal(EASY_ORDERS_NOTES.offer("علبتين", "495"), "العميل اختار على واتساب: علبتين بـ 495 جنيه.");
  const pickedAsChange = owedToEasyOrders({ answers: { change_request: "3 علب", offer_choice: { boxes: 3, price: 660 } }, buyer_decision: "change" });
  assert.equal(pickedAsChange.filter((write) => write.key.startsWith("note:change:")).length, 0, "an offer picked while changing is not written twice");
  // A key written is never sent again; a new thing the buyer says is.
  const once = { answers: { easy_orders: { done: ["status:confirmed", "note:confirmed"] } }, buyer_decision: "confirmed" };
  assert.equal(pendingEasyOrdersWrites(once).length, 0, "what was written is never written again");
  assert.deepEqual(pendingEasyOrdersWrites({ ...once, answers: { ...once.answers, offer_choice: { boxes: 5, price: 990 } } }).map((write) => write.key), ["replace:5", "note:offer:5"], "only what is new: the replacement, then the offer's note");
  assert.deepEqual(readEasyOrdersRecord(null), { at: null, create_waiting_at: null, done: [], gave_up: [], kept: null, last_error: null, replacement: null, replacing: null, settled_boxes: null, state: null, tries: 0 });

  // ── 🔴 The replacement is owed first, and only while the boxes are unsettled ──
  assert.deepEqual(owedToEasyOrders({ answers: { offer_choice: { boxes: 3, price: 660 } }, buyer_decision: "confirmed" }).map((write) => write.key), ["replace:3", "status:confirmed", "note:confirmed", "note:offer:3"], "the replacement comes first, so the status and notes land on the order that will ship");
  assert.ok(owedToEasyOrders({ answers: { offer_choice: { boxes: 2, price: 495 } }, buyer_decision: "change" }).some((write) => write.key === "replace:2"), "a buyer who asked to change is replaced too");
  assert.equal(owedToEasyOrders({ answers: { offer_choice: { boxes: 3, price: 660 } }, buyer_decision: null }).filter((write) => write.kind === "replace").length, 0, "a buyer who never confirmed or asked to change keeps the note only");
  assert.equal(owedToEasyOrders({ answers: { offer_choice: { boxes: 3, price: 660 } }, buyer_decision: "cancel" }).filter((write) => write.kind === "replace").length, 0, "a cancel is never replaced");
  assert.equal(owedToEasyOrders({ answers: { easy_orders: { settled_boxes: 3 }, offer_choice: { boxes: 3, price: 660 } }, buyer_decision: "confirmed" }).filter((write) => write.kind === "replace").length, 0, "settled at those boxes: nothing more");
  assert.deepEqual(owedToEasyOrders({ answers: { easy_orders: { settled_boxes: 3 }, offer_choice: { boxes: 5, price: 990 } }, buyer_decision: "confirmed" }).filter((write) => write.kind === "replace").map((write) => write.key), ["replace:5"], "a buyer who picks 3 and then 5 is replaced again");

  // ── 🔴 Which order may be replaced ──
  const ok = { created_at: SENT_AT, id: "eo-1", short_id: 25401, ...ONE_BOX } as EasyOrdersOrder;
  assert.equal(replacementBlocker(ok), null, "pending or confirmed, cash on delivery, unpaid, SatoSlim alone: replaced");
  assert.equal(replacementBlocker({ ...ok, status: "pending" }), null);
  assert.match(replacementBlocker({ ...ok, status: "processing" }) ?? "", /moved the order on \(processing\)/, "an order the agency moved on keeps its boxes");
  assert.match(replacementBlocker({ ...ok, payment_method: "card" }) ?? "", /not cash on delivery/);
  assert.match(replacementBlocker({ ...ok, payment_status: "paid" }) ?? "", /already paid/, "money already taken is never replaced");
  assert.match(replacementBlocker({ ...ok, cart_items: [...(ok.cart_items ?? []), { price: 100, product: { name: "Other" }, product_id: "p2", quantity: 1 }] }) ?? "", /more than one/);
  assert.match(replacementBlocker({ ...ok, cart_items: [{ price: 330, product: { name: "SatoSlim" }, quantity: 1 }] }) ?? "", /no product id/);
  assert.match(replacementBlocker({ ...ok, address: " " }) ?? "", /no name, phone or address/);

  // ── 🔴 A phone goes to Easy Orders as its API takes it (10 Dec 2026: order 25531's second phone, typed in Arabic
  // digits, had the replacement refused six times — "phone_alt must contain 7 to 15 digits") ──
  assert.equal(easyOrdersPhone("٠١٢٢٤٦١٩٧٠٨"), "01224619708", "Arabic-Indic digits become 0–9");
  assert.equal(easyOrdersPhone("۰۱۰۰۰۰۰۰۰۴۰"), "01000000040", "and Persian ones");
  const [rtlMark, ltrMark] = [String.fromCharCode(0x200f), String.fromCharCode(0x200e)];
  assert.equal(easyOrdersPhone(`${rtlMark}+20 (100) 000-00.40${ltrMark}`), "+20 (100) 000-00.40", "a direction mark goes; Easy Orders' own separators stay");
  assert.equal(easyOrdersPhone("01000000040"), "01000000040");
  assert.equal(easyOrdersPhone("12345"), null, "under 7 digits is refused");
  assert.equal(easyOrdersPhone("0100000004012345"), null, "over 15 digits is refused");
  assert.equal(easyOrdersPhone("نفس الرقم"), null, "words are not a phone");
  assert.equal(easyOrdersPhone("010/0000040"), null, "a separator Easy Orders does not take is refused");
  assert.equal(easyOrdersPhone(null), null);
  const arabicAlt = replacementOrderBody({ ...ok, phone_alt: "٠١٢٢٤٦١٩٧٠٨" }, { boxes: 3, price: 660 });
  assert.equal(arabicAlt.phone_alt, "01224619708", "🔴 the second phone is sent in 0–9, never as the buyer typed it");
  assert.equal(arabicAlt.phone, "01000000040");
  assert.equal("phone_alt" in replacementOrderBody({ ...ok, phone_alt: "مفيش" }, { boxes: 3, price: 660 }), false, "a second phone Easy Orders would refuse is left off, so the order is still made");
  assert.equal(replacementOrderBody({ ...ok, phone: "٠١٠٠٠٠٠٠٠٤٠" }, { boxes: 3, price: 660 }).phone, "01000000040", "the main phone too");
  assert.match(replacementBlocker({ ...ok, phone: "رقم غلط" }) ?? "", /phone is not one Easy Orders accepts/, "a main phone Easy Orders would refuse keeps its order, with the reason — never six refused creates");

  // ── 🔴 Never backwards ──
  assert.equal(statusWriteAllowed("confirmed", "pending"), true);
  assert.equal(statusWriteAllowed("confirmed", " Pending "), true, "Easy Orders' word, whatever its case");
  for (const moved of ["confirmed", "processing", "shipped", "in_delivery", "delivered", "returned", "canceled", null]) {
    assert.equal(statusWriteAllowed("confirmed", moved), false, `confirmed is never written over "${moved}"`);
  }
  assert.equal(statusWriteAllowed("canceled", "pending"), true);
  assert.equal(statusWriteAllowed("canceled", "confirmed"), true, "a cancel may undo a confirm the agency has not acted on");
  for (const moved of ["processing", "shipped", "in_delivery", "delivered", "returned"]) {
    assert.equal(statusWriteAllowed("canceled", moved), false, `a cancel never pulls back an order already "${moved}"`);
  }

  // ── The writer: a confirm on a pending order ──
  {
    const { calls, deps, localStatus, saved } = fakes({ chats: [chat(1)] });
    const result = await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.deepEqual(result, { calls: 3, chats: 1, ran: true, stoppedBy: "done", written: 2 });
    assert.deepEqual(calls.map((call) => call.kind), ["fetch", "status", "note"], "a fresh read first, then the status, then the note");
    assert.equal(calls[1]!.value, "confirmed");
    assert.equal(calls[1]!.order, "eo-1", "the status call takes the order's id, never its short number");
    assert.equal(calls[2]!.value, EASY_ORDERS_NOTES.confirmed);
    assert.deepEqual(saved.get("chat-1")?.done, ["status:confirmed", "note:confirmed"]);
    assert.equal(saved.get("chat-1")?.state, "sent");
    assert.equal(localStatus.get("eo-1"), "confirmed", "Phoenix's own copy reads the new status at once, for the export");
  }

  // ── 🔴 The agency already moved the order on: the status is left alone, the note still goes ──
  {
    const { calls, deps, localStatus, saved } = fakes({ chats: [chat(2, { buyer_decision: "cancel", order_status: "pending" })], statuses: { 25402: "in_delivery" } });
    await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.deepEqual(calls.map((call) => call.kind), ["fetch", "note"], "no status call on an order already in delivery");
    assert.equal(calls[1]!.value, EASY_ORDERS_NOTES.cancel, "the team is told the buyer asked to cancel");
    assert.deepEqual(saved.get("chat-2")?.done, ["status:canceled", "note:cancel"], "the status is settled, never tried again");
    assert.equal(localStatus.get("eo-2"), "in_delivery", "Phoenix's copy takes the store's fresh word");
  }

  // ── 401/403: the key may not update yet. The run stops, the chat waits for the key, nothing counts as a refusal ──
  {
    const { calls, deps, saved } = fakes({ chats: [chat(3), chat(4)], statusResult: () => ({ kind: "no-permission", message: "missing scope orders:update", status: 403 }) });
    const result = await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.equal(result.ran && result.stoppedBy, "no-permission");
    assert.equal(calls.filter((call) => call.kind === "fetch").length, 1, "the second chat is not even read: the key cannot write");
    const record = saved.get("chat-3")!;
    assert.equal(record.state, "no_permission");
    assert.equal(record.tries, 0, "a missing permission is never counted towards giving up");
    assert.match(record.last_error ?? "", /403/);
    assert.equal(easyOrdersSentLabel({ ...chat(3), answers: { easy_orders: record } }, NOW), "Waiting for the Easy Orders key");
  }

  // ── 429: the run ends where it stands ──
  {
    const { calls, deps, saved } = fakes({ chats: [chat(5), chat(6)], noteResult: () => ({ kind: "rate-limited" }) });
    const result = await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.equal(result.ran && result.stoppedBy, "rate-limited");
    assert.equal(calls.filter((call) => call.kind === "fetch").length, 1, "no other chat is started");
    assert.deepEqual(saved.get("chat-5")?.done, ["status:confirmed"], "what went through is recorded");
    assert.equal(saved.get("chat-5")?.state, "waiting");
    const atFetch = fakes({ chats: [chat(7)], fetchResult: () => ({ kind: "rate-limited" }) });
    const atFetchResult = await writeSatoslimChatsToEasyOrders(NOW, atFetch.deps);
    assert.equal(atFetchResult.ran && atFetchResult.stoppedBy, "rate-limited", "a read refused for the rate ends the run too");
    assert.equal(atFetch.saved.size, 0, "a read refused for the rate is no write and no record");
  }

  // ── A refusal is tried again, at most EASY_ORDERS_MAX_TRIES runs, then given up with Easy Orders' own words ──
  {
    let answers: Record<string, unknown> = {};
    for (let run = 1; run <= EASY_ORDERS_MAX_TRIES; run += 1) {
      const { deps, saved } = fakes({ chats: [chat(8, { answers })], statusResult: () => ({ kind: "failed", message: "invalid status transition", status: 422 }) });
      await writeSatoslimChatsToEasyOrders(NOW, deps);
      const record = saved.get("chat-8")!;
      assert.equal(record.tries, run, `run ${run} is counted`);
      assert.equal(record.state, run < EASY_ORDERS_MAX_TRIES ? "waiting" : "refused");
      answers = { easy_orders: record };
    }
    const record = readEasyOrdersRecord(answers);
    assert.deepEqual(record.gave_up, ["status:confirmed", "note:confirmed"], `after ${EASY_ORDERS_MAX_TRIES} refusals the writes are given up`);
    assert.equal(easyOrdersSentLabel({ ...chat(8), answers }, NOW), "Refused: Easy Orders answered 422: invalid status transition");
    assert.equal(pendingEasyOrdersWrites({ answers, buyer_decision: "confirmed" }).length, 0, "and never tried again");
    const { calls, deps } = fakes({ chats: [chat(8, { answers })] });
    await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.equal(calls.length, 0, "a given-up chat costs no call");
  }

  // ── The run's budget: at most three chats, at most twelve calls ──
  {
    const many = Array.from({ length: 6 }, (_, index) => chat(10 + index));
    const { calls, deps } = fakes({ chats: many });
    const result = await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.equal(result.ran && result.chats, EASY_ORDERS_CHATS_PER_RUN);
    assert.equal(result.ran && result.stoppedBy, "budget");
    assert.ok(calls.length <= EASY_ORDERS_WRITE_CALLS_PER_RUN, "the writes stay inside their share of Easy Orders' 40 a minute");
    assert.equal(result.ran && result.calls, calls.length, "every call is counted, so the reads get the rest");
  }

  // ── A note needs the order's store ──
  {
    const { calls, deps, saved } = fakes({ chats: [chat(20, { buyer_decision: "change" })], storeId: null });
    await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.deepEqual(calls.map((call) => call.kind), ["fetch"], "no note without a store");
    assert.match(saved.get("chat-20")?.last_error ?? "", /no store/);
  }

  // ── The gates: production, a key, the bot's switch ──
  assert.deepEqual(await writeSatoslimChatsToEasyOrders(NOW, fakes({ chats: [chat(30)], production: false }).deps), { ran: false, reason: "not-production" });
  assert.deepEqual(await writeSatoslimChatsToEasyOrders(NOW, fakes({ chats: [chat(30)], key: null }).deps), { ran: false, reason: "no-key" });
  assert.deepEqual(await writeSatoslimChatsToEasyOrders(NOW, fakes({ chats: [chat(30)], enabled: false }).deps), { ran: false, reason: "switched-off" });

  // ── "Sent to Easy Orders", in one phrase ──
  assert.equal(easyOrdersSentLabel({ answers: {}, buyer_decision: null, template_sent_at: SENT_AT }, NOW), "", "nothing owed, an empty cell");
  assert.equal(easyOrdersSentLabel({ answers: {}, buyer_decision: "confirmed", template_sent_at: SENT_AT }, NOW), "Waiting");
  assert.equal(easyOrdersSentLabel({ answers: { easy_orders: { done: ["status:confirmed", "note:confirmed"] } }, buyer_decision: "confirmed", template_sent_at: SENT_AT }, NOW), "Sent");
  assert.equal(easyOrdersSentLabel({ answers: {}, buyer_decision: "confirmed", template_sent_at: "2026-11-20T10:00:00Z" }, NOW), "Not sent", "a chat older than the window is never written");

  // ── 🔴 THE REPLACEMENT (his own test, 8 Dec 2026: one box ordered, the 3-box offer picked, Easy Orders unchanged) ──
  {
    const picked = pickedChat(40, 3, 660);
    const { calls, created, deps, localStatus, saved, saves } = fakes({ chats: [picked], orders: { 25440: ONE_BOX } });
    const result = await writeSatoslimChatsToEasyOrders(NOW, deps);
    assert.deepEqual(calls.map((call) => call.kind), ["fetch", "create", "status", "note", "status"], "a fresh read, the new order, the old one cancelled, noted, then the new one confirmed");
    assert.deepEqual(calls[2], { kind: "status", order: "eo-40", value: "canceled" }, "🔴 the old order is cancelled BEFORE the new one is confirmed");
    assert.equal(calls[3]!.order, "eo-40");
    assert.equal(calls[3]!.value, EASY_ORDERS_NOTES.replaced(25500, 3, 660), "the old order's note names the new number");
    assert.equal(calls[3]!.value, "الطلب ده اتلغى واتعمل بداله الطلب رقم 25500: العميل اختار على واتساب 3 علب بـ 660 جنيه (رسالة ساتوسليم الآلية من فينكس).");
    assert.deepEqual(calls[4], { kind: "status", order: "new-1", value: "confirmed" }, "the new order is confirmed, as the buyer confirmed");
    const body = created[0]!;
    assert.deepEqual(body.products, [{ price: 220, product_id: "prod-satoslim", quantity: 3 }], "the offer's boxes at one box's share of the offer's price");
    assert.equal(body.shipping_cost, 75, "the old order's shipping");
    assert.equal(body.total_cost, 735, "the offer's price plus shipping");
    assert.equal(body.payment_method, "cod");
    assert.deepEqual([body.full_name, body.phone, body.address, body.government, body.utm_source], ["عميل تجربة", "01000000040", "١٢ شارع التجربة", "القاهرة - مدينة نصر", "fb"], "the same buyer, address and source");
    assert.equal(body.note, `${EASY_ORDERS_NOTES.replacement(25440, 3, 660)}\nملاحظة العميل على الطلب الأصلي: اتصل قبل ما تيجي`, "its note names the old order and keeps the buyer's own note");
    assert.deepEqual(body.metadata, { phoenix: { reason: "satoslim_whatsapp_offer", replaces_order: 25440 }, tracking: { referrer: "https://facebook.com/" } });
    assert.equal(body.ref, "phoenix-satoslim-25440-3");
    assert.ok(saves[0]?.replacing && !saves[0].replacement, "🔴 the attempt is saved BEFORE the create, so a lost answer is never created twice");
    assert.equal(saves[0]?.replacing?.at, NOW.toISOString());
    assert.equal(saves[0]?.replacing?.phone, "+201000000040", "🔴 the number the new order is made with is kept, so the greeter and a lost answer find it");
    const record = saved.get("chat-40")!;
    assert.equal(record.state, "sent");
    assert.equal(record.settled_boxes, 3);
    assert.equal(record.replacing, null);
    assert.deepEqual(record.replacement && { ...record.replacement, at: "" }, { at: "", boxes: 3, confirmed: true, old_canceled: true, old_noted: true, order_id: "new-1", order_number: 25500, phone: "+201000000040", price: 660, replaces_id: "eo-40", replaces_number: 25440, undone: false });
    assert.equal(localStatus.get("eo-40"), "canceled", "Phoenix's copy of the old order reads cancelled");
    assert.equal(localStatus.get("new-1"), "confirmed");
    assert.deepEqual(result, { calls: 5, chats: 1, ran: true, stoppedBy: "done", written: 4 });
    const answers = { ...picked.answers, easy_orders: record };
    assert.equal(easyOrdersSentLabel({ ...picked, answers }, NOW), "Sent · replaced by order 25500");
    assert.equal(pendingEasyOrdersWrites({ answers, buyer_decision: "confirmed" }).length, 0);
    const again = fakes({ chats: [{ ...picked, answers }] });
    await writeSatoslimChatsToEasyOrders(NOW, again.deps);
    assert.equal(again.calls.length, 0, "a finished replacement costs no call");
    // A later, different offer replaces the replacement: the live order is now 25500.
    const repicked = fakes({ chats: [{ ...picked, answers: { ...answers, offer_choice: { boxes: 5, price: 990 } } }], createResult: () => ({ id: "new-2", kind: "created", orderNumber: 25501 }), orders: { 25500: { ...withBoxes(3, 220), id: "new-1" } } });
    await writeSatoslimChatsToEasyOrders(NOW, repicked.deps);
    assert.deepEqual(repicked.calls.slice(0, 3).map((call) => [call.kind, call.order]), [["fetch", 25500], ["create", "phoenix-satoslim-25500-5"], ["status", "new-1"]], "the 3-box replacement is read, replaced and cancelled");
    assert.equal(repicked.saved.get("chat-40")?.replacement?.order_number, 25501);
  }

  // ── A new chat: the replacement first, then the notes land on the NEW order ──
  {
    const fresh = chat(41, { answers: { offer_choice: { boxes: 5, price: 990 } } });
    const { calls, created, saved } = await (async () => {
      const f = fakes({ chats: [fresh], orders: { 25441: { ...ONE_BOX, status: "pending" } } });
      await writeSatoslimChatsToEasyOrders(NOW, f.deps);
      return f;
    })();
    assert.deepEqual(calls.map((call) => `${call.kind}:${call.order}`), ["fetch:25441", "create:phoenix-satoslim-25441-5", "status:eo-41", "note:eo-41", "status:new-1", "note:new-1"], "the confirm's note lands on the order that will ship");
    assert.equal(calls[5]!.value, EASY_ORDERS_NOTES.confirmed);
    assert.deepEqual(created[0]!.products, [{ price: 198, product_id: "prod-satoslim", quantity: 5 }]);
    assert.equal(created[0]!.total_cost, 1065);
    assert.deepEqual(saved.get("chat-41")?.done, ["note:offer:5", "status:confirmed", "note:confirmed"], "the offer's note is the new order's own note; the status was already so");
  }

  // ── A buyer who asked to change (25461's shape: 5 boxes ordered, 2 picked): replaced, left pending for the team ──
  {
    const change = chat(42, { answers: { easy_orders: { done: ["note:change", "note:offer:2"] }, offer_choice: { boxes: 2, price: 495 } }, buyer_decision: "change" });
    const { calls, created, saved } = fakes({ chats: [change], orders: { 25442: { ...withBoxes(5, 198), status: "pending" } } });
    await writeSatoslimChatsToEasyOrders(NOW, saved ? fakes({ chats: [] }).deps : fakes({ chats: [] }).deps);
    const f = fakes({ chats: [change], orders: { 25442: { ...withBoxes(5, 198), status: "pending" } } });
    await writeSatoslimChatsToEasyOrders(NOW, f.deps);
    assert.deepEqual(f.calls.map((call) => call.kind), ["fetch", "create", "status", "note"], "no confirm: the buyer did not confirm");
    assert.deepEqual(f.created[0]!.products, [{ price: 247.5, product_id: "prod-satoslim", quantity: 2 }], "two boxes at 247.5, the store's own price for two");
    assert.equal(f.created[0]!.total_cost, 570);
    const record = f.saved.get("chat-42")!;
    assert.equal(record.replacement?.confirmed, false);
    assert.equal(record.settled_boxes, 2);
    assert.equal(record.state, "sent");
    void calls;
    void created;
  }

  // ── The boxes already match (25473: one box picked on a one-box order), or the order may not be replaced ──
  {
    const same = fakes({ chats: [pickedChat(43, 1, 330)], orders: { 25443: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(NOW, same.deps);
    assert.deepEqual(same.calls.map((call) => call.kind), ["fetch"], "nothing to replace: one read, no write");
    assert.equal(same.saved.get("chat-43")?.settled_boxes, 1);
    assert.equal(easyOrdersSentLabel({ ...pickedChat(43, 1, 330), answers: { ...pickedChat(43, 1, 330).answers, easy_orders: same.saved.get("chat-43") } }, NOW), "Sent");
    const moved = fakes({ chats: [pickedChat(44, 3, 660)], orders: { 25444: { ...ONE_BOX, status: "in_delivery" } } });
    await writeSatoslimChatsToEasyOrders(NOW, moved.deps);
    assert.deepEqual(moved.calls.map((call) => call.kind), ["fetch"], "🔴 an order the agency moved on is never replaced");
    const kept = moved.saved.get("chat-44")!;
    assert.match(kept.kept ?? "", /moved the order on \(in_delivery\)/);
    assert.equal(easyOrdersSentLabel({ ...pickedChat(44, 3, 660), answers: { ...pickedChat(44, 3, 660).answers, easy_orders: kept } }, NOW), "Sent · boxes kept: The agency had already moved the order on (in_delivery).");
  }

  // ── 🔴 A create whose answer was lost: looked for, never sent again blind ──
  {
    const picked = pickedChat(45, 3, 660);
    const first = fakes({ chats: [picked], createResult: () => ({ kind: "unknown", message: "TimeoutError", status: 0 }), orders: { 25445: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(NOW, first.deps);
    assert.deepEqual(first.calls.map((call) => call.kind), ["fetch", "create"], "nothing is cancelled while the new order is unsure");
    const waiting = first.saved.get("chat-45")!;
    assert.equal(waiting.replacing?.boxes, 3, "the attempt stays on the record");
    assert.equal(waiting.state, "waiting");
    assert.equal(waiting.tries, 0, "a lost answer is not a refusal");
    let answers: Record<string, unknown> = { ...picked.answers, easy_orders: waiting };
    const soon = fakes({ chats: [{ ...picked, answers }], orders: { 25445: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(later(5), soon.deps);
    assert.deepEqual(soon.calls.map((call) => call.kind), ["fetch"], "inside the window and not found: no second create");
    // Chat 45 is on 201000000045, but its order now reads 01000000040: the agency changed the phone after the chat
    // (25477 on 8 Dec 2026). The new order carries the order's phone, so that is the number it is looked for by.
    assert.deepEqual(soon.lookups[0], { afterOrderNumber: 25445, phone: "+201000000040", since: new Date(NOW.getTime() - 2 * 60 * 1000).toISOString(), units: 3 }, "looked for by the number the order was sent with, the boxes, and the time it was sent");
    const found = fakes({ chats: [{ ...picked, answers }], found: () => ({ id: "new-9", orderNumber: 25600 }), orders: { 25445: ONE_BOX, 25600: { ...withBoxes(3, 220), id: "new-9", status: "pending" } } });
    await writeSatoslimChatsToEasyOrders(later(6), found.deps);
    assert.deepEqual(found.calls.map((call) => `${call.kind}:${call.order}`), ["fetch:25445", "status:eo-45", "note:eo-45", "fetch:25600", "status:new-9"], "found: adopted, the old one cancelled, the new one read before it is confirmed");
    assert.equal(found.saved.get("chat-45")?.replacement?.order_number, 25600);
    const gone = fakes({ chats: [{ ...picked, answers }], orders: { 25445: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(new Date(NOW.getTime() + EASY_ORDERS_LOST_CREATE_MS + 60_000), gone.deps);
    assert.deepEqual(gone.calls.map((call) => call.kind), ["fetch", "create", "status", "note", "status"], "never found after the window: the order was never made, so it is made now");
    answers = {};
  }

  // ── A failed save sends no create at all ──
  {
    const { calls, saves } = await (async () => {
      const f = fakes({ chats: [pickedChat(46, 3, 660)], orders: { 25446: ONE_BOX }, saveResult: (n) => n > 1 });
      await writeSatoslimChatsToEasyOrders(NOW, f.deps);
      return f;
    })();
    assert.deepEqual(calls.map((call) => call.kind), ["fetch"], "🔴 no record of the attempt, no create");
    assert.match(saves[saves.length - 1]?.last_error ?? "", /could not save the chat/);
    assert.equal(saves[saves.length - 1]?.replacing, null);
  }

  // ── 401/403 on a create: that chat waits for the key; the run goes on ──
  {
    const f = fakes({ chats: [pickedChat(47, 3, 660), chat(48)], createResult: () => ({ kind: "no-permission", message: "permission denied", status: 403 }), orders: { 25447: ONE_BOX } });
    const result = await writeSatoslimChatsToEasyOrders(NOW, f.deps);
    assert.equal(result.ran && result.stoppedBy, "done", "a key that may not create stops no other chat");
    assert.deepEqual(f.saved.get("chat-48")?.done, ["status:confirmed", "note:confirmed"], "the next chat's status and note still go");
    const record = f.saved.get("chat-47")!;
    assert.equal(record.state, "no_permission");
    assert.equal(record.tries, 0, "never counted towards giving up");
    assert.equal(record.replacing, null, "nothing was made");
    assert.equal(easyOrdersSentLabel({ ...pickedChat(47, 3, 660), answers: { ...pickedChat(47, 3, 660).answers, easy_orders: record } }, NOW), "Waiting for the Easy Orders key");
    const answers = { ...pickedChat(47, 3, 660).answers, easy_orders: record };
    const soon = fakes({ chats: [pickedChat(47, 3, 660, { answers })], orders: { 25447: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(later(5), soon.deps);
    assert.equal(soon.calls.length, 0, "asked again only after EASY_ORDERS_CREATE_RETRY_MS");
    const after = fakes({ chats: [pickedChat(47, 3, 660, { answers })], orders: { 25447: ONE_BOX } });
    await writeSatoslimChatsToEasyOrders(new Date(NOW.getTime() + EASY_ORDERS_CREATE_RETRY_MS + 60_000), after.deps);
    assert.deepEqual(after.calls.map((call) => call.kind), ["fetch", "create", "status", "note", "status"], "once the key may create, the replacement is made");
  }

  // ── The old order's cancel refused: the new one is NOT confirmed, no status lands on it ──
  {
    const fresh = chat(49, { answers: { offer_choice: { boxes: 3, price: 660 } } });
    const f = fakes({ chats: [fresh], orders: { 25449: { ...ONE_BOX, status: "pending" } }, statusResult: (orderId) => (orderId === "eo-49" ? { kind: "failed", message: "invalid status transition", status: 422 } : { kind: "done" }) });
    await writeSatoslimChatsToEasyOrders(NOW, f.deps);
    assert.deepEqual(f.calls.map((call) => `${call.kind}:${call.order}`), ["fetch:25449", "create:phoenix-satoslim-25449-3", "status:eo-49"], "🔴 never two confirmed orders side by side");
    const record = f.saved.get("chat-49")!;
    assert.equal(record.replacement?.old_canceled, false);
    assert.equal(record.tries, 1);
    assert.equal(record.state, "waiting");
    // Next run: the live order is the new one; the old one is read again before it is cancelled.
    const next = fakes({ chats: [{ ...fresh, answers: { ...fresh.answers, easy_orders: record } }], orders: { 25449: { ...ONE_BOX, status: "pending" }, 25500: { ...withBoxes(3, 220), id: "new-1", status: "pending" } } });
    await writeSatoslimChatsToEasyOrders(NOW, next.deps);
    assert.deepEqual(next.calls.map((call) => `${call.kind}:${call.order}`), ["fetch:25500", "fetch:25449", "status:eo-49", "note:eo-49", "status:new-1", "note:new-1"]);
    assert.equal(next.saved.get("chat-49")?.state, "sent");
  }

  // ── 🔴 The agency moved the old order on before it could be cancelled: the replacement is cancelled instead ──
  {
    const half = { boxes: 3, confirmed: false, old_canceled: false, old_noted: false, order_id: "new-1", order_number: 25500, price: 660, replaces_id: "eo-50", replaces_number: 25450, undone: false, at: NOW.toISOString() };
    const picked = pickedChat(50, 3, 660);
    const answers = { ...picked.answers, easy_orders: { ...(picked.answers?.easy_orders as object), replacement: half } };
    const f = fakes({ chats: [{ ...picked, answers }], orders: { 25450: { ...ONE_BOX, status: "in_delivery" }, 25500: { ...withBoxes(3, 220), id: "new-1", status: "pending" } } });
    await writeSatoslimChatsToEasyOrders(NOW, f.deps);
    assert.deepEqual(f.calls.map((call) => `${call.kind}:${call.order}:${call.value ?? ""}`), ["fetch:25500:", "fetch:25450:", "status:new-1:canceled", `note:new-1:${EASY_ORDERS_NOTES.undone(25450)}`]);
    const record = f.saved.get("chat-50")!;
    assert.equal(record.replacement?.undone, true);
    assert.equal(record.state, "sent");
    assert.equal(easyOrdersSentLabel({ ...picked, answers: { ...picked.answers, easy_orders: record } }, NOW), "Sent · boxes kept: The agency moved order 25450 on before it could be cancelled, so Phoenix cancelled its replacement 25500.");
  }

  // ── The budget: a replacement is weighed at five calls ──
  {
    const four = [pickedChat(51, 3, 660), pickedChat(52, 2, 495), pickedChat(53, 5, 990), pickedChat(54, 2, 495)];
    const f = fakes({ chats: four, orders: { 25451: ONE_BOX, 25452: ONE_BOX, 25453: ONE_BOX, 25454: ONE_BOX } });
    const result = await writeSatoslimChatsToEasyOrders(NOW, f.deps);
    assert.equal(f.calls.filter((call) => call.kind === "create").length, 2, "two replacements a run");
    assert.ok(f.calls.length <= EASY_ORDERS_WRITE_CALLS_PER_RUN);
    assert.equal(result.ran && result.stoppedBy, "budget");
  }

  // ── 🔴 THE BOT NEVER GREETS ITS OWN REPLACEMENT ──
  {
    const madeChat = { answers: { easy_orders: { replacement: { at: NOW.toISOString(), boxes: 3, order_id: "new-1", order_number: 25500, price: 660, replaces_id: "eo-40", replaces_number: 25440 } } } };
    assert.equal(isPhoenixReplacementOrder({ easy_orders_id: "new-1", ordered_at: NOW.toISOString() }, [madeChat]), true, "the order a chat records as its replacement");
    assert.equal(isPhoenixReplacementOrder({ easy_orders_id: "other", ordered_at: NOW.toISOString() }, [madeChat]), false, "any other order of that buyer is greeted as ever");
    const inFlight = { answers: { easy_orders: { replacing: { at: NOW.toISOString(), boxes: 3, price: 660, replaces_id: "eo-40", replaces_number: 25440 } } } };
    assert.equal(isPhoenixReplacementOrder({ easy_orders_id: "maybe", ordered_at: later(1).toISOString() }, [inFlight]), true, "an order placed while a create is unanswered may be it");
    assert.equal(isPhoenixReplacementOrder({ easy_orders_id: "before", ordered_at: later(-30).toISOString() }, [inFlight]), false);
    assert.equal(isPhoenixReplacementOrder({ easy_orders_id: "x", ordered_at: NOW.toISOString() }, [{ answers: null }, { answers: {} }]), false);
    // 🔴 25477 → 25486 (8 Dec 2026): the agency had changed the buyer's phone, so the replacement came in on a number
    // with no chat. A chat from ANOTHER number still claims its recorded replacement by the order's id …
    assert.equal(isPhoenixReplacementOrder({ customer_phone: "01000000099", easy_orders_id: "new-1", ordered_at: NOW.toISOString() }, [{ ...madeChat, otherNumber: true }]), true, "a recorded replacement matches whatever the number");
    // … and a create in flight claims an order on the number it was SENT with, and only that one.
    const sentWith = { answers: { easy_orders: { replacing: { ...inFlight.answers.easy_orders.replacing, phone: "+201000000099" } } }, otherNumber: true };
    assert.equal(isPhoenixReplacementOrder({ customer_phone: "01000000099", easy_orders_id: "maybe", ordered_at: later(1).toISOString() }, [sentWith]), true, "an order on the number the create was sent with may be it");
    assert.equal(isPhoenixReplacementOrder({ customer_phone: "01000000098", easy_orders_id: "maybe", ordered_at: later(1).toISOString() }, [sentWith]), false, "an order on any other number is a real buyer's and is greeted");
    assert.equal(isPhoenixReplacementOrder({ customer_phone: "01000000099", easy_orders_id: "maybe", ordered_at: later(1).toISOString() }, [{ ...inFlight, otherNumber: true }]), false, "an old record with no number kept claims nothing on another number's order");

    const greet = async (orders: Parameters<typeof startSatoslimConfirmations>[0], chats: { ofNumber: (waId: string) => Array<{ answers: unknown }>; anywhere: Array<{ answers: unknown }> }) => {
      const claims: Array<{ easyOrdersId: string; status: string; failure?: string | null }> = [];
      const sends: string[] = [];
      const result = await startSatoslimConfirmations(orders, {
        deps: {
          claim: async (input) => {
            claims.push(input);
            return `claim-${claims.length}`;
          },
          claimsToNumber: async (waId) => chats.ofNumber(waId).map((chat) => ({ answers: chat.answers as SatoslimChatForEasyOrders["answers"], created_at: SENT_AT, status: "done" })),
          line: () => ({ businessAccountId: "waba", phoneNumberId: "line" }),
          now: () => NOW,
          production: () => true,
          replacementClaims: async () => chats.anywhere.map((chat) => ({ answers: chat.answers as SatoslimChatForEasyOrders["answers"] })),
          send: async (input) => {
            sends.push(input.toWaId);
            return { ok: true, wamid: null };
          },
          settings: async () => settingsFromRow({ enabled: true }),
          templateStatus: async () => "approved",
          token: () => "token",
          update: async () => undefined,
        },
      });
      return { claims, result, sends };
    };
    const { claims, result, sends } = await greet(
      [
        { customer_first_name: "سارة", customer_phone: "+201000000040", easy_orders_id: "new-1", order_number: 25500, ordered_at: NOW.toISOString(), total_value: 735, units: 3 },
        { customer_first_name: "منى", customer_phone: "+201000000041", easy_orders_id: "eo-41", order_number: 25441, ordered_at: NOW.toISOString(), total_value: 405, units: 1 },
      ],
      { anywhere: [], ofNumber: (waId) => (waId === "201000000040" ? [madeChat] : []) },
    );
    assert.deepEqual(sends, ["201000000041"], "🔴 the replacement's buyer is not greeted again; the other buyer is");
    assert.equal(claims[0]?.easyOrdersId, "new-1");
    assert.equal(claims[0]?.status, "skipped", "claimed as skipped, so no later run greets it either");
    assert.match(claims[0]?.failure ?? "", /in place of an earlier one/);
    assert.equal(result.skipped, 1);
    assert.equal(result.sent, 1);

    const moved = await greet(
      [
        { customer_first_name: "سارة", customer_phone: "+201000000099", easy_orders_id: "new-1", order_number: 25500, ordered_at: NOW.toISOString(), total_value: 735, units: 3 },
        { customer_first_name: "منى", customer_phone: "+201000000041", easy_orders_id: "eo-41", order_number: 25441, ordered_at: NOW.toISOString(), total_value: 405, units: 1 },
      ],
      { anywhere: [madeChat], ofNumber: () => [] },
    );
    assert.deepEqual(moved.sends, ["201000000041"], "🔴 a replacement on a number with no chat of its own is still Phoenix's: never greeted (25486, 8 Dec 2026)");
    assert.equal(moved.claims[0]?.easyOrdersId, "new-1");
    assert.equal(moved.claims[0]?.status, "skipped");
  }

  // ── The two calls, on the wire: the status body is {status}; a note is PRIVATE ──
  const realFetch = globalThis.fetch;
  const seen: Array<{ url: string; method: string; body: Record<string, unknown>; key: string | null }> = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    seen.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get("Api-Key"), method: String(init.method), url: String(url) });
    return new Response(seen.length === 3 ? "forbidden" : "{}", { status: seen.length === 3 ? 403 : 200 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await setOrderStatus("k", "uuid-1", "confirmed"), { kind: "done" });
    assert.deepEqual(await addOrderNote("k", { note: "ملاحظة", orderId: "uuid-1", storeId: "store-1" }), { kind: "done" });
    assert.deepEqual(await setOrderStatus("k", "uuid-2", "canceled"), { kind: "no-permission", message: "forbidden", status: 403 });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(seen[0], { body: { status: "confirmed" }, key: "k", method: "PATCH", url: "https://api.easy-orders.net/api/v1/external-apps/orders/uuid-1/status" });
  assert.deepEqual(seen[1], { body: { note: "ملاحظة", order_id: "uuid-1", store_id: "store-1", type: "private" }, key: "k", method: "POST", url: "https://api.easy-orders.net/api/v1/external-apps/order-notes" });

  // ── The create, on the wire: POST /orders, and only a sure answer is "created" ──
  const answers: Array<() => Response | Promise<Response>> = [
    () => new Response(JSON.stringify({ id: "new-uuid", order_number: 25500, status: "pending" }), { status: 201 }),
    () => new Response("permission denied", { status: 403 }),
    () => new Response('{"message":"product not found"}', { status: 422 }),
    () => new Response("bad gateway", { status: 502 }),
    () => new Response("{}", { status: 201 }),
    () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    },
    () => new Response("slow down", { status: 429 }),
    () => new Response(JSON.stringify({ id: "n2", order_number: "25501" }), { status: 201 }),
  ];
  const sent: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ body: JSON.parse(String(init.body)), method: String(init.method), url: String(url) });
    return answers[sent.length - 1]!();
  }) as typeof fetch;
  const order: NewEasyOrder = { address: "a", full_name: "n", payment_method: "cod", phone: "01000000000", products: [{ price: 220, product_id: "p", quantity: 3 }], shipping_cost: 75, total_cost: 735 };
  try {
    assert.deepEqual(await createOrder("k", order), { id: "new-uuid", kind: "created", orderNumber: 25500 });
    assert.deepEqual(await createOrder("k", order), { kind: "no-permission", message: "permission denied", status: 403 });
    assert.deepEqual(await createOrder("k", order), { kind: "refused", message: '{"message":"product not found"}', status: 422 }, "a 4xx: nothing was made");
    assert.equal((await createOrder("k", order)).kind, "unknown", "🔴 a 5xx may have made the order");
    assert.equal((await createOrder("k", order)).kind, "unknown", "🔴 a success without the new id is never taken as nothing made");
    assert.deepEqual(await createOrder("k", order), { kind: "unknown", message: "TimeoutError", status: 0 }, "🔴 no answer: the order may exist");
    assert.deepEqual(await createOrder("k", order), { kind: "rate-limited" });
    assert.deepEqual(await createOrder("k", order), { id: "n2", kind: "created", orderNumber: 25501 }, "an order number sent as text is still read");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.deepEqual(sent[0], { body: order, method: "POST", url: "https://api.easy-orders.net/api/v1/external-apps/orders" });

  // ── The sync runs the writes first and gives the reads what is left ──
  const route = readFileSync("app/api/cron/satoslim-orders-sync/route.ts", "utf8");
  assert.ok(route.indexOf("writeSatoslimChatsToEasyOrders()") < route.indexOf("runSatoslimOrdersSync(readsLeft)"), "the writes come before the reads");
  assert.ok(route.includes("SYNC_READS_PER_RUN - (easyOrders?.ran ? easyOrders.calls : 0)"), "the reads get what the writes left of the run's budget");
}
