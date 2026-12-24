import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { ADMIN_STANDING_EMAIL, clearAdminTelegramChatCache } from "../src/lib/email/admin-telegram-mirror.ts";
import {
  accountToldOf,
  limitOf,
  nearLimitLevel,
  newsAboutAccount,
  newsAboutNumber,
  numberToldOf,
  readingOf,
  type AccountTold,
  type NumberReading,
  type NumberTold,
} from "../src/lib/whatsapp-inbox/number-warning-rules.ts";
import {
  forgetTakenWhatsAppWarnings,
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
 * display name nobody had approved, and on 20 Dec the Recruitment line had reached 178 people in 24 hours against a
 * limit of 250, past which Meta refuses the confirmations.
 *
 *  1. Meta's answer is read as it stands: calls over WhatsApp, which the company does not use, are never a reason, and a
 *     word this code does not know is unread, never a fall and never a zero;
 *  2. each change is told once, worse and back to normal, and a healthy first reading says nothing;
 *  3. the limit is the company account's: numbers sharing one are counted together, it is told once, and it goes on being
 *     watched while one of them, or all of them, are not answered for. Only what Meta delivered counts;
 *  4. one busy spell near the limit is one warning; reaching the limit is another, and again on another day;
 *  5. what he was told moves only after Telegram took it, and a message Telegram took is never sent twice because a save
 *     failed; one row's failure never stops the others; production only; the key never in an address.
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

  const number: NumberTold = { accountId: SATO, quality: "medium", reason: "x", sending: "limited" };
  assert.deepEqual(numberToldOf(JSON.parse(JSON.stringify(number))), number, "what is saved comes back as it was");
  const account: AccountTold = { limit: "unlimited", near: 1 };
  assert.deepEqual(accountToldOf(JSON.parse(JSON.stringify(account))), account);
  assert.deepEqual(numberToldOf({ quality: "toString", sending: 4 }), { accountId: null, quality: null, reason: null, sending: null });
  assert.deepEqual([accountToldOf({ limit: -3, near: 9 }), accountToldOf(null)], [{ limit: null, near: 0 }, { limit: null, near: 0 }]);
}

const healthy: NumberReading = { accountId: SATO, limit: 250, quality: "high", reason: null, sending: "normal" };
const unread: NumberReading = { accountId: null, limit: null, quality: null, reason: null, sending: null };

