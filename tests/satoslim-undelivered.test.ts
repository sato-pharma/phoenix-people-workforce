// A Satoslim confirmation Meta accepted and then refused (owner, 19 Dec 2026: "Fix the refused flag"). From 17 Dec
// 11:01 Cairo Meta refused every confirmation — no payment method on the WhatsApp Business account — and Phoenix kept
// calling those chats "sent" and "No reply" for three days. The pure rules, the conditional write on the in-memory
// database, and the labels the export and the chats page draw. No network, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { chatStateMatches, SATOSLIM_CHAT_STATES } from "../src/lib/satoslim-orders/whatsapp/chats-shape.ts";
import { flagUndeliveredSatoslimConfirmations } from "../src/lib/satoslim-orders/whatsapp/delivery.ts";
import { ADMIN_STANDING_EMAIL, clearAdminTelegramChatCache } from "../src/lib/email/admin-telegram-mirror.ts";
import {
  confirmationRefusalsToAlert,
  isNumberRefusal,
  matchUndeliveredChats,
  numberRefusalsInWindow,
  refusalsToAlert,
  SATOSLIM_UNDELIVERED_ALERT_EVERY_MS,
  SATOSLIM_UNDELIVERED_ALERT_MIN,
  SATOSLIM_UNDELIVERED_MATCH_MS,
  undeliveredAlertMessage,
  undeliveredFailure,
  undeliveredReason,
  type SatoslimDeliveryChat,
  type SatoslimRefusedMessage,
} from "../src/lib/satoslim-orders/whatsapp/delivery-shape.ts";
import { whatsAppStateLabel } from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Meta's own words on production, 17 Dec 2026 (the business ids cut out of the link).
const NO_PAYMENT =
  "Message failed to send because no payment method is set up for your WhatsApp Business account. Visit https://business.facebook.com/billing_hub/accounts/details/?wizard_name=ADD_PM to resolve this issue.";

function chat(over: Partial<SatoslimDeliveryChat>): SatoslimDeliveryChat {
  return { id: "c1", last_inbound_at: null, status: "sent", template_sent_at: "2026-12-17T09:01:00.000Z", wa_id: "201000000001", ...over };
}
function refused(over: Partial<SatoslimRefusedMessage>): SatoslimRefusedMessage {
  return { contact_wa_id: "201000000001", failure_detail: NO_PAYMENT, sent_at: "2026-12-17T09:01:00.600Z", ...over };
}

