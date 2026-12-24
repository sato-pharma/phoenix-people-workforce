import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ADMIN_STANDING_EMAIL, clearAdminTelegramChatCache } from "../src/lib/email/admin-telegram-mirror.ts";
import {
  limitOf,
  nearLimitLevel,
  newsAbout,
  readingOf,
  toldOf,
  type NumberReading,
  type NumberTold,
} from "../src/lib/whatsapp-inbox/number-warning-rules.ts";
import {
  peopleMessagedSince,
  readWhatsAppNumber,
  runWhatsAppNumberWarning,
  watchedWhatsAppNumbers,
  type WhatsAppNumberWarningDeps,
} from "../src/lib/whatsapp-inbox/number-warning.ts";
import { stripComments } from "./support/comment-strip.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE WHATSAPP NUMBER WARNING (owner, 24 Dec 2026: "Build the warning").
 *
 * WhatsApp brings most applicants and carries every Satoslim order confirmation, and nothing in Phoenix read what Meta
 * thinks of the numbers. Read live that day: all three were green, the HR handset was already being held back for a
 * display name nobody had approved, and on 19 Dec the Recruitment line had messaged 186 people in 24 hours against a
 * limit of 250, past which Meta refuses the confirmations.
 *
 *  1. Meta's answer is read as it stands: calls over WhatsApp, which the company does not use, are never a reason, and a
 *     word this code does not know is unread, never a fall and never a zero;
 *  2. each change is told once, worse and back to normal, and a healthy first reading says nothing;
 *  3. the limit is the company account's, so numbers sharing one are counted together and it is told once;
 *  4. one busy day near the limit is one warning, and the limit itself is another;
 *  5. what he was told moves only after Telegram took it; production only; the key never in an address.
 *
 * The run goes through the real reads and writes against the in-memory database. Nothing leaves the machine.
 */

const TOKEN = ["EAA", "standintoken".repeat(4)].join("");
const RECRUITMENT = "1319071451278873";
const HANDSET = "477586495433549";
const APPROVALS = "900000000000001";
const SATO = "biz-1";
const NOW = new Date("2026-12-24T09:00:00.000Z");
const HOUR = 3_600_000;

const CALLS = (code: number) => ({ error_code: code, error_description: "WhatsApp Business calling cannot use SIP because it is not enabled", possible_solution: "Configure SIP" });

/** Meta's own answer for a number, in the shape read live on 24 Dec 2026. */
function metaAnswer(over: { quality?: string; limit?: string; number?: string; info?: string[]; errors?: unknown[]; account?: string; accountSending?: string } = {}) {
  const number = over.number ?? "AVAILABLE";
  const accountSending = over.accountSending ?? "AVAILABLE";
  const overall = [number, accountSending].includes("BLOCKED") ? "BLOCKED" : [number, accountSending].includes("LIMITED") ? "LIMITED" : "AVAILABLE";
  return {
    health_status: {
      can_send_message: overall,
      entities: [
        { can_receive_call_sip: "BLOCKED", can_send_message: number, entity_type: "PHONE_NUMBER", errors: [CALLS(138024)], id: "1", ...(over.info ? { additional_info: over.info } : {}) },
        { can_send_message: accountSending, entity_type: "WABA", errors: over.errors ?? [], id: "2" },
        { can_send_message: "AVAILABLE", entity_type: "BUSINESS", id: over.account ?? SATO },
        { can_receive_call_sip: "BLOCKED", can_send_message: "AVAILABLE", entity_type: "APP", errors: [CALLS(138025)], id: "4" },
      ],
    },
    id: "1",
    quality_rating: over.quality ?? "GREEN",
    whatsapp_business_manager_messaging_limit: over.limit ?? "TIER_250",
  };
}

const NAME_NOT_APPROVED = "Your display name has not been approved yet. Your message limit will increase after the display name is approved.";

