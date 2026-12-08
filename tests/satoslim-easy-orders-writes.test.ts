// Satoslim WhatsApp → Easy Orders (owner, 8 Dec 2026: "an offer picked on WhatsApp doesn't register in Easy Orders";
// his pick: "Note + confirm/cancel status"). What each chat owes the agency's store, the never-backwards rule on a
// status, and the writer run against fakes for Easy Orders and the database: no network, no database, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { addOrderNote, setOrderStatus, type EasyOrdersWriteResult, type FetchOrderResult } from "../src/lib/satoslim-orders/easy-orders-client.ts";
import type { EasyOrdersOrder } from "../src/lib/satoslim-orders/normalize.ts";
import {
  EASY_ORDERS_CHATS_PER_RUN,
  EASY_ORDERS_MAX_TRIES,
  EASY_ORDERS_NOTES,
  EASY_ORDERS_WRITE_CALLS_PER_RUN,
  easyOrdersSentLabel,
  owedToEasyOrders,
  pendingEasyOrdersWrites,
  readEasyOrdersRecord,
  statusWriteAllowed,
  type SatoslimEasyOrdersRecord,
} from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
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
    status: "done",
    template_sent_at: SENT_AT,
    wa_id: `2010000000${n}`,
    ...over,
  };
}

type Call = { kind: "fetch" | "status" | "note"; order: string | number; value?: string };

/** Easy Orders and the database, stood in. Each order reads `statuses[number]`; the answers are scripted per call kind. */
function fakes(input: {
  chats: SatoslimChatForEasyOrders[];
  statuses?: Record<number, string>;
  storeId?: string | null;
  fetchResult?: (orderNumber: number) => FetchOrderResult | null;
  statusResult?: () => EasyOrdersWriteResult;
  noteResult?: () => EasyOrdersWriteResult;
  enabled?: boolean;
  production?: boolean;
  key?: string | null;
}) {
  const calls: Call[] = [];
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
    enabled: async () => input.enabled ?? true,
    fetchOrder: async (_key, orderNumber) => {
      calls.push({ kind: "fetch", order: orderNumber });
      const scripted = input.fetchResult?.(orderNumber);
      if (scripted) return scripted;
      const order: EasyOrdersOrder = { created_at: SENT_AT, id: `uuid-${orderNumber}`, short_id: orderNumber, status: input.statuses?.[orderNumber] ?? "pending", store_id: input.storeId === undefined ? "store-1" : input.storeId };
      return { kind: "found", order };
    },
    production: () => input.production ?? true,
    saveRecord: async (row, record) => {
      saved.set(row.id, record);
      return true;
    },
    setLocalStatus: async (easyOrdersId, status) => {
      localStatus.set(easyOrdersId, status);
    },
    setStatus: async (_key, orderId, status) => {
      calls.push({ kind: "status", order: orderId, value: status });
      return input.statusResult ? input.statusResult() : { kind: "done" };
    },
  };
  return { calls, deps, localStatus, saved };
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
  assert.deepEqual(pendingEasyOrdersWrites({ ...once, answers: { ...once.answers, offer_choice: { boxes: 5, price: 990 } } }).map((write) => write.key), ["note:offer:5"], "only what is new");
  assert.deepEqual(readEasyOrdersRecord(null), { at: null, done: [], gave_up: [], last_error: null, state: null, tries: 0 });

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
    assert.equal(calls[1]!.order, "uuid-25401", "the status call takes the order's id, never its short number");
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

  // ── The sync runs the writes first and gives the reads what is left ──
  const route = readFileSync("app/api/cron/satoslim-orders-sync/route.ts", "utf8");
  assert.ok(route.indexOf("writeSatoslimChatsToEasyOrders()") < route.indexOf("runSatoslimOrdersSync(readsLeft)"), "the writes come before the reads");
  assert.ok(route.includes("SYNC_READS_PER_RUN - (easyOrders?.ran ? easyOrders.calls : 0)"), "the reads get what the writes left of the run's budget");
}