export async function runSatoslimUndeliveredTests() {
  // ── Meta's reason in plain words, never its link ──
  assert.equal(undeliveredReason(NO_PAYMENT), "the WhatsApp Business account has no payment method, so Meta refuses every confirmation");
  assert.equal(undeliveredReason("Message Undeliverable."), "Meta could not deliver it to this number");
  assert.equal(undeliveredReason("Something went wrong. Visit https://example.test/x to resolve this issue."), "Meta refused it: Something went wrong");
  assert.equal(undeliveredReason(null), "Meta refused it");
  assert.doesNotMatch(undeliveredReason("Rate limit hit, see https://developers.facebook.com/docs/x"), /https?:/, "🔒 no link reaches a label or a Telegram");
  assert.equal(undeliveredFailure(NO_PAYMENT), "Not delivered: the WhatsApp Business account has no payment method, so Meta refuses every confirmation");

  // ── 🔴 The refused message finds its own chat, and only one still waiting for the buyer ──
  assert.deepEqual(matchUndeliveredChats([chat({})], [refused({})]), [{ failure: undeliveredFailure(NO_PAYMENT), id: "c1" }], "the chat of the same number sent within a second");
  assert.deepEqual(matchUndeliveredChats([chat({ last_inbound_at: "2026-12-17T09:05:00Z" })], [refused({})]), [], "🔴 a buyer who answered plainly got it: never marked");
  assert.deepEqual(matchUndeliveredChats([chat({ status: "done" })], [refused({})]), [], "a finished chat is never marked");
  assert.deepEqual(matchUndeliveredChats([chat({ wa_id: "201000000002" })], [refused({})]), [], "another number's chat is not this message's");
  const far = new Date(new Date("2026-12-17T09:01:00.600Z").getTime() + SATOSLIM_UNDELIVERED_MATCH_MS + 1000).toISOString();
  assert.deepEqual(matchUndeliveredChats([chat({ template_sent_at: far })], [refused({})]), [], "a chat sent minutes apart is another order's");
  assert.deepEqual(
    matchUndeliveredChats([chat({ id: "older", template_sent_at: "2026-12-17T09:00:30.000Z" }), chat({ id: "nearest" })], [refused({})]).map((mark) => mark.id),
    ["nearest"],
    "two orders of one number: the nearest send is the refused one",
  );
  assert.equal(matchUndeliveredChats([chat({})], [refused({}), refused({})]).length, 1, "each chat once, whatever Meta repeats");

  // ── 🔴 The alert: a pattern, never one buyer's wrong number, and not every two minutes ──
  const now = new Date("2026-12-17T12:00:00.000Z");
  const three = [1, 2, 3].map((n) => refused({ sent_at: new Date(now.getTime() - n * 60_000).toISOString() }));
  assert.equal(SATOSLIM_UNDELIVERED_ALERT_MIN, 3);
  assert.equal(refusalsToAlert(three, null, now).length, 3, "three refused: he is told");
  assert.deepEqual(refusalsToAlert(three.slice(0, 2), null, now), [], "one or two are a buyer's number, never an alarm");
  assert.deepEqual(refusalsToAlert(three, new Date(now.getTime() - 60 * 60_000).toISOString(), now), [], "told an hour ago: not again yet");
  const old = [1, 2, 3].map((n) => refused({ sent_at: new Date(now.getTime() - SATOSLIM_UNDELIVERED_ALERT_EVERY_MS - n * 60_000).toISOString() }));
  assert.deepEqual(refusalsToAlert(old, null, now), [], "refusals older than the window are not news");
  const lastAlert = new Date(now.getTime() - SATOSLIM_UNDELIVERED_ALERT_EVERY_MS - 30 * 60_000).toISOString();
  assert.deepEqual(refusalsToAlert([...old, three[0]!], lastAlert, now), [], "🔴 after the last alert only NEW refusals count: a fixed account never alerts again");

  const message = undeliveredAlertMessage(three);
  assert.match(message, /^Meta refused 3 Satoslim order confirmations since 17 Dec, 13:57 Cairo\./, "how many, and since when in Cairo");
  assert.match(message, /3 × the WhatsApp Business account has no payment method/);
  assert.match(message, /add a payment method to the WhatsApp Business account in Meta Business Suite, Billing & payments/, "what fixes it");
  assert.doesNotMatch(message, /https?:|201000000001/, "🔒 no link and no buyer's number in the Telegram");

  // ── 🔴 Buyers' wrong numbers are never an outage (23 Dec 2026: three numbers that could not take WhatsApp, on a day
  // when 30 of 36 confirmations arrived, told him "Satoslim buyers are not getting their WhatsApp confirmation") ──
  const wrong = [4, 5, 6].map((n) => refused({ contact_wa_id: `20100000010${n}`, failure_detail: "Message Undeliverable.", sent_at: new Date(now.getTime() - n * 60_000).toISOString() }));
  const through = (count: number, minutesAgo = 10) => Array.from({ length: count }, (_, index) => ({ sent_at: new Date(now.getTime() - (minutesAgo + index) * 60_000).toISOString() }));
  assert.equal(isNumberRefusal("Message Undeliverable."), true);
  assert.equal(isNumberRefusal("(#131026) Message Undeliverable."), true);
  assert.equal(isNumberRefusal(NO_PAYMENT), false, "a refusal of the account is never a number's");
  assert.equal(isNumberRefusal(null), false);
  assert.deepEqual(confirmationRefusalsToAlert(wrong, through(30), null, now), [], "🔴 three wrong numbers while thirty confirmations arrived: nobody is told");
  assert.deepEqual(confirmationRefusalsToAlert(wrong, through(3), null, now), [], "as many arrived as were refused: still the buyers' numbers");
  assert.equal(confirmationRefusalsToAlert(wrong, through(2), null, now).length, 3, "🔴 more refused for the number than went through: that is no longer the buyers' numbers, and he is told");
  assert.equal(confirmationRefusalsToAlert(wrong, [], null, now).length, 3, "nothing went through at all");
  assert.equal(confirmationRefusalsToAlert(wrong, through(30, 7 * 60), null, now).length, 3, "confirmations that arrived before the window are not this window's");
  assert.equal(confirmationRefusalsToAlert(three, through(30), null, now).length, 3, "🔴 the account's own refusals are told whatever else arrived");
  assert.deepEqual(confirmationRefusalsToAlert([...three, ...wrong], through(30), null, now), three, "…and the wrong numbers beside them stay out of the count and the message");
  assert.deepEqual(confirmationRefusalsToAlert([...three.slice(0, 2), ...wrong], through(30), null, now), [], "two refusals of the account and three wrong numbers are not an alarm");
  assert.equal(confirmationRefusalsToAlert([...three.slice(0, 2), ...wrong], through(1), null, now).length, 5, "once the numbers are news, every refusal of the window is in the message");
  assert.deepEqual(confirmationRefusalsToAlert(three, [], new Date(now.getTime() - 60 * 60_000).toISOString(), now), [], "told an hour ago: not again yet");
  assert.deepEqual(confirmationRefusalsToAlert(wrong.slice(0, 2), [], null, now), [], "two wrong numbers are never an alarm, whatever arrived");
  assert.equal(numberRefusalsInWindow([...three, ...wrong, ...old.map((message) => ({ ...message, failure_detail: "Message Undeliverable." }))], now), 3, "only the numbers' refusals of the last window");

  // ── The labels the export and the chats page draw ──
  const row = { buyer_decision: null, failure: undeliveredFailure("Message Undeliverable."), last_inbound_at: null, status: "failed" };
  assert.equal(whatsAppStateLabel(row), "Not delivered: Meta could not deliver it to this number", "🔴 never \"No reply\" and never \"Not sent\"");
  assert.equal(whatsAppStateLabel({ ...row, failure: "the number is not on WhatsApp" }), "Not sent: the number is not on WhatsApp", "a send Phoenix never made stays \"Not sent\"");
  assert.ok((SATOSLIM_CHAT_STATES as readonly string[]).includes("Not delivered"), "the chats page filters on it");
  assert.equal(chatStateMatches(whatsAppStateLabel(row), "Not delivered"), true);
  assert.equal(chatStateMatches(whatsAppStateLabel(row), "Not sent"), false, "the two are told apart");

  // ── 🔴 The write is conditional: still "sent", still no reply ──
  const world: StandIn = {
    tables: {
      satoslim_whatsapp_conversations: [
        { id: "waiting", last_inbound_at: null, status: "sent", template_sent_at: "2026-12-17T09:01:00.000Z", wa_id: "201000000001" },
        { id: "answered", last_inbound_at: "2026-12-17T09:30:00.000Z", status: "open", template_sent_at: "2026-12-17T09:02:00.000Z", wa_id: "201000000002" },
      ],
      satoslim_whatsapp_settings: [{ id: 1, undelivered_alert_at: null }],
      whatsapp_inbox_messages: [
        { contact_wa_id: "201000000001", direction: "outbound", id: "m1", failure_detail: NO_PAYMENT, sent_at: "2026-12-17T09:01:00.600Z", status: "failed", template_name: "satoslim_order_confirmation" },
        { contact_wa_id: "201000000002", direction: "outbound", id: "m2", failure_detail: NO_PAYMENT, sent_at: "2026-12-17T09:02:00.400Z", status: "failed", template_name: "satoslim_order_confirmation" },
        { contact_wa_id: "201000000003", direction: "outbound", id: "m3", failure_detail: NO_PAYMENT, sent_at: "2026-12-17T09:03:00.000Z", status: "failed", template_name: "recruitment_follow_up" },
        // A refused alert to the team's line (19 Dec 2026 audit): counted apart, never matched to a buyer's chat.
        { contact_wa_id: "201050277042", direction: "outbound", id: "m4", failure_detail: NO_PAYMENT, payload: { template: { components: [{ parameters: [{ text: "25735", type: "text" }], type: "body" }] } }, sent_at: "2026-12-17T09:04:00.000Z", status: "failed", template_name: "satoslim_team_alert" },
      ],
    },
  };
  await withPostgrestStandIn(world, async (seen) => {
    const run = await flagUndeliveredSatoslimConfirmations(new Date("2026-12-17T09:10:00.000Z"));
    const [waiting, answered] = world.tables.satoslim_whatsapp_conversations!;
    assert.deepEqual([waiting!.status, waiting!.failure], ["failed", undeliveredFailure(NO_PAYMENT)], "the waiting buyer's chat now reads Not delivered");
    assert.deepEqual([answered!.status, answered!.failure], ["open", undefined], "🔴 a buyer who answered is never marked");
    assert.deepEqual(run, { alerted: false, marked: 1, refused: 2, remindersMarked: 0, remindersRefused: 0, teamAlertsRefused: 1 }, "only the Satoslim template's refusals count, the team alert's and the reminders' apart; off production nothing is alerted");
    assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "🔒 no Telegram leaves outside production");
    assert.equal(writesTo(seen, "satoslim_whatsapp_settings").length, 0, "and no alert time is written");

    const again = await flagUndeliveredSatoslimConfirmations(new Date("2026-12-17T09:12:00.000Z"));
    assert.equal(again.marked, 0, "a chat already marked is not marked twice");
  });

  // ── 🔴 In production: buyers' wrong numbers send no Telegram while confirmations arrive, and do once none arrives ──
  const runAt = new Date("2026-12-23T19:00:00.000Z");
  const minutesBefore = (minutes: number) => new Date(runAt.getTime() - minutes * 60_000).toISOString();
  const inboxRow = (id: string, minutes: number, over: Row = {}): Row => ({
    contact_wa_id: `20100000${id}`,
    direction: "outbound",
    failure_detail: null,
    id,
    sent_at: minutesBefore(minutes),
    status: "delivered",
    template_name: "satoslim_order_confirmation",
    ...over,
  });
  const productionWorld = (arrived: Row[]): StandIn => ({
    outbound: () => ({ body: { ok: true, result: { message_id: 1 } }, status: 200 }),
    tables: {
      employees: [{ hr_id: "B-10", work_email: ADMIN_STANDING_EMAIL }],
      satoslim_whatsapp_conversations: [],
      satoslim_whatsapp_settings: [{ id: 1, undelivered_alert_at: null }],
      telegram_connections: [{ hr_id: "B-10", status: "connected", telegram_chat_id: "777" }],
      whatsapp_inbox_messages: [...[1, 2, 3].map((n) => inboxRow(`910${n}`, n * 10, { failure_detail: "Message Undeliverable.", status: "failed" })), ...arrived],
    },
  });
  const productionEnv = { APP_ENV: "production", TELEGRAM_BOT_TOKEN: "stand-in-token-never-sent" };
  const telegrams = (seen: Parameters<typeof outboundCalls>[0]) => outboundCalls(seen).filter((entry) => entry.target.includes("api.telegram.org"));

  clearAdminTelegramChatCache();
  await withPostgrestStandIn(
    productionWorld([]),
    async (seen) => {
      const run = await flagUndeliveredSatoslimConfirmations(runAt);
      assert.equal(telegrams(seen).length, 1, "🔴 three numbers refused and nothing went through: he is told");
      assert.deepEqual([run.refused, run.alerted], [3, true]);
      assert.equal(writesTo(seen, "satoslim_whatsapp_settings").length, 1, "and the alert's time is kept");
    },
    { env: productionEnv },
  );
  clearAdminTelegramChatCache();
  await withPostgrestStandIn(
    productionWorld([4, 5, 6, 7, 8].map((n) => inboxRow(`920${n}`, n * 10))),
    async (seen) => {
      const run = await flagUndeliveredSatoslimConfirmations(runAt);
      assert.equal(telegrams(seen).length, 0, "🔴 the same three wrong numbers while five confirmations arrived: no Telegram leaves");
      assert.deepEqual([run.refused, run.alerted], [3, false]);
      assert.equal(writesTo(seen, "satoslim_whatsapp_settings").length, 0, "and no alert time is written, so a real outage an hour later is still told");
      assert.ok(
        seen.some((entry) => entry.kind === "read" && entry.table === "whatsapp_inbox_messages" && entry.params.get("status") === "neq.failed"),
        "the confirmations that went through were read to decide it",
      );
    },
    { env: productionEnv },
  );
  clearAdminTelegramChatCache();

  // ── Wired into the two-minute run, after the greetings ──
  const cron = readFileSync("app/api/cron/satoslim-orders-sync/route.ts", "utf8");
  const greet = cron.indexOf("await startSatoslimConfirmations(");
  const flag = cron.indexOf("await flagUndeliveredSatoslimConfirmations(");
  assert.ok(greet > 0 && flag > greet, "the sync's run checks for refusals after it greets");
  const delivery = readFileSync("src/lib/satoslim-orders/whatsapp/delivery.ts", "utf8");
  assert.match(delivery, /if \(!isProductionRuntime\(\)\) return false;/, "🔒 the Telegram alert is production's alone");
  assert.doesNotMatch(delivery, /sendEmail|email-outbox|queueEmail/i, "🔒 Telegram only, never email");
}