function checkTheReading() {
  assert.deepEqual(
    readingOf(metaAnswer()),
    { accountId: SATO, limit: 250, quality: "high", reason: null, sending: "normal" } satisfies NumberReading,
    "a healthy number reads as healthy, although Meta lists calling errors beside it",
  );
  assert.equal(readingOf(metaAnswer({ info: [NAME_NOT_APPROVED], number: "LIMITED" })).reason, NAME_NOT_APPROVED, "the reason is Meta's, without the calling error Meta puts next to it");
  assert.equal(
    readingOf(metaAnswer({ accountSending: "BLOCKED", errors: [{ error_code: 141006, error_description: "There is an error with the payment method" }] })).reason,
    "There is an error with the payment method",
    "a fault on the business account is a reason too",
  );
  assert.equal(
    readingOf(metaAnswer({ errors: [{ error_code: 141000, error_description: "A note on a part that sends normally" }], info: [NAME_NOT_APPROVED], number: "LIMITED" })).reason,
    NAME_NOT_APPROVED,
    "only the part that is held back gives the reason",
  );
  assert.deepEqual([limitOf("TIER_250"), limitOf("TIER_2K"), limitOf("TIER_100K"), limitOf("TIER_UNLIMITED")], [250, 2000, 100_000, "unlimited"]);
  assert.deepEqual([limitOf("TIER_NOT_SET"), limitOf(undefined), limitOf("TIER_0"), limitOf("250")], [null, null, null, null], "a limit in unknown words is unread, never zero");
  assert.deepEqual(readingOf({}), { accountId: null, limit: null, quality: null, reason: null, sending: null }, "an empty answer is five things unread");
  assert.equal(readingOf(metaAnswer({ quality: "UNKNOWN" })).quality, null, "Meta's own UNKNOWN is no rating, not a low one");
  assert.ok(readingOf(metaAnswer({ info: ["very long reason ".repeat(60)], number: "LIMITED" })).reason!.length < 380, "a very long reason is cut at a word");

  const saved: NumberTold = { accountId: SATO, limit: "unlimited", near: 1, quality: "medium", reason: "x", sending: "limited" };
  assert.deepEqual(toldOf(JSON.parse(JSON.stringify(saved))), saved, "what is saved comes back as it was");
  assert.deepEqual(toldOf({ limit: -3, near: 9, quality: "toString", sending: 4 }), { accountId: null, limit: null, near: 0, quality: null, reason: null, sending: null });
  assert.equal(toldOf(null), null);
}

const LINE = { carries: "Satoslim order confirmations", displayNumber: "+20 10 98500699", label: "Recruitment line", phoneNumberId: RECRUITMENT };
const healthy: NumberReading = { accountId: SATO, limit: 250, quality: "high", reason: null, sending: "normal" };
const unread: NumberReading = { accountId: null, limit: null, quality: null, reason: null, sending: null };
const alone = (people: number | null) => ({ carries: [LINE.carries], labels: [LINE.label], people });

