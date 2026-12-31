// Satoslim order-confirmation bot — what the owner added on 7 Dec 2026 after the smart layer: voice notes are listened
// to, the questions the bot could not answer are listed, a silent buyer gets ONE reminder (its own switch, off), and
// the team's line is alerted when a buyer needs a person. Every door is injected: no network, no database, no send.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { alertSatoslimTeam, type SatoslimAlertDeps } from "../src/lib/satoslim-orders/whatsapp/alert.ts";
import { remindSilentSatoslimBuyers, SATOSLIM_REMINDERS_PER_RUN, type SatoslimReminderDeps } from "../src/lib/satoslim-orders/whatsapp/reminder.ts";
import {
  alertDue,
  alertSubmissionRequest,
  collectUnanswered,
  readSatoslimInbound,
  reminderDue,
  reminderHour,
  reminderSubmissionRequest,
  SATOSLIM_ALERT_TEMPLATE,
  SATOSLIM_DECISION_PAYLOADS,
  SATOSLIM_DEFAULT_BUTTONS,
  SATOSLIM_REMINDER_TEMPLATE,
  SATOSLIM_TEAM_PHONE,
  SATOSLIM_TEAM_WA_ID,
  satoslimAlertMessage,
  satoslimReminderMessage,
  settingsFromRow,
  templateViolations,
  waIdFromPhone,
  type SatoslimOrderForMessage,
} from "../src/lib/satoslim-orders/whatsapp/rules.ts";
import { saveSatoslimTurn, ungreetedRecentSatoslimOrders, type SatoslimConversationRow } from "../src/lib/satoslim-orders/whatsapp/store.ts";
import { isSatoslimVoiceNote, SATOSLIM_VOICE_TEXT_MAX, satoslimVoiceContainer, writeOutSatoslimVoice } from "../src/lib/satoslim-orders/whatsapp/voice.ts";
import { outboundCalls, withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

const ORDER: SatoslimOrderForMessage = { customer_first_name: "منى", customer_phone: "+201001234567", easy_orders_id: "eo-1", order_number: 25412, ordered_at: "2026-12-07T08:00:00Z", total_value: 495, units: 2 };

function chat(partial: Partial<SatoslimConversationRow>): SatoslimConversationRow {
  return {
    answers: {},
    buyer_decision: null,
    created_at: "2026-12-07T08:00:00Z",
    current_question_key: null,
    done_reply_sent_at: null,
    easy_orders_id: "eo-1",
    failure: null,
    id: "c1",
    last_inbound_at: null,
    last_outbound_at: "2026-12-07T08:00:00Z",
    reminder_sent_at: null,
    team_answered_at: null,
    team_answered_by_hr_id: null,
    team_answered_through: null,
    status: "sent",
    template_sent_at: "2026-12-07T08:00:00Z",
    wa_id: "201001234567",
    ...partial,
  };
}

export async function runSatoslimBotFollowupsTests() {
  // ── The switches: the reminder is OFF until he turns it on, the team alert is on ──
  assert.equal(settingsFromRow(null).reminderEnabled, false, "the reminder is off by default");
  assert.equal(settingsFromRow({ reminder_enabled: null }).reminderEnabled, false);
  assert.equal(settingsFromRow({ reminder_enabled: true }).reminderEnabled, true);
  assert.equal(settingsFromRow(null).teamAlerts, true, "the team alert starts by itself once Meta approves it");
  assert.equal(settingsFromRow({ team_alerts: false }).teamAlerts, false, "his switch turns the alert off");

  // ── The team's number ──
  assert.equal(SATOSLIM_TEAM_PHONE, "01050277042");
  assert.equal(SATOSLIM_TEAM_WA_ID, waIdFromPhone(`+2${SATOSLIM_TEAM_PHONE}`), "the alert goes to the same line the buyer is given");

  // ── A voice note carries what is needed to listen to it ──
  const voiceIn = readSatoslimInbound({ audio: { id: "media-9", mime_type: "audio/ogg; codecs=opus", voice: true }, from: "201001234567", id: "wamid.v", type: "audio" }, "line-1");
  assert.equal(voiceIn?.mediaId, "media-9");
  assert.equal(voiceIn?.text, null, "a voice note has no words until it is written out");
  assert.equal(isSatoslimVoiceNote(voiceIn!), true);
  assert.equal(isSatoslimVoiceNote({ mediaId: null, messageType: "audio" }), false, "nothing to listen to is not a voice note");
  assert.equal(isSatoslimVoiceNote({ mediaId: "m", messageType: "image" }), false, "a picture is never listened to");
  assert.deepEqual(satoslimVoiceContainer("audio/ogg; codecs=opus"), { contentType: "audio/ogg", filename: "voice.ogg" });
  assert.deepEqual(satoslimVoiceContainer("audio/mpeg"), { contentType: "audio/mpeg", filename: "voice.mp3" });
  assert.deepEqual(satoslimVoiceContainer(null), { contentType: "audio/ogg", filename: "voice.ogg" });

  // ── Writing a voice note out: never throws, never waits past its budget ──
  const bytes = new Uint8Array([1, 2, 3]);
  let downloads = 0;
  const download = async () => {
    downloads += 1;
    return { bytes, mimeType: "audio/ogg" };
  };
  assert.equal(await writeOutSatoslimVoice("m", "audio/ogg", { configured: () => true, download, write: async () => "  تمام   أكدوا الطلب " }), "تمام أكدوا الطلب", "the spoken words, on one line");
  const before = downloads;
  assert.equal(await writeOutSatoslimVoice("m", "audio/ogg", { configured: () => false, download, write: async () => "x" }), null);
  assert.equal(downloads, before, "with no speech key nothing is downloaded");
  assert.equal(await writeOutSatoslimVoice(null, null, { configured: () => true, download, write: async () => "x" }), null);
  assert.equal(await writeOutSatoslimVoice("m", null, { configured: () => true, download, write: async () => "   " }), null, "silence is no words");
  assert.equal(await writeOutSatoslimVoice("m", null, { configured: () => true, download: async () => ({ bytes: new Uint8Array(0), mimeType: "audio/ogg" }), write: async () => "x" }), null, "an empty file is not written out");
  const failingDownload = async (): Promise<{ bytes: Uint8Array; mimeType: string }> => {
    throw new Error("media lookup failed");
  };
  assert.equal(await writeOutSatoslimVoice("m", null, { configured: () => true, download: failingDownload, write: async () => "x" }).catch(() => "threw"), null, "a failed download is no words, never a throw");
  const slow = () => new Promise<string>((resolve) => setTimeout(() => resolve("late"), 200));
  assert.equal(await writeOutSatoslimVoice("m", null, { configured: () => true, download, timeoutMs: 20, write: slow }), null, "a slow engine is not waited for");
  assert.equal((await writeOutSatoslimVoice("m", null, { configured: () => true, download, write: async () => "ا".repeat(2000) }))?.length, SATOSLIM_VOICE_TEXT_MAX);

  // ── The questions the bot could not answer ──
  const listed = collectUnanswered([
    { answers: { unanswered: ["بتشحنوا للسعودية؟", "ينفع استرجاع؟"] }, last_inbound_at: "2026-12-07T10:00:00Z", order_number: 1 },
    { answers: { unanswered: ["ينفع إسترجاع؟"] }, last_inbound_at: "2026-12-07T12:00:00Z", order_number: 2 },
    { answers: { needs_human: ["الاوردر اتأخر"] }, last_inbound_at: "2026-12-07T13:00:00Z", order_number: 3 },
    { answers: null, last_inbound_at: null, order_number: 4 },
  ]);
  assert.deepEqual(
    listed.map((item) => [item.orderNumber, item.text]),
    [
      [2, "ينفع إسترجاع؟"],
      [1, "بتشحنوا للسعودية؟"],
    ],
    "newest chat first, the same question once, a complaint is not a question",
  );
  assert.equal(collectUnanswered([{ answers: { unanswered: ["a", "b", "c"] }, last_inbound_at: null, order_number: 1 }], 2).length, 2);

  // ── The reminder: when a silent buyer is due one ──
  const at = (iso: string) => new Date(iso);
  assert.equal(reminderDue(chat({}), at("2026-12-07T10:59:00Z")), false, "not before three hours");
  assert.equal(reminderDue(chat({}), at("2026-12-07T11:00:00Z")), true);
  assert.equal(reminderDue(chat({}), at("2026-12-08T04:01:00Z")), false, "never after twenty hours");
  assert.equal(reminderDue(chat({ last_inbound_at: "2026-12-07T09:00:00Z" }), at("2026-12-07T12:00:00Z")), false, "a buyer who answered is never reminded");
  assert.equal(reminderDue(chat({ reminder_sent_at: "2026-12-07T11:00:00Z" }), at("2026-12-07T12:00:00Z")), false, "one reminder per order, for ever");
  assert.equal(reminderDue(chat({ status: "open" }), at("2026-12-07T12:00:00Z")), false);
  assert.equal(reminderDue(chat({ status: "done" }), at("2026-12-07T12:00:00Z")), false);
  // Cairo is UTC+2 in December.
  assert.equal(reminderHour(at("2026-12-07T07:59:00Z")), false, "09:59 Cairo is too early");
  assert.equal(reminderHour(at("2026-12-07T08:00:00Z")), true, "10:00 Cairo");
  assert.equal(reminderHour(at("2026-12-07T18:59:00Z")), true, "20:59 Cairo");
  assert.equal(reminderHour(at("2026-12-07T19:00:00Z")), false, "21:00 Cairo is too late");
  assert.equal(reminderHour(at("2026-12-07T23:30:00Z")), false, "never at night");

  // The reminder's message: the first message's own blanks and buttons, so a tap is read by the same rules.
  const reminder = satoslimReminderMessage(ORDER) as unknown as { template: { name: string; language: { code: string }; components: Array<Record<string, unknown>> } };
  assert.equal(reminder.template.name, "satoslim_order_reminder");
  assert.deepEqual(
    reminder.template.components.filter((component) => component.type === "button").map((component) => (component.parameters as Array<{ payload: string }>)[0]!.payload),
    [SATOSLIM_DECISION_PAYLOADS.confirmed, SATOSLIM_DECISION_PAYLOADS.change, SATOSLIM_DECISION_PAYLOADS.cancel],
  );
  assert.deepEqual(templateViolations({ body: SATOSLIM_REMINDER_TEMPLATE.body, buttons: SATOSLIM_DEFAULT_BUTTONS, language: SATOSLIM_REMINDER_TEMPLATE.language, name: SATOSLIM_REMINDER_TEMPLATE.name }), [], "Meta would take the reminder's wording");
  const reminderRequest = reminderSubmissionRequest(SATOSLIM_DEFAULT_BUTTONS) as { name: string; category: string; components: Array<{ type: string }> };
  assert.equal(reminderRequest.name, SATOSLIM_REMINDER_TEMPLATE.name);
  assert.deepEqual(reminderRequest.components.map((component) => component.type), ["BODY", "BUTTONS"]);

  // ── The reminder run: every lock, and the claim before the send ──
  const calls: string[] = [];
  const sends: Array<{ toWaId: string; message: Record<string, unknown> }> = [];
  const noon = at("2026-12-07T11:30:00Z");
  const deps = (over: Partial<SatoslimReminderDeps> = {}): Partial<SatoslimReminderDeps> => ({
    claim: async (id) => {
      calls.push(`claim:${id}`);
      return true;
    },
    line: () => ({ businessAccountId: "waba", phoneNumberId: "line-1" }),
    now: () => noon,
    optedOut: async () => new Set<string>(),
    order: async () => ORDER,
    production: () => true,
    send: async (input) => {
      calls.push(`send:${input.toWaId}`);
      sends.push({ message: input.message, toWaId: input.toWaId });
      return { ok: true, wamid: "w" };
    },
    settings: async () => settingsFromRow({ enabled: true, reminder_enabled: true }),
    silent: async () => {
      calls.push("read");
      return [chat({})];
    },
    templateStatus: async () => "approved",
    token: () => "token",
    update: async (id, patch) => {
      calls.push(`update:${id}:${Object.keys(patch).join(",")}`);
    },
    ...over,
  });
  const run = (over: Partial<SatoslimReminderDeps> = {}) => {
    calls.length = 0;
    sends.length = 0;
    return remindSilentSatoslimBuyers({ deps: deps(over) });
  };

  const offBySwitch = await run({ settings: async () => settingsFromRow({ enabled: true }) });
  assert.equal(offBySwitch.outcome, "off", "🔒 with its own switch off nobody is reminded");
  assert.deepEqual([...calls], [], "and nothing is even read");
  assert.equal((await run({ settings: async () => settingsFromRow({ enabled: false, reminder_enabled: true }) })).outcome, "off", "the bot's main switch off stops the reminder too");
  assert.equal((await run({ production: () => false })).outcome, "off", "only production reminds a buyer");
  assert.equal((await run({ token: () => null })).outcome, "off");
  const night = await run({ now: () => at("2026-12-07T21:30:00Z") });
  assert.equal(night.outcome, "off", "never at night");
  assert.deepEqual([...calls], []);
  const pending = await run({ templateStatus: async () => "pending" });
  assert.equal(pending.outcome, "off", "nothing goes until Meta approves the reminder");
  assert.ok(!calls.some((call) => call.startsWith("claim") || call.startsWith("send")), "and nobody is claimed for it");

  const ran = await run();
  assert.deepEqual([ran.outcome, ran.due, ran.sent, ran.failed], ["ran", 1, 1, 0]);
  assert.deepEqual([...calls], ["read", "claim:c1", "send:201001234567", "update:c1:last_outbound_at"], "🔒 the claim lands before the send");
  assert.equal((sends[0]!.message.template as { name: string }).name, "satoslim_order_reminder");

  const lost = await run({ claim: async () => false });
  assert.deepEqual([lost.sent, lost.alreadyClaimed], [0, 1], "a run that loses the claim sends nothing");
  assert.equal(sends.length, 0);
  const notDue = await run({ silent: async () => [chat({ last_inbound_at: "2026-12-07T09:00:00Z" }), chat({ id: "c2", wa_id: null })] });
  assert.deepEqual([notDue.due, notDue.sent], [0, 0], "a buyer who answered, or has no number, is not reminded");
  const refused = await run({ send: async () => ({ detail: "131026", ok: false, reason: "failed" }) });
  assert.deepEqual([refused.sent, refused.failed], [0, 1]);
  assert.ok(calls.includes("update:c1:failure"), "a refused reminder is recorded, and its claim stays: no retry");
  const many = await run({ silent: async () => Array.from({ length: 40 }, (_unused, index) => chat({ id: `c${index}` })) });
  assert.equal(many.sent, SATOSLIM_REMINDERS_PER_RUN, "one run sends a bounded batch");
  // 🔒 Chats whose order no longer loads never use up the run: cut to the limit before the orders were read, the
  // first twenty unreadable chats filled every run and nobody after them was ever reminded.
  const gone = new Set(Array.from({ length: SATOSLIM_REMINDERS_PER_RUN }, (_unused, index) => `gone-${index}`));
  const behindUnreadable = await run({
    order: async (easyOrdersId) => (gone.has(easyOrdersId) ? null : ORDER),
    silent: async () => [...[...gone].map((id) => chat({ easy_orders_id: id, id })), chat({ id: "after" })],
  });
  assert.equal(behindUnreadable.sent, 1, "the buyer behind twenty unreadable chats is still reminded");
  assert.ok(calls.includes("claim:after"));

  // 🔒 "Stop these messages" (31 Dec 2026) stops this reminder too, and a list that cannot be read reminds nobody.
  const stopped = await run({ optedOut: async () => new Set(["201001234567"]) });
  assert.deepEqual([stopped.due, stopped.sent], [0, 0], "a number that asked for no more messages is never reminded");
  assert.deepEqual([...calls], ["read"]);
  const unreadStops = async (): Promise<Set<string>> => {
    throw new Error("network");
  };
  assert.equal(await run({ optedOut: unreadStops }).catch(() => "threw"), "threw");
  assert.ok(!calls.some((call) => call.startsWith("claim") || call.startsWith("send")), "nobody is claimed while the stops are unread");

  // ── The team alert ──
  const alertMessage = satoslimAlertMessage(25412, "الاوردر اتأخر\nومحدش   بيرد") as unknown as { template: { name: string; components: Array<{ type: string; parameters: Array<{ text: string }> }> } };
  assert.equal(alertMessage.template.name, "satoslim_team_alert");
  assert.deepEqual(alertMessage.template.components[0]!.parameters.map((parameter) => parameter.text), ["25412", "الاوردر اتأخر ومحدش بيرد"], "the order number and the buyer's words on one line");
  assert.deepEqual((satoslimAlertMessage(null, "  ") as unknown as typeof alertMessage).template.components[0]!.parameters.map((parameter) => parameter.text), ["—", "—"], "a blank is never empty (Meta refuses it)");
  assert.equal((satoslimAlertMessage(1, "ا".repeat(900)) as unknown as typeof alertMessage).template.components[0]!.parameters[1]!.text.length, 300);
  const alertRequest = alertSubmissionRequest() as { name: string; components: Array<{ type: string; text?: string }> };
  assert.deepEqual(alertRequest.components.map((component) => component.type), ["BODY"], "the alert has no buttons");
  assert.ok(!/^\{\{|\}\}$/.test(SATOSLIM_ALERT_TEMPLATE.body), "Meta refuses a message that starts or ends with a blank");
  assert.deepEqual([...SATOSLIM_ALERT_TEMPLATE.body.matchAll(/\{\{(\d)\}\}/g)].map((match) => match[1]), ["1", "2"], "two blanks only: never the buyer's name, phone or address");

  const alertSends: Array<{ toWaId: string; orderNumber: number | null }> = [];
  const alertDeps = (over: Partial<SatoslimAlertDeps> = {}): Partial<SatoslimAlertDeps> => ({
    line: () => ({ businessAccountId: "waba", phoneNumberId: "line-1" }),
    production: () => true,
    send: async (input) => {
      alertSends.push({ orderNumber: input.orderNumber, toWaId: input.toWaId });
      return { ok: true, wamid: "w" };
    },
    templateStatus: async () => "approved",
    token: () => "token",
    ...over,
  });
  const alert = { enabled: true, orderNumber: 25412, words: "الاوردر اتأخر" };
  assert.equal(await alertSatoslimTeam(alert, alertDeps()), "sent");
  assert.deepEqual(alertSends, [{ orderNumber: 25412, toWaId: "201050277042" }], "to the team's line, and nobody else");
  alertSends.length = 0;
  assert.equal(await alertSatoslimTeam({ ...alert, enabled: false }, alertDeps()), "off", "his switch stops the alert");
  assert.equal(await alertSatoslimTeam(alert, alertDeps({ production: () => false })), "off", "only production alerts anyone");
  assert.equal(await alertSatoslimTeam(alert, alertDeps({ templateStatus: async () => "pending" })), "not_approved", "🔒 it starts only once Meta approves its message");
  assert.equal(await alertSatoslimTeam(alert, alertDeps({ templateStatus: async () => "missing" })), "not_approved");
  assert.equal(alertSends.length, 0, "and nothing was sent in any of those");
  const throwing = async (): Promise<never> => {
    throw new Error("network");
  };
  const threw = () => "threw" as const;
  assert.equal(await alertSatoslimTeam(alert, alertDeps({ send: throwing })).catch(threw), "failed", "a failed alert never throws: the buyer's reply must not fail with it");
  assert.equal(await alertSatoslimTeam(alert, alertDeps({ templateStatus: throwing })).catch(threw), "failed", "nor when Meta cannot be asked");

  const now = at("2026-12-07T12:00:00Z");
  assert.equal(alertDue({}, now), true);
  assert.equal(alertDue({ alerted_at: "2026-12-07T07:00:00Z" }, now), false, "one alert per chat in six hours");
  assert.equal(alertDue({ alerted_at: "2026-12-07T05:59:00Z" }, now), true);

  // ── The wiring ──
  const handler = readFileSync(new URL("../src/lib/satoslim-orders/whatsapp/inbound.ts", import.meta.url), "utf8");
  assert.ok(handler.includes("settings.smartReplies && isSatoslimVoiceNote(inbound) && smartReadsLeft(before) && isSatoslimVoiceConfigured()) {"), "a voice note is listened to only with smart replies on and a reading left");
  const voiceClaim = handler.indexOf("if (!(await saveSatoslimTurn(conversation.id, version, { answers: withHandled(before, inbound.wamid), last_inbound_at: claimedAt }))) continue;");
  assert.ok(voiceClaim >= 0 && voiceClaim < handler.indexOf("await writeOutSatoslimVoice("), "🔒 the voice note is claimed before the slow listening, so a redelivery is answered once");
  assert.ok(handler.includes('if (step.outcome === "handed_over" && alertDue(before, now)) {'), "the team is alerted only for a buyer who needs a person, once in six hours");
  const answered = handler.indexOf("await sendSatoslimReplies(");
  assert.ok(answered >= 0 && answered < handler.indexOf("await alertSatoslimTeam("), "the buyer is answered before the team is told");
  const cron = readFileSync(new URL("../app/api/cron/satoslim-orders-sync/route.ts", import.meta.url), "utf8");
  const confirmations = cron.indexOf("await startSatoslimConfirmations(toGreet)");
  assert.ok(confirmations >= 0 && confirmations < cron.indexOf("await remindSilentSatoslimBuyers()"), "the reminder runs with the two-minute sync, after the confirmations");
  // 🔒 A new order is new for ONE run: a run whose WhatsApp step threw never offered it again, so the buyer was never
  // greeted. Every run also offers the orders of the greeting window that nobody has claimed.
  assert.ok(cron.includes("const waiting = await ungreetedRecentSatoslimOrders(new Date()).catch("), "the unclaimed orders of the greeting window are read on every run, and a failed read never costs the run's own orders");
  assert.ok(cron.includes("const toGreet = [...freshOrders, ...waiting.filter((order) => !freshIds.has(order.easy_orders_id))];"), "they are offered beside this run's new orders, each once");
  const store = readFileSync(new URL("../src/lib/satoslim-orders/whatsapp/store.ts", import.meta.url), "utf8");
  const claim = store.slice(store.indexOf("export async function claimSatoslimReminder"), store.indexOf("export async function loadOrderForMessage"));
  for (const guard of ['.is("reminder_sent_at", null)', '.is("last_inbound_at", null)', '.eq("status", "sent")']) assert.ok(claim.includes(guard), `the reminder's claim holds ${guard}`);

  // ── Two rules the database holds, run against the in-memory database (tests/support/postgrest-stand-in.ts) ──
  const checkedAt = new Date("2026-12-07T12:00:00.000Z");
  const placed = (minutesAgo: number) => new Date(checkedAt.getTime() - minutesAgo * 60_000).toISOString();
  const held = (easyOrdersId: string, orderNumber: number, minutesAgo: number) => ({ customer_first_name: "Test", customer_phone: "+201000000001", easy_orders_id: easyOrdersId, governorate: "Cairo", order_number: orderNumber, ordered_at: placed(minutesAgo), total_value: 495, units: 2 });
  const world: StandIn = {
    tables: {
      satoslim_online_orders: [held("eo-too-old", 1, 181), held("eo-claimed", 2, 30), held("eo-waiting", 3, 10)],
      satoslim_whatsapp_conversations: [{ answers: {}, easy_orders_id: "eo-claimed", id: "chat-1", last_inbound_at: null }],
    },
  };
  await withPostgrestStandIn(world, async (seen) => {
    // 🔒 An order is new to Phoenix for one run. The orders of the greeting window nobody has claimed are offered
    // again on every run; an order with a chat row, or older than the window, never is.
    assert.deepEqual((await ungreetedRecentSatoslimOrders(checkedAt)).map((order) => order.easy_orders_id), ["eo-waiting"], "🔒 only the unclaimed order of the last two hours waits for its message");

    // 🔒 Two messages of one buyer in the same second both read the chat before either saves. The first save lands;
    // the second holds the stamp it read, so it writes nothing and its turn is read again.
    const chatRow = world.tables.satoslim_whatsapp_conversations![0]!;
    assert.equal(await saveSatoslimTurn("chat-1", null, { answers: { q1: "yes" }, last_inbound_at: "2026-12-07T12:00:00.000Z" }), true);
    assert.equal(await saveSatoslimTurn("chat-1", null, { answers: { q2: "Test address" }, last_inbound_at: "2026-12-07T12:00:01.000Z" }), false, "🔒 a turn read before the other one saved is not written over it");
    assert.deepEqual(chatRow.answers, { q1: "yes" }, "the first answer is still there");
    assert.equal(await saveSatoslimTurn("chat-1", "2026-12-07T12:00:00.000Z", { answers: { q1: "yes", q2: "Test address" }, last_inbound_at: "2026-12-07T12:00:01.000Z" }), true, "read again, it lands beside the first");
    assert.deepEqual(chatRow.answers, { q1: "yes", q2: "Test address" });
    assert.equal(outboundCalls(seen).length, 0);
  });
}
