// A Satoslim buyer WhatsApp cannot reach gets a private Easy Orders note for the agency (owner, 19 Dec 2026: "write an
// Easy Orders note when WhatsApp can't reach a Satoslim buyer"). Only the buyer's NUMBER earns the note: Meta's
// "Message Undeliverable", or an order with no usable mobile. Phoenix's own trouble (a payment outage, a passing Meta
// error, a late order, the daily cap, a replacement) never does, because Phoenix fixes that and resends.
// Pure code, plus the store's read against the shared in-memory PostgREST. No network, no send.

import assert from "node:assert/strict";

import { SATOSLIM_UNDELIVERABLE_REASON, SATOSLIM_UNDELIVERED_PREFIX, undeliveredReason } from "../src/lib/satoslim-orders/whatsapp/delivery-shape.ts";
import { EASY_ORDERS_NOTES, owedToEasyOrders, unreachableOnWhatsApp } from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
import { SATOSLIM_SKIP_WORDS } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { satoslimChatsForEasyOrders } from "../src/lib/satoslim-orders/whatsapp/store.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

const UNDELIVERABLE = `${SATOSLIM_UNDELIVERED_PREFIX}: ${undeliveredReason("(#131026) Message Undeliverable.")}`;

function chat(status: string, failure: string | null, buyer_decision: string | null = null) {
  return { answers: {}, buyer_decision, failure, status };
}

function unreachableNotes(input: ReturnType<typeof chat>): string[] {
  return owedToEasyOrders(input).flatMap((write) => (write.key === "note:unreachable" && write.kind === "note" ? [write.note] : []));
}

export async function runSatoslimUnreachableNoteTests() {
  // ── 1. Which chats are a buyer WhatsApp cannot reach ──
  assert.equal(UNDELIVERABLE, `${SATOSLIM_UNDELIVERED_PREFIX}: ${SATOSLIM_UNDELIVERABLE_REASON}`, "Meta's Undeliverable reads as the one shared reason");
  assert.equal(unreachableOnWhatsApp(chat("failed", UNDELIVERABLE)), "undeliverable", "🔴 Meta could not deliver to the number");
  assert.equal(unreachableOnWhatsApp(chat("skipped", SATOSLIM_SKIP_WORDS.no_phone)), "no_phone", "🔴 the order has no usable mobile");
  const notOurs: Array<[string, string | null]> = [
    ["failed", `${SATOSLIM_UNDELIVERED_PREFIX}: ${undeliveredReason("Message failed to send because no payment method is set up for your WhatsApp Business account.")}`],
    ["failed", `${SATOSLIM_UNDELIVERED_PREFIX}: ${undeliveredReason("Payment method could not be charged.")}`],
    ["failed", "Something went wrong"],
    ["failed", null],
    ["skipped", SATOSLIM_SKIP_WORDS.too_old],
    ["skipped", SATOSLIM_SKIP_WORDS.daily_cap],
    ["skipped", SATOSLIM_SKIP_WORDS.replacement],
    // A chat that later reached the buyer (a resend) keeps no note, whatever its old failure says.
    ["sent", UNDELIVERABLE],
    ["delivered", UNDELIVERABLE],
    ["sent", SATOSLIM_SKIP_WORDS.no_phone],
  ];
  for (const [status, failure] of notOurs) {
    assert.equal(unreachableOnWhatsApp(chat(status, failure)), null, `no note for ${status} · ${failure ?? "no failure"}`);
  }

  // ── 2. What it owes Easy Orders ──
  assert.deepEqual(unreachableNotes(chat("failed", UNDELIVERABLE)), [EASY_ORDERS_NOTES.unreachable.undeliverable], "🔴 the undeliverable chat owes the agency its note");
  assert.deepEqual(unreachableNotes(chat("skipped", SATOSLIM_SKIP_WORDS.no_phone)), [EASY_ORDERS_NOTES.unreachable.no_phone], "🔴 the no-phone order owes the agency its note");
  assert.match(EASY_ORDERS_NOTES.unreachable.undeliverable, /بالتليفون/, "the note asks for a phone call");
  assert.match(EASY_ORDERS_NOTES.unreachable.no_phone, /بالتليفون/);
  assert.notEqual(EASY_ORDERS_NOTES.unreachable.undeliverable, EASY_ORDERS_NOTES.unreachable.no_phone, "the two cases say different things");
  const writes = owedToEasyOrders(chat("failed", UNDELIVERABLE));
  assert.deepEqual(writes.map((write) => write.kind), ["note"], "a note and nothing else: the status stays the agency's");
  for (const [status, failure] of notOurs) {
    assert.deepEqual(unreachableNotes(chat(status, failure)), [], `no note owed for ${status} · ${failure ?? "no failure"}`);
  }
  assert.deepEqual(unreachableNotes(chat("failed", UNDELIVERABLE, "confirm")), [], "a buyer who answered was reached: no note");
  assert.deepEqual(owedToEasyOrders(chat("failed", UNDELIVERABLE)), owedToEasyOrders(chat("failed", UNDELIVERABLE)), "the same chat owes the same key every run");

  // ── 3. The store reads the failed and skipped chats of the window too ──
  const now = new Date("2026-12-19T19:00:00.000Z");
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const row = (id: string, partial: Row): Row => ({
    answers: {},
    buyer_decision: null,
    created_at: hoursAgo(5),
    current_question_key: null,
    done_reply_sent_at: null,
    easy_orders_id: `eo-${id}`,
    failure: null,
    id,
    last_inbound_at: null,
    last_outbound_at: null,
    reminder_sent_at: null,
    status: "sent",
    team_answered_at: null,
    team_answered_by_hr_id: null,
    team_answered_through: null,
    template_sent_at: hoursAgo(5),
    wa_id: `2010000000${id.length}`,
    ...partial,
  });
  const conversations = [
    row("decided", { buyer_decision: "confirm", status: "decided" }),
    row("refused", { failure: UNDELIVERABLE, status: "failed" }),
    row("nophone", { failure: SATOSLIM_SKIP_WORDS.no_phone, status: "skipped", template_sent_at: null }),
    row("too-old-chat", { created_at: hoursAgo(24 * 8), failure: UNDELIVERABLE, status: "failed", template_sent_at: hoursAgo(24 * 8) }),
    // In both reads: the buyer decided, then a later send to him failed.
    row("decided-failed", { buyer_decision: "cancel", failure: "Something went wrong", status: "failed" }),
    row("silent", {}),
  ];
  const orders = conversations.map((conversation, index) => ({ easy_orders_id: conversation.easy_orders_id, order_number: 25800 + index, status: "pending" }));
  let read: Awaited<ReturnType<typeof satoslimChatsForEasyOrders>> = [];
  await withPostgrestStandIn({ tables: { satoslim_online_orders: orders, satoslim_whatsapp_conversations: conversations } }, async () => {
    read = await satoslimChatsForEasyOrders(now);
  });
  const ids = read.map((item) => item.id);
  assert.ok(ids.includes("refused"), "🔴 the undeliverable chat is read");
  assert.ok(ids.includes("nophone"), "🔴 the no-phone skip is read although it has no template time");
  assert.ok(ids.includes("decided"), "the decided chat is still read");
  assert.ok(ids.includes("decided-failed"), "a decided chat that later failed is read");
  assert.ok(!ids.includes("too-old-chat"), "a chat older than the window is not");
  assert.ok(!ids.includes("silent"), "a silent sent chat owes nothing and is not read");
  assert.equal(new Set(ids).size, ids.length, "no chat is read twice");
  assert.equal(read.find((item) => item.id === "refused")?.order_number, 25801, "its order's number comes with it");
}
