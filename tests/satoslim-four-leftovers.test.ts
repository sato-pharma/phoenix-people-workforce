// The four Satoslim items PR 1347 left out of the 19 Dec 2026 audit (owner: "fix the four Satoslim items left out of
// 1347"): a refused reminder is flagged, a re-confirm after a cancel goes to a person (his pick, "Pass to the team"),
// the orders export dates a replacement on its buyer's day, and the 3-a-day cap holds under overlapping runs.
// Pure code, plus the start step with its dependencies stood in. No network, no database, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { countsInExportPeriod, replacementNumberOf, SATOSLIM_REPLACEMENT_LOOKAHEAD_DAYS } from "../src/lib/satoslim-orders/orders-workbook.ts";
import { chatStateMatches } from "../src/lib/satoslim-orders/whatsapp/chats-shape.ts";
import {
  matchUndeliveredReminders,
  refusalsToAlert,
  reminderUndeliveredFailure,
  SATOSLIM_REMINDER_REFUSED_TITLE,
  SATOSLIM_REMINDER_UNDELIVERED_PREFIX,
  SATOSLIM_TEAM_ALERT_REFUSED_TITLE,
  undeliveredAlertMessage,
  undeliveredAlertTitle,
} from "../src/lib/satoslim-orders/whatsapp/delivery-shape.ts";
import { easyOrdersQueue, owedToEasyOrders } from "../src/lib/satoslim-orders/whatsapp/easy-orders-plan.ts";
import {
  claimOverDailyCap,
  decideInboundStep,
  effectiveAutoReplies,
  isReconfirm,
  replyVars,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_SKIP_WORDS,
  SATOSLIM_TEAM_PHONE,
  settingsFromRow,
  whatsAppStateLabel,
  type SatoslimConversationState,
  type SatoslimStepContext,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { decideSmartStep, type SatoslimSmartReading } from "../src/lib/satoslim-orders/whatsapp/smart.ts";
import { startSatoslimConfirmations, type SatoslimStartDeps } from "../src/lib/satoslim-orders/whatsapp/start.ts";

const ORDER = { customer_first_name: "منى", order_number: 25751, total_value: 495, units: 2 };
const NO_PAYMENT = "Message failed to send because no payment method is set up for your WhatsApp Business account.";

function context(): SatoslimStepContext {
  return { buttons: SATOSLIM_DEFAULT_BUTTONS, replies: effectiveAutoReplies(new Map()), vars: replyVars(ORDER) };
}
function state(partial: Partial<SatoslimConversationState>): SatoslimConversationState {
  return { answers: {}, buyerDecision: null, currentQuestionKey: null, doneReplySent: false, status: "sent", ...partial };
}
function reading(partial: Partial<SatoslimSmartReading>): SatoslimSmartReading {
  return { intent: "unclear", needsHuman: false, offerBoxes: null, reply: null, topic: null, ...partial };
}

export async function runSatoslimFourLeftoversTests() {
  const ctx = context();

  // ── 1. A refused reminder is flagged, and he is told ──
  const remindedAt = "2026-12-19T09:00:00.400Z";
  const silent = { failure: null, id: "r1", last_inbound_at: null, reminder_sent_at: remindedAt, status: "sent", wa_id: "201000000001" };
  const refusedReminder = { contact_wa_id: "201000000001", failure_detail: NO_PAYMENT, sent_at: "2026-12-19T09:00:00.000Z" };
  const marks = matchUndeliveredReminders([silent], [refusedReminder]);
  assert.equal(marks.length, 1, "🔴 the silent chat whose reminder Meta refused is marked");
  assert.ok(marks[0]!.failure.startsWith(SATOSLIM_REMINDER_UNDELIVERED_PREFIX));
  assert.doesNotMatch(marks[0]!.failure, /every confirmation/, "a reminder is not called a confirmation");
  assert.deepEqual(matchUndeliveredReminders([{ ...silent, reminder_sent_at: null }], [refusedReminder]), [], "a chat that had no reminder is not the reminder's");
  assert.deepEqual(matchUndeliveredReminders([{ ...silent, last_inbound_at: "2026-12-19T09:05:00Z" }], [refusedReminder]), [], "a buyer who answered is never marked");
  assert.deepEqual(matchUndeliveredReminders([{ ...silent, failure: marks[0]!.failure }], [refusedReminder]), [], "a chat already marked is left alone");
  const label = whatsAppStateLabel({ buyer_decision: null, failure: marks[0]!.failure, last_inbound_at: null, status: "sent" });
  assert.match(label, /^No reply \(reminder not delivered: /, "🔴 the export never reads a plain \"No reply\" for it");
  assert.equal(chatStateMatches(label, "No reply"), true, "the chats page still files it under No reply");
  assert.equal(chatStateMatches(label, "Not delivered"), false, "its first message did reach the buyer");
  assert.equal(whatsAppStateLabel({ buyer_decision: null, failure: null, last_inbound_at: null, status: "sent" }), "No reply");
  const now = new Date("2026-12-19T12:00:00.000Z");
  const threeReminders = [0, 1, 2].map((n) => ({ contact_wa_id: `20100000000${n}`, failure_detail: NO_PAYMENT, sent_at: `2026-12-19T11:0${n}:00.000Z` }));
  assert.equal(refusalsToAlert(threeReminders.slice(0, 2), null, now).length, 0, "two refused reminders are one buyer's trouble, not an alarm");
  assert.equal(refusalsToAlert(threeReminders, null, now).length, 3);
  const reminderOnly = undeliveredAlertMessage([], [], threeReminders);
  assert.match(reminderOnly, /^Meta refused 3 reminders to buyers who had not answered/, "🔴 a refused reminder reaches him by Telegram");
  assert.match(reminderOnly, /To fix: check the payment method/);
  assert.equal(undeliveredAlertTitle([], 0), SATOSLIM_REMINDER_REFUSED_TITLE);
  assert.equal(undeliveredAlertTitle([]), SATOSLIM_TEAM_ALERT_REFUSED_TITLE, "the team alerts' title is unchanged");
  assert.match(undeliveredAlertMessage(threeReminders, [], threeReminders), /Meta also refused 3 reminders/);
  const delivery = readFileSync(new URL("../src/lib/satoslim-orders/whatsapp/delivery.ts", import.meta.url), "utf8");
  assert.match(delivery, /\.eq\("template_name", SATOSLIM_REMINDER_TEMPLATE\.name\)/, "the refused reminders are read from the inbox");
  assert.match(delivery, /\.update\(\{ failure: mark\.failure \}\)/, "🔒 the reminder's mark leaves the chat \"sent\"");

  // ── 2. A re-confirm after a cancel goes to a person; the order stays cancelled ──
  const cancelled = state({ buyerDecision: "cancel", status: "done" });
  const tapped = decideInboundStep(cancelled, { replyId: SATOSLIM_DECISION_PAYLOADS.confirmed, text: "تأكيد الطلب" }, ctx);
  assert.equal(tapped.outcome, "handed_over", "🔴 the confirm tap after a cancel is handed to the team, never \"confirmed\"");
  assert.equal(tapped.patch.buyer_decision, undefined, "🔒 the decision stays cancel: a status never moves backwards");
  assert.equal((tapped.patch.answers as Record<string, unknown>).wants_again, true);
  assert.ok(Array.isArray((tapped.patch.answers as Record<string, unknown>).needs_human), "the chat is marked Needs a person");
  const sent = tapped.send.map((message) => ("text" in message ? message.text : "body" in message ? message.body : "")).join("\n");
  assert.ok(sent.includes(SATOSLIM_TEAM_PHONE), "the buyer is given the team's number");
  assert.equal(decideInboundStep(cancelled, { replyId: null, text: "أكد الطلب لو سمحت" }, ctx).outcome, "handed_over", "a typed confirm word too");
  assert.notEqual(decideInboundStep(cancelled, { replyId: null, text: "تمام شكرا" }, ctx).outcome, "handed_over", "🔒 \"ok, thanks\" after a cancel only acknowledges it");
  assert.equal(isReconfirm({ replyId: null, text: "اكد الالغاء" }, SATOSLIM_DEFAULT_BUTTONS), false, "confirming the cancel is not a re-confirm");
  assert.equal(isReconfirm({ replyId: SATOSLIM_DECISION_PAYLOADS.cancel, text: null }, SATOSLIM_DEFAULT_BUTTONS), false);
  const confirmedChat = state({ buyerDecision: "confirmed", status: "done" });
  assert.notEqual(decideInboundStep(confirmedChat, { replyId: SATOSLIM_DECISION_PAYLOADS.confirmed, text: null }, ctx).outcome, "handed_over", "a confirmed chat is not handed over for a second confirm");
  const words = "خلاص عايزاه تاني";
  const smart = decideSmartStep(cancelled, { replyId: null, text: words }, reading({ intent: "confirm" }), ctx, decideInboundStep(cancelled, { replyId: null, text: words }, ctx));
  assert.equal(smart.outcome, "handed_over", "🔴 the smart layer hands it over too, never \"confirmed\"");
  assert.notEqual(smart.patch.buyer_decision, "confirmed");
  const changed = state({ buyerDecision: "change", status: "done" });
  const changedThenConfirmed = decideSmartStep(changed, { replyId: null, text: "تمام كده" }, reading({ intent: "confirm" }), ctx, decideInboundStep(changed, { replyId: null, text: "تمام كده" }, ctx));
  assert.equal(changedThenConfirmed.outcome, "confirmed", "a change then a confirm still confirms");
  const owed = owedToEasyOrders({ answers: { wants_again: true }, buyer_decision: "cancel" });
  assert.ok(owed.some((write) => write.key === "note:wants_again"), "🔴 the agency is told by a private note");
  assert.ok(!owed.some((write) => write.key === "status:confirmed"), "🔒 never a confirmed status on a cancelled order");
  assert.ok(owed.some((write) => write.key === "status:canceled"), "the cancel itself still stands");
  assert.ok(!owedToEasyOrders({ answers: {}, buyer_decision: "cancel" }).some((write) => write.key === "note:wants_again"), "no note without the re-confirm");

  // ── 3. The export dates a replacement on its buyer's day (25556, made 10 Dec for 25531 of 9 Dec 22:24 Cairo) ──
  assert.equal(replacementNumberOf({ easy_orders: { replacement: { order_number: 25556 } } }), 25556);
  assert.equal(replacementNumberOf({ easy_orders: { replacement: { order_number: "25556" } } }), 25556);
  assert.equal(replacementNumberOf({ easy_orders: { replacement: null } }), null);
  assert.equal(replacementNumberOf({ easy_orders: { replacement: { order_number: "abc" } } }), null);
  assert.equal(replacementNumberOf(null), null);
  const buyerTimes = new Map([[25556, "2026-12-09T20:24:00.000Z"]]);
  const replacement = { order_number: 25556, ordered_at: "2026-12-10T09:00:00.000Z" };
  const dec9 = ["2026-12-08T22:00:00.000Z", "2026-12-09T22:00:00.000Z"] as const;
  const dec10 = ["2026-12-09T22:00:00.000Z", "2026-12-10T22:00:00.000Z"] as const;
  assert.equal(countsInExportPeriod(replacement, buyerTimes, ...dec9), true, "🔴 the replacement counts on 9 Dec, its buyer's day");
  assert.equal(countsInExportPeriod(replacement, buyerTimes, ...dec10), false, "and never on the day Phoenix made it");
  assert.equal(countsInExportPeriod({ order_number: 25600, ordered_at: "2026-12-10T09:00:00.000Z" }, buyerTimes, ...dec10), true, "any other order counts on its own day");
  assert.equal(SATOSLIM_REPLACEMENT_LOOKAHEAD_DAYS, 8, "the reach past the period matches the dashboard's summary (p_to + 9 days, exclusive)");
  const exporter = readFileSync(new URL("../src/lib/satoslim-orders/orders-export.ts", import.meta.url), "utf8");
  assert.match(exporter, /\.lt\("ordered_at", readEnd\)/, "the export reads past the period's end");
  assert.match(exporter, /read\.filter\(\(order\) => countsInExportPeriod\(order, buyerTimes, start, end\)\)/, "and keeps what counts in it");

  // ── 4. The 3-a-day cap holds under overlapping runs ──
  const day = new Date("2026-12-19T10:00:00.000Z");
  const at = (minute: number) => `2026-12-19T0${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}:00.000Z`;
  const prior = [1, 2].map((n) => ({ created_at: at(n), id: `p${n}`, status: "sent" }));
  const a = { created_at: at(30), id: "a", status: "claimed" };
  const b = { created_at: at(30), id: "b", status: "claimed" };
  assert.equal(claimOverDailyCap([...prior, a, b], "a", day), false, "the first of two overlapping claims is the third of the day");
  assert.equal(claimOverDailyCap([...prior, b, a], "b", day), true, "🔴 the second is refused, whichever run reads first");
  assert.equal(claimOverDailyCap([...prior, a], "a", day), false);
  assert.equal(claimOverDailyCap([...prior, { ...a, status: "skipped" }, b], "b", day), false, "a skipped chat is not a send");
  assert.equal(claimOverDailyCap([{ created_at: "2026-12-18T09:00:00.000Z", id: "y1", status: "sent" }, ...[3, 4, 5].map((n) => ({ created_at: at(n), id: `y${n}`, status: "sent" }))], "a", day), false, "a claim the read does not show is never refused");
  const runAt = new Date("2026-12-19T10:00:00.000Z");
  const before = (seconds: number) => new Date(runAt.getTime() - seconds * 1000).toISOString();
  const order = { customer_first_name: "منى", customer_phone: "01012345678", easy_orders_id: "eo-1", order_number: 25900, ordered_at: before(300), total_value: 495, units: 2 };
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const priorTwo = [1, 2].map((n) => ({ created_at: before(3600 - n), id: `p${n}`, status: "sent" }));
  let sends = 0;
  let reads = 0;
  const raced = await startSatoslimConfirmations([order], {
    deps: {
      claim: (async () => "mine") as unknown as SatoslimStartDeps["claim"],
      // Before the claim: two today. After it: another run's claim landed first, so this one is the fourth.
      claimsToNumber: async () => {
        reads += 1;
        if (reads === 1) return priorTwo;
        return [...priorTwo, { created_at: before(2), id: "other-run", status: "claimed" }, { created_at: before(1), id: "mine", status: "claimed" }];
      },
      line: () => ({ businessAccountId: "waba", phoneNumberId: "line" }),
      now: () => runAt,
      production: () => true,
      replacementClaims: async () => [],
      send: async () => {
        sends += 1;
        return { ok: true, wamid: "w1" };
      },
      settings: async () => settingsFromRow({ enabled: true }),
      templateStatus: async () => "approved",
      token: () => "token",
      update: (async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch });
      }) as unknown as SatoslimStartDeps["update"],
    },
  });
  assert.equal(sends, 0, "🔴 the run that lost the race sends nothing");
  assert.equal(raced.skipped, 1);
  assert.deepEqual(updates.at(-1), { id: "mine", patch: { failure: SATOSLIM_SKIP_WORDS.daily_cap, status: "skipped" } }, "its claim is recorded as the daily cap");
  assert.equal(reads, 2, "the number's chats are read again after the claim");

  // ── 5. The Easy Orders queue takes the least recently tried chat first (dropped from 1347, added here) ──
  const tried = (name: string, at: string | null) => ({ answers: at ? { easy_orders: { at, state: "waiting" } } : {}, name });
  const stuck = [tried("stuck-1", "2026-12-19T09:58:00.000Z"), tried("stuck-2", "2026-12-19T09:58:00.000Z"), tried("stuck-3", "2026-12-19T09:56:00.000Z")];
  const queue = easyOrdersQueue([...stuck, tried("new-buyer", null), tried("older-try", "2026-12-18T20:00:00.000Z")]);
  assert.deepEqual(queue.map((chat) => chat.name), ["new-buyer", "older-try", "stuck-3", "stuck-1", "stuck-2"], "🔴 a chat never tried goes before three that wait every run");
  assert.deepEqual(stuck.map((chat) => chat.name), ["stuck-1", "stuck-2", "stuck-3"], "the read list itself is left as it was");
  const writer = readFileSync(new URL("../src/lib/satoslim-orders/whatsapp/easy-orders-writes.ts", import.meta.url), "utf8");
  assert.match(writer, /for \(const chat of easyOrdersQueue\(await deps\.chats\(now\)\)\)/, "the writer walks that queue");
}