function checkTheNews() {
  const first = newsAbout({ account: alone(10), before: null, number: LINE, reading: healthy });
  assert.deepEqual(first.sentences, [], "a healthy number says nothing the first time");
  assert.deepEqual(first.told, { ...healthy, near: 0 });

  const low = newsAbout({ account: alone(10), before: first.told, number: LINE, reading: { ...healthy, quality: "medium" } });
  assert.equal(low.sentences.length, 1);
  assert.match(low.sentences[0], /from High to Medium/);
  assert.deepEqual(newsAbout({ account: alone(10), before: low.told, number: LINE, reading: { ...healthy, quality: "medium" } }).sentences, [], "the same news is never told twice");
  assert.match(newsAbout({ account: alone(10), before: low.told, number: LINE, reading: { ...healthy, quality: "low" } }).sentences[0], /from Medium to Low/);
  assert.match(newsAbout({ account: alone(10), before: low.told, number: LINE, reading: healthy }).sentences[0], /back up from Medium to High/);

  const held: NumberReading = { ...healthy, reason: NAME_NOT_APPROVED, sending: "limited" };
  const heldNews = newsAbout({ account: null, before: null, number: LINE, reading: held });
  assert.match(heldNews.sentences[0], /holding back .* display name has not been approved/, "a fault already there is told at the first reading");
  assert.equal(newsAbout({ account: null, before: null, number: LINE, reading: { ...healthy, sending: "stopped" } }).sentences.length, 1, "and so is one Meta gives no reason for");
  assert.deepEqual(newsAbout({ account: null, before: heldNews.told, number: LINE, reading: held }).sentences, []);
  assert.match(newsAbout({ account: null, before: heldNews.told, number: LINE, reading: { ...held, reason: "Payment is due" } }).sentences[0], /Meta's reason: Payment is due\.$/, "a second reason on a number already held back is news");
  assert.match(newsAbout({ account: null, before: heldNews.told, number: LINE, reading: { ...held, reason: null, sending: "stopped" } }).sentences[0], /stopped it from sending messages\. Meta gave no reason\./);
  assert.deepEqual(newsAbout({ account: null, before: heldNews.told, number: LINE, reading: healthy }).sentences, ["Meta lets it send normally again."]);

  const cut = newsAbout({ account: alone(10), before: { ...first.told, limit: 2000 }, number: LINE, reading: healthy });
  assert.match(cut.sentences[0], /^Meta cut .* from 2,000 people to 250 people\.$/);
  assert.match(newsAbout({ account: alone(10), before: { ...first.told, limit: "unlimited" }, number: LINE, reading: healthy }).sentences[0], /^Meta cut .* from any number of people to 250 people/);
  assert.match(newsAbout({ account: alone(10), before: first.told, number: LINE, reading: { ...healthy, limit: 2000 } }).sentences[0], /^Meta raised/);
  assert.deepEqual(newsAbout({ account: null, before: { ...first.told, limit: 2000 }, number: LINE, reading: healthy }).sentences, [], "a number that does not speak for its account never repeats the account's limit");

  // Meta not answering is never news, in either direction.
  const bad: NumberTold = { accountId: SATO, limit: 250, near: 1, quality: "low", reason: "Why", sending: "stopped" };
  const silent = newsAbout({ account: alone(null), before: bad, number: LINE, reading: unread });
  assert.deepEqual([silent.sentences, silent.told], [[], bad], "what Meta did not answer stays as it was told");
}

function checkNearTheLimit() {
  const level = (people: number, before: 0 | 1 | 2) => nearLimitLevel({ before, limit: 250, people });
  assert.deepEqual([level(174, 0), level(175, 0), level(249, 0), level(250, 0), level(400, 1)], [0, 1, 1, 2, 2], "70 percent is near, the limit is the limit");
  assert.deepEqual([level(160, 1), level(125, 1), level(124, 1), level(180, 2), level(124, 2)], [1, 1, 0, 2, 0], "it is quiet again only once the count has clearly fallen");

  const near = newsAbout({ account: alone(186), before: { ...healthy, near: 0 }, number: LINE, reading: healthy });
  assert.match(near.sentences[0], /messaged 186 different people in the last 24 hours, close to Meta's limit of 250\. .*Satoslim order confirmations would not go out/, "19 Dec 2026 would have been told");
  assert.deepEqual(newsAbout({ account: alone(190), before: near.told, number: LINE, reading: healthy }).sentences, [], "a busy day is one warning");
  assert.match(newsAbout({ account: alone(251), before: near.told, number: LINE, reading: healthy }).sentences[0], /messaged 251 .* Meta's limit is 250/);
  assert.deepEqual(newsAbout({ account: alone(5000), before: near.told, number: LINE, reading: { ...healthy, limit: "unlimited" } }).told.near, 0);
  assert.deepEqual(newsAbout({ account: alone(null), before: near.told, number: LINE, reading: healthy }).told.near, 1, "a count that failed is not a quiet day");
}

const template = (id: number, person: string, hoursAgo: number, over: Row = {}): Row => ({
  created_at: new Date(NOW.getTime() - hoursAgo * HOUR).toISOString(),
  id: `00000000-0000-4000-9000-${String(id).padStart(12, "0")}`,
  message_type: "template",
  ok: true,
  phone_number_id: RECRUITMENT,
  to_wa_id: person,
  ...over,
});

const ENV = {
  APP_ENV: "production",
  TELEGRAM_BOT_TOKEN: ["12345", "stand-in"].join(":"),
  WHATSAPP_ACCESS_TOKEN: TOKEN,
  WHATSAPP_APPROVALS_BUSINESS_ACCOUNT_ID: "waba-1",
  WHATSAPP_APPROVALS_PHONE_NUMBER_ID: APPROVALS,
  WHATSAPP_INBOX_HANDSET_PHONE_NUMBER_ID: "",
  WHATSAPP_INBOX_RECRUITMENT_PHONE_NUMBER_ID: "",
};

function world(templates: Row[] = [], telegram: () => number = () => 200): StandIn {
  return {
    outbound: (seen) => (seen.target === "api.telegram.org" ? { body: { ok: telegram() === 200, result: { message_id: 1 } }, status: telegram() } : null),
    tables: {
      approvals_whatsapp_messages: [],
      ats_whatsapp_outbound_messages: templates,
      employees: [{ hr_id: "HR-1", work_email: ADMIN_STANDING_EMAIL }],
      telegram_connections: [{ hr_id: "HR-1", status: "connected", telegram_chat_id: "77" }],
      whatsapp_number_health: [],
    },
  };
}

const told = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === "api.telegram.org").map((call) => String((call.body as { text?: string }).text ?? ""));
const inMemory = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>, env: Record<string, string> = ENV) =>
  withPostgrestStandIn(standIn, body, { env, resets: [clearAdminTelegramChatCache] });

type Answers = Record<string, unknown>;
const reads = (answers: Answers): Partial<WhatsAppNumberWarningDeps> => ({
  now: () => NOW,
  read: async (id) => (answers[id] === undefined ? null : readingOf(answers[id])),
});
const ALL_WELL: Answers = { [APPROVALS]: metaAnswer(), [HANDSET]: metaAnswer({ account: "biz-2", limit: "TIER_2K" }), [RECRUITMENT]: metaAnswer() };

async function checkTheRun() {
  // The day it went live: only the handset has news, told once, and the row remembers it.
  const held = { ...ALL_WELL, [HANDSET]: metaAnswer({ account: "biz-2", info: [NAME_NOT_APPROVED], limit: "TIER_2K", number: "LIMITED" }) };
  let standIn = world();
  await inMemory(standIn, async (seen) => {
    assert.deepEqual(await runWhatsAppNumberWarning(reads(held)), { answered: 3, asked: 3, ran: true, told: 1, waiting: 0 });
    assert.equal(told(seen).length, 1);
    assert.match(told(seen)[0], /^WhatsApp number warning\n\nHR handset \(\+20 11 59888247\)\n\nMeta is holding back/);
    await runWhatsAppNumberWarning(reads(held));
    assert.equal(told(seen).length, 1, "ten minutes later the same news is not told again");
    await runWhatsAppNumberWarning(reads({ ...held, [HANDSET]: undefined }));
    assert.equal(told(seen).length, 1, "a number Meta did not answer for is not news");
    await runWhatsAppNumberWarning(reads(ALL_WELL));
    assert.match(told(seen)[1], /Meta lets it send normally again\./);
    assert.ok(outboundCalls(seen).every((call) => call.target === "api.telegram.org"), "Telegram and nothing else: no email");
  });
  const handset = standIn.tables.whatsapp_number_health.find((row) => row.phone_number_id === HANDSET)!;
  assert.ok(handset.told_at, "the moment he was told is kept");
  assert.equal(standIn.tables.whatsapp_number_health.find((row) => row.phone_number_id === RECRUITMENT)!.told_at, undefined, "a number with nothing to tell has no such moment");

  // Telegram down: nothing is remembered, so it is told when Telegram is back.
  let status = 500;
  standIn = world([], () => status);
  await inMemory(standIn, async (seen) => {
    assert.deepEqual(await runWhatsAppNumberWarning(reads(held)), { answered: 3, asked: 3, ran: true, told: 0, waiting: 1 });
    assert.equal(standIn.tables.whatsapp_number_health.some((row) => row.phone_number_id === HANDSET), false, "news nobody took is not remembered as told");
    status = 200;
    const before = told(seen).length;
    assert.equal((await runWhatsAppNumberWarning(reads(held)) as { told: number }).told, 1);
    assert.equal(told(seen).length, before + 1);
  });

  // The limit is the account's: two numbers of one account are counted together, and it is told once.
  const busy = Array.from({ length: 170 }, (_, index) => template(index, `2010${index}`, 1 + (index % 20)));
  standIn = world([
    ...busy,
    template(900, "20100", 2), // the same person again
    template(901, "old", 25), // more than 24 hours ago
    template(902, "refused", 1, { ok: false }),
    template(903, "reply", 1, { message_type: "text" }),
    template(904, "other-account", 1, { phone_number_id: HANDSET }),
  ]);
  const reminder = (id: number, over: Row = {}): Row => ({
    contact_wa_id: `approver-${id}`, direction: "outbound", id: `00000000-0000-4000-9100-${String(id).padStart(12, "0")}`, phone_number_id: APPROVALS,
    sent_at: new Date(NOW.getTime() - HOUR).toISOString(), status: "read", template_name: "waiting", ...over,
  });
  standIn.tables.approvals_whatsapp_messages = [1, 2, 3, 4, 5].map((id) => reminder(id));
  standIn.tables.approvals_whatsapp_messages.push(reminder(6, { status: "failed" }), reminder(7, { direction: "inbound", template_name: null }));
  await inMemory(standIn, async (seen) => {
    assert.equal(await peopleMessagedSince([RECRUITMENT, APPROVALS], new Date(NOW.getTime() - 24 * HOUR)), 175, "different people, templates Meta took, this account, 24 hours");
    await runWhatsAppNumberWarning(reads(ALL_WELL));
    assert.equal(told(seen).length, 1, "the account's limit is told once, not once per number");
    assert.match(told(seen)[0], /Recruitment line .*messaged 175 different people .* Satoslim order confirmations and approval reminders would not go out .* shared by Recruitment line and Approvals line\./s);
    const cut = { ...ALL_WELL, [APPROVALS]: metaAnswer({ limit: "TIER_200" }), [RECRUITMENT]: metaAnswer({ limit: "TIER_200" }) };
    await runWhatsAppNumberWarning(reads({ ...cut, [RECRUITMENT]: undefined }));
    assert.equal(told(seen).length, 1, "when the first number is not answered for, the second does not speak in its place");
    await runWhatsAppNumberWarning(reads(cut));
    assert.equal(told(seen).length, 2, "the cut is told once the first number is answered for");
    assert.match(told(seen)[1], /from 250 people to 200 people/);
  });

  // A count that cannot be read is no count, and the rest is still told.
  standIn = world();
  standIn.failReads = { ats_whatsapp_outbound_messages: { body: { code: "57014", message: "timeout" }, status: 500 } };
  await inMemory(standIn, async (seen) => {
    await assert.doesNotReject(() => runWhatsAppNumberWarning(reads({ ...ALL_WELL, [RECRUITMENT]: metaAnswer({ quality: "RED" }) })));
    assert.equal(told(seen).length, 1);
    assert.match(told(seen)[0], /from High to Low/);
  });

  // What he was told cannot be read: the run stops and says nothing rather than tell everything again.
  standIn = world();
  standIn.failReads = { whatsapp_number_health: { body: { code: "57014", message: "timeout" }, status: 500 } };
  await inMemory(standIn, async (seen) => {
    await assert.rejects(() => runWhatsAppNumberWarning(reads(held)));
    assert.deepEqual(told(seen), []);
  });

  // Only production, and only once WhatsApp is connected.
  for (const [env, reason] of [[{ ...ENV, APP_ENV: "staging" }, "production only"], [{ ...ENV, WHATSAPP_ACCESS_TOKEN: "" }, "not connected"]] as const) {
    standIn = world();
    await inMemory(standIn, async (seen) => {
      assert.deepEqual(await runWhatsAppNumberWarning(reads(held)), { ran: false, reason });
      assert.deepEqual([outboundCalls(seen).length, writesTo(seen, "whatsapp_number_health").length], [0, 0]);
    }, env);
  }

  // Before the approvals number is set up there are two numbers.
  await inMemory(world(), async () => {
    assert.deepEqual(watchedWhatsAppNumbers().map((number) => number.label), ["Recruitment line", "HR handset"]);
  }, { ...ENV, WHATSAPP_APPROVALS_BUSINESS_ACCOUNT_ID: "" });
}

async function checkTheKey() {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = (answer: () => Response) => (async (url: string, init?: RequestInit) => {
    calls.push({ init, url: String(url) });
    return answer();
  }) as unknown as typeof fetch;
  assert.deepEqual(await readWhatsAppNumber(RECRUITMENT, TOKEN, fetcher(() => Response.json(metaAnswer()))), healthy);
  assert.ok(!calls[0].url.includes(TOKEN), "the key is never in an address");
  assert.equal(new Headers(calls[0].init?.headers).get("authorization"), `Bearer ${TOKEN}`);
  assert.equal(calls[0].init?.method ?? "GET", "GET", "nothing is ever changed on Meta");
  assert.ok(calls[0].init?.signal, "the read has an end");
  assert.equal(await readWhatsAppNumber(RECRUITMENT, TOKEN, fetcher(() => Response.json({ error: { message: "no" } }, { status: 400 }))), null);
  assert.equal(await readWhatsAppNumber(RECRUITMENT, TOKEN, fetcher(() => { throw new Error("dropped"); })), null, "a dropped connection is a number unread, not a crash");

  const route = stripComments(readFileSync("app/api/cron/recruitment-email-intake/route.ts", "utf8")).replace(/\s+/g, " ");
  assert.ok(route.includes("await runWhatsAppNumberWarning().catch("), "the ten-minute job runs it, and its failure is never the mailboxes'");
}

export async function runWhatsAppNumberWarningTests() {
  checkTheReading();
  checkTheNews();
  checkNearTheLimit();
  await checkTheRun();
  await checkTheKey();
}