function checkANumber() {
  const say = (reading: NumberReading, before: NumberTold | null) => newsAboutNumber(reading, before).sentences;
  const first = newsAboutNumber(healthy, null);
  assert.deepEqual(first, { sentences: [], told: { accountId: SATO, quality: "high", reason: null, sending: "normal" } }, "a healthy number says nothing the first time");

  const medium = newsAboutNumber({ ...healthy, quality: "medium" }, first.told);
  assert.equal(medium.sentences.length, 1);
  assert.match(medium.sentences[0], /lowered its message quality from High to Medium/);
  assert.deepEqual(say({ ...healthy, quality: "medium" }, medium.told), [], "the same news is never told twice");
  assert.match(say({ ...healthy, quality: "low" }, medium.told)[0], /from Medium to Low/);
  assert.match(say(healthy, medium.told)[0], /back up from Medium to High/);
  assert.match(say({ ...healthy, quality: "medium" }, null)[0], /^Meta rates its message quality Medium/, "a first rating is not called a fall");

  const held: NumberReading = { ...healthy, reason: NAME_NOT_APPROVED, sending: "limited" };
  const told = newsAboutNumber(held, null);
  assert.match(told.sentences[0], /holding back .* display name has not been approved/, "a fault already there is told at the first reading");
  assert.equal(say({ ...healthy, sending: "stopped" }, null).length, 1, "and so is one Meta gives no reason for");
  assert.deepEqual(say(held, told.told), []);
  const bare = newsAboutNumber({ ...held, reason: null }, told.told);
  assert.deepEqual([bare.sentences, bare.told.reason], [[], NAME_NOT_APPROVED], "one answer without the reason is no news, and does not make the next one news");
  assert.match(say({ ...held, reason: "Payment is due" }, told.told)[0], /Meta's reason: Payment is due\.$/, "a second reason on a number already held back is news");
  const dated = newsAboutNumber({ ...held, reason: "Held until 12:40 on 24/12" }, null).told;
  assert.deepEqual(say({ ...held, reason: "Held until 12:50 on 25/12" }, dated), [], "the same reason with another hour in it is the same reason");
  assert.match(say({ ...held, reason: null, sending: "stopped" }, told.told)[0], /stopped it from sending messages\. Meta gave no reason\./);
  assert.deepEqual(say(healthy, told.told), ["Meta lets it send normally again."]);
  assert.equal(newsAboutNumber(healthy, told.told).told.reason, null);

  assert.match(say({ ...healthy, accountId: "biz-9", limit: 2000 }, first.told)[0], /under another company account\. The limit there is 2,000 people/);
  const bad: NumberTold = { accountId: SATO, quality: "low", reason: "Why", sending: "stopped" };
  assert.deepEqual(newsAboutNumber(unread, bad), { sentences: [], told: bad }, "what Meta did not answer stays as it was told");
}

function checkAnAccount() {
  const about = (limit: NumberReading["limit"], people: number | null, before: AccountTold | null) =>
    newsAboutAccount({ before, carries: ["Satoslim order confirmations"], limit, people });
  assert.deepEqual(about(250, 10, null), { sentences: [], told: { limit: 250, near: 0 } });
  assert.match(about(250, 10, { limit: 2000, near: 0 }).sentences[0], /^Meta cut .* from 2,000 people to 250 people\.$/);
  assert.match(about(250, 10, { limit: "unlimited", near: 0 }).sentences[0], /^Meta cut .* from any number of people to 250 people/);
  assert.match(about(2000, 10, { limit: 250, near: 0 }).sentences[0], /^Meta raised/);
  assert.deepEqual(about(null, null, { limit: 250, near: 1 }), { sentences: [], told: { limit: 250, near: 1 } }, "nothing read is nothing told, and a failed count is not a quiet day");

  const level = (people: number, before: 0 | 1 | 2) => nearLimitLevel({ before, limit: 250, people });
  assert.deepEqual([level(174, 0), level(175, 0), level(249, 0), level(250, 0), level(400, 1)], [0, 1, 1, 2, 2], "70 percent is near, the limit is the limit");
  assert.deepEqual([level(160, 1), level(125, 1), level(124, 1), level(160, 0)], [1, 1, 0, 0], "it is quiet again only once the count has clearly fallen");
  assert.deepEqual([level(230, 2), level(224, 2), level(124, 2)], [2, 1, 0], "the limit is left behind at 90 percent, so another day at it is told");

  const near = about(250, 178, { limit: 250, near: 0 });
  assert.match(near.sentences[0], /started chats with 178 different people in the last 24 hours, close to Meta's limit of 250\. .*Satoslim order confirmations would not go out/, "20 Dec 2026 would have been told");
  assert.deepEqual(about(250, 190, near.told).sentences, [], "a busy spell is one warning");
  const at = about(250, 251, near.told);
  assert.match(at.sentences[0], /251 different people .* and Meta's limit is 250/);
  assert.equal(about(250, 250, about(250, 200, at.told).told).sentences.length, 1, "reached again on another day");
  assert.match(about(null, 200, { limit: 250, near: 0 }).sentences[0], /200 different people/, "Phoenix's own count goes on while Meta is silent");
  assert.equal(about("unlimited", 5000, near.told).told.near, 0);
}

const sent = (id: number, person: string, hoursAgo: number, over: Row = {}): Row => ({
  contact_user_id: null,
  contact_wa_id: person,
  direction: "outbound",
  id: `00000000-0000-4000-9000-${String(id).padStart(12, "0")}`,
  phone_number_id: RECRUITMENT,
  sent_at: new Date(NOW.getTime() - hoursAgo * HOUR).toISOString(),
  status: "delivered",
  template_name: "order_confirmation",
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

function world(messages: Row[] = [], telegram: () => number = () => 200): StandIn {
  return {
    outbound: (seen) => (seen.target === "api.telegram.org" ? { body: { ok: telegram() === 200, result: { message_id: 1 } }, status: telegram() } : null),
    tables: {
      approvals_whatsapp_messages: [],
      employees: [{ hr_id: "HR-1", work_email: ADMIN_STANDING_EMAIL }],
      telegram_connections: [{ hr_id: "HR-1", status: "connected", telegram_chat_id: "77" }],
      whatsapp_inbox_messages: messages,
      whatsapp_number_health: [],
    },
  };
}

const told = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === "api.telegram.org").map((call) => String((call.body as { text?: string }).text ?? ""));
const inMemory = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>, env: Record<string, string> = ENV) =>
  withPostgrestStandIn(standIn, body, { env, resets: [clearAdminTelegramChatCache, forgetTakenWhatsAppWarnings] });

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
  const busy = Array.from({ length: 170 }, (_, index) => sent(index, `2010${index}`, 1 + (index % 20)));
  standIn = world([
    ...busy,
    sent(900, "20100", 2), // the same person again
    sent(901, "old", 25), // more than 24 hours ago
    sent(902, "refused", 1, { status: "failed" }), // Meta never delivered it, so Meta does not count it
    sent(903, "reply", 1, { template_name: null }), // inside an open chat
    sent(904, "wrote-to-us", 1, { direction: "inbound" }),
    sent(905, "other-account", 1, { phone_number_id: HANDSET }),
  ]);
  const reminder = (id: number, over: Row = {}) => sent(id, `approver-${id}`, 1, { phone_number_id: APPROVALS, template_name: "waiting", ...over });
  standIn.tables.approvals_whatsapp_messages = [1, 2, 3, 4].map((id) => reminder(id));
  standIn.tables.approvals_whatsapp_messages.push(reminder(5, { contact_user_id: "user-5", contact_wa_id: null }), reminder(6, { status: "failed" }));
  await inMemory(standIn, async (seen) => {
    assert.equal(await peopleMessagedSince([RECRUITMENT, APPROVALS], new Date(NOW.getTime() - 24 * HOUR)), 175, "different people, templates Meta delivered, this account, 24 hours");
    await runWhatsAppNumberWarning(reads(ALL_WELL));
    assert.equal(told(seen).length, 1, "the account's limit is told once, not once per number");
    assert.match(told(seen)[0], /Recruitment line and Approvals line \(they share one limit\)[\s\S]*with 175 different people[\s\S]*Satoslim order confirmations and approval reminders would not go out/);
    // The limit is cut while the first number is not answered for: the other one's answer is enough, and it is told once.
    const cut = { ...ALL_WELL, [APPROVALS]: metaAnswer({ limit: "TIER_200" }), [RECRUITMENT]: metaAnswer({ limit: "TIER_200" }) };
    await runWhatsAppNumberWarning(reads({ ...cut, [RECRUITMENT]: undefined }));
    assert.equal(told(seen).length, 2);
    assert.match(told(seen)[1], /from 250 people to 200 people/);
    await runWhatsAppNumberWarning(reads(cut));
    assert.equal(told(seen).length, 2, "and not again when the first number is back");
    // Meta answers for nothing at all: Phoenix's own count goes on.
    standIn.tables.whatsapp_inbox_messages.push(...Array.from({ length: 30 }, (_, index) => sent(1000 + index, `2011${index}`, 1)));
    await runWhatsAppNumberWarning(reads({}));
    assert.equal(told(seen).length, 3);
    assert.match(told(seen)[2], /with 205 different people .* and Meta's limit is 200/);
  });

  // A count that cannot be read is no count, and the rest is still told.
  standIn = world();
  standIn.failReads = { whatsapp_inbox_messages: { body: { code: "57014", message: "timeout" }, status: 500 } };
  await inMemory(standIn, async (seen) => {
    await assert.doesNotReject(() => runWhatsAppNumberWarning(reads({ ...ALL_WELL, [RECRUITMENT]: metaAnswer({ quality: "RED" }) })));
    assert.equal(told(seen).length, 1);
    assert.match(told(seen)[0], /from High to Low|rates its message quality Low/);
  });

  // One row that cannot be saved stops no other, the job hears of it, and a message Telegram took is not sent again.
  standIn = world(Array.from({ length: 180 }, (_, index) => sent(index, `2012${index}`, 1)));
  let broken = true;
  standIn.failWrites = {
    whatsapp_number_health: (seen) => (broken && (seen.body as Row).phone_number_id !== HANDSET ? { body: { code: "57014", message: "timeout" }, status: 500 } : null),
  };
  const two = { ...held, [RECRUITMENT]: metaAnswer({ quality: "RED" }) };
  await inMemory(standIn, async (seen) => {
    await assert.rejects(() => runWhatsAppNumberWarning(reads(two)));
    assert.equal(told(seen).length, 3, "the handset and the account are still told after the Recruitment line's row failed");
    assert.ok(standIn.tables.whatsapp_number_health.some((row) => row.phone_number_id === HANDSET));
    standIn.tables.whatsapp_inbox_messages.push(sent(1100, "one-more-buyer", 1));
    await assert.rejects(() => runWhatsAppNumberWarning(reads(two)));
    assert.equal(told(seen).length, 3, "ten minutes later nothing is sent again, not even with a new count in it");
    broken = false;
    await runWhatsAppNumberWarning(reads(two));
    await runWhatsAppNumberWarning(reads(two));
    assert.equal(told(seen).length, 3, "nor once the save works");
    assert.ok(standIn.tables.whatsapp_number_health.find((row) => row.phone_number_id === RECRUITMENT)!.told_at, "and he is recorded as told");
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
  checkANumber();
  checkAnAccount();
  await checkTheRun();
  await checkTheKey();
}
