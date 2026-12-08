import assert from "node:assert/strict";

import { closeSupportTicket, replyToSupportTicket, supportCairoClock, supportMessageView, takeSupportTicket, type SupportDeskActor } from "../src/lib/support-bot/admin.ts";
import type { SupportFix } from "../src/lib/support-bot/fix-store.ts";
import { liveSupportFixPorts } from "../src/lib/support-bot/fixes.ts";
import { SUPPORT_GUIDES, supportGuideFingerprint } from "../src/lib/support-bot/guides.ts";
import { invalidateSupportGuideApprovalsCache } from "../src/lib/support-bot/owner-store.ts";
import { claimOwedSupportMessage } from "../src/lib/support-bot/resend-store.ts";
import { runSupportResend } from "../src/lib/support-bot/resend.ts";
import {
  SUPPORT_RESEND_BATCH,
  SUPPORT_RESEND_CLAIM_MINUTES,
  SUPPORT_RESEND_FAILURES_PER_FIRE,
  SUPPORT_RESEND_MINUTES,
  parseSupportResendPayload,
  supportMessageIsFromDesk,
  supportResendPlan,
  supportResendVerdict,
  supportSendProblem,
  type SupportResendButton,
  type SupportResendKind,
  type SupportResendLater,
} from "../src/lib/support-bot/rules.ts";
import { getSupportConversation, invalidateSupportWordingCache, listSupportMessages, recordSupportMessage } from "../src/lib/support-bot/store.ts";
import { SUPPORT_WATCH_STATE_SETTING, runSupportWatch, supportWatchHourStamp } from "../src/lib/support-bot/watch.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type RpcAnswer, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — a lost reply is sent again later (owner, 8 Dec 2026: "make Phoenix Support send a lost
// reply again later"; his answers: for "1 hour", and "Both" — the bot's replies and the typed ones).
//
// The sender tries a message three times inside about 18 seconds. A Telegram unwell for longer used to lose
// the reply for good. Run here against the in-memory PostgREST (tests/support/postgrest-stand-in.ts): the
// real desk, the real store and the real watch part, with Telegram the one thing answered by hand.
//
//   1. The rules: what is kept, for how long, and when a lost message stops being worth sending.
//   2. A typed reply Telegram would not take is kept as it was offered, stays owed while Telegram is still
//      unwell, reaches the person on a later fire, and then marks its ticket answered — once.
//   3. What ends it: its hour, the conversation going on without it, a refusal that will not clear, a person
//      who may no longer be served, a guide page no longer approved, and anything unreadable.
//   4. One fire sends a message, never two.
//   5. A ticket's messages keep their order, and a fire stops after three that Telegram again did not take.
//   6. A dry run sends nothing and writes nothing.
//   7. The buttons go out again as they were, the watch runs it on every fire, and its log line is counts.
// ─────────────────────────────────────────────────────────────────────────────

const SUPPORT_KEY = "test-only-support-bot-key";
const OPTIONS = { env: { TELEGRAM_SUPPORT_BOT_TOKEN: SUPPORT_KEY }, resets: [invalidateSupportWordingCache, invalidateSupportGuideApprovalsCache] };

const MINUTE = 60_000;
/** 11:00 in Cairo on a Tuesday. */
const NOW = Date.parse("2026-12-08T09:00:00.000Z");
const iso = (at: number) => new Date(at).toISOString();

const PERSON = { chat: "900003", hrId: "ZZ-9003", name: "Test Person Three" };
const OTHER = { chat: "900004", hrId: "ZZ-9004", name: "Test Person Four" };
const OWNER = { hrId: "ZZ-9001", name: "Test Person One" };
const TICKET_A = "7c1d0000-0000-4000-8000-00000000000a";
const TICKET_B = "7c1d0000-0000-4000-8000-00000000000b";
const TICKET_C = "7c1d0000-0000-4000-8000-00000000000c";
const NO_SUCH_TICKET = "7c1d0000-0000-4000-8000-00000000000f";
const SLOW = "Too Many Requests: retry after 30";

// ── Telegram, answered by hand ──

type Sent = { chat_id?: unknown; reply_markup?: unknown; text?: unknown };
type Telegram = { answer: "blocked" | "slow_down" | "takes"; took: Sent[] };

/** Telegram as the stand-in's `outbound`: every message offered is recorded, then answered as `answer` says. */
function telegramOf(telegram: Telegram) {
  return (seen: Seen): RpcAnswer | null => {
    if (seen.target !== "api.telegram.org") return null;
    telegram.took.push((seen.body ?? {}) as Sent);
    if (telegram.answer === "takes") return { body: { ok: true, result: { message_id: 4242 } }, status: 200 };
    // A wait past ten seconds ends the sender's own tries at once (telegram-api.ts), so one offer is one call.
    if (telegram.answer === "slow_down") return { body: { description: SLOW, error_code: 429, ok: false, parameters: { retry_after: 30 } }, status: 429 };
    return { body: { description: "Forbidden: bot was blocked by the user", error_code: 403, ok: false }, status: 403 };
  };
}

// ── The rows ──

function ticket(id: string, values: Row = {}): Row {
  return {
    chat_id: PERSON.chat,
    closed_at: null,
    context: { coach: null },
    created_at: iso(NOW - 3 * 60 * MINUTE),
    handed_over_at: iso(NOW - 2 * 60 * MINUTE),
    handover_reason: "other_topic",
    hr_id: PERSON.hrId,
    id,
    language: "en",
    last_message_at: iso(NOW - 2 * 60 * MINUTE),
    last_message_preview: "Where do I find my payslip?",
    person_name: PERSON.name,
    solved: null,
    status: "handed_over",
    summary: "Something the bot has no answer for: Where do I find my payslip?",
    ticket_number: 1000 + Number.parseInt(id.slice(-1), 16),
    topic: "other",
    unread_for_owner: 0,
    ...values,
  };
}

type Owed = {
  at?: number;
  buttons?: SupportResendButton[][] | null;
  claimedAt?: number | null;
  id: string;
  kind?: SupportResendKind;
  payload?: unknown;
  text?: string;
  ticket?: string;
  tries?: number;
  until?: number;
  wordingKey?: string | null;
};

/** A message Telegram did not take 20 minutes ago, kept to be offered again. */
function owed(values: Owed): Row {
  const kind = values.kind ?? "turn";
  const at = values.at ?? NOW - 20 * MINUTE;
  const text = values.text ?? `The words of ${values.id}.`;
  return {
    author: kind === "reply" ? "owner" : "bot",
    body: text,
    conversation_id: values.ticket ?? TICKET_A,
    created_at: iso(at),
    direction: "out",
    id: values.id,
    kind: "text",
    resend_claimed_at: values.claimedAt == null ? null : iso(values.claimedAt),
    resend_payload: values.payload !== undefined ? values.payload : { buttons: values.buttons ?? null, kind, text },
    resend_tries: values.tries ?? 0,
    resend_until: iso(values.until ?? at + SUPPORT_RESEND_MINUTES * MINUTE),
    resent_at: null,
    send_error: SLOW,
    sent_by_hr_id: kind === "reply" ? OWNER.hrId : null,
    telegram_message_id: null,
    wording_key: values.wordingKey !== undefined ? values.wordingKey : kind === "reply" ? "owner_reply" : null,
  };
}

/** Something said on a ticket after the lost message. */
function said(values: { at?: number; author: "bot" | "owner" | "person"; id: string; lost?: boolean; ticket?: string; wordingKey?: string | null }): Row {
  return {
    author: values.author,
    body: `What ${values.id} said.`,
    conversation_id: values.ticket ?? TICKET_A,
    created_at: iso(values.at ?? NOW - 5 * MINUTE),
    direction: values.author === "person" ? "in" : "out",
    id: values.id,
    kind: "text",
    send_error: values.lost ? "Forbidden: bot was blocked by the user" : null,
    sent_by_hr_id: values.author === "owner" ? OWNER.hrId : null,
    wording_key: values.wordingKey ?? (values.author === "owner" ? "owner_reply" : null),
  };
}

function world(input: { approvals?: Row[]; messages: Row[]; people?: Row[]; settings?: Row[]; tickets?: Row[] }, telegram: Telegram): StandIn {
  return {
    outbound: telegramOf(telegram),
    tables: {
      app_auth_users: input.people ?? [
        { hr_id: PERSON.hrId, is_active: true, is_test_persona: false, login_id: "test.three", name: PERSON.name, role: "Employee" },
        { hr_id: OTHER.hrId, is_active: true, is_test_persona: false, login_id: "test.four", name: OTHER.name, role: "Employee" },
        { hr_id: OWNER.hrId, is_active: true, is_test_persona: false, login_id: "test.owner", name: OWNER.name, role: "Super Admin" },
      ],
      audit_logs: [],
      employees: [],
      support_bot_conversations: input.tickets ?? [ticket(TICKET_A), ticket(TICKET_B), ticket(TICKET_C, { chat_id: OTHER.chat, hr_id: OTHER.hrId, person_name: OTHER.name })],
      support_bot_guide_approvals: input.approvals ?? [],
      support_bot_messages: input.messages,
      support_bot_settings: input.settings ?? [],
      support_bot_wording: [],
    },
  };
}

const row = (standIn: StandIn, id: string): Row => {
  const found = standIn.tables.support_bot_messages?.find((candidate) => candidate.id === id);
  assert.ok(found, `control: the message ${id} is in the table`);
  return found;
};
/** What a row still holds of the resend: [still owed, payload kept, Telegram's reason, delivered late]. */
const state = (standIn: StandIn, id: string) => {
  const found = row(standIn, id);
  return { late: found.resent_at != null, owed: found.resend_until != null, payload: found.resend_payload != null, reason: found.send_error ?? null };
};
const GIVEN_UP = { late: false, owed: false, payload: false, reason: SLOW };
const STILL_OWED = { late: false, owed: true, payload: true, reason: SLOW };
const DELIVERED = { late: true, owed: false, payload: false, reason: null };

/** One fire of the resend against a world, at `NOW` unless told otherwise. */
async function fire(standIn: StandIn, options: { dryRun?: boolean; now?: number } = {}) {
  let result: Awaited<ReturnType<typeof runSupportResend>> | null = null;
  const seen = await withPostgrestStandIn(
    standIn,
    async () => {
      result = await runSupportResend({ dryRun: options.dryRun, now: new Date(options.now ?? NOW) });
    },
    OPTIONS,
  );
  assert.ok(result, "control: the fire answered");
  return { result: result as Awaited<ReturnType<typeof runSupportResend>>, seen };
}

// ── 1. The rules ──

function testTheRules() {
  assert.deepEqual(
    [SUPPORT_RESEND_MINUTES, SUPPORT_RESEND_BATCH, SUPPORT_RESEND_FAILURES_PER_FIRE, SUPPORT_RESEND_CLAIM_MINUTES],
    [60, 20, 3, 5],
    "🔴 HEADLINE 1: a lost reply is offered again for ONE HOUR (his answer of 8 Dec 2026) — twenty a fire, a fire stops after three Telegram did not take, a claim is another fire's for five minutes",
  );

  // What is kept.
  const at = new Date(NOW);
  const buttons: SupportResendButton[][] = [[{ data: "s:yes", kind: "tap", label: "Yes" }], [{ kind: "link", label: "Open Phoenix", url: "https://phoenix.example.test/x" }]];
  assert.deepEqual(
    supportResendPlan({ error: SLOW, mayPass: true, ok: false } as { mayPass?: true; ok: boolean }, { buttons, kind: "turn", text: "Open Payslips." }, at),
    { buttons, kind: "turn", text: "Open Payslips.", until: iso(NOW + 60 * MINUTE) },
    "a message that failed in a way that can clear is kept whole — its words, its buttons, and one hour from now",
  );
  assert.equal(supportResendPlan({ ok: true }, { kind: "reply", text: "Open Payslips." }, at), null, "a delivered message owes nothing");
  assert.equal(
    supportResendPlan({ ok: false }, { kind: "reply", text: "Open Payslips." }, at),
    null,
    "🔴 HEADLINE 1: a refusal that would only come back the same (a blocked bot, a missing chat, no key) is never kept to be sent again",
  );
  assert.equal(supportResendPlan({ mayPass: true, ok: false }, { kind: "note", text: "   " }, at), null, "nothing to send is nothing owed");
  assert.equal(supportResendPlan({ mayPass: true, ok: false }, { kind: "note", text: "Closed." }, at)?.buttons, null);

  // What is read back: nothing unreadable is ever sent.
  assert.deepEqual(parseSupportResendPayload({ buttons, kind: "turn", text: "Open Payslips." }), { buttons, kind: "turn", text: "Open Payslips." });
  assert.deepEqual(parseSupportResendPayload({ kind: "reply", text: "Hello." }), { buttons: null, kind: "reply", text: "Hello." });
  for (const [why, value] of [
    ["nothing", null],
    ["a list", [{ kind: "turn", text: "x" }]],
    ["a kind this desk does not know", { kind: "broadcast", text: "x" }],
    ["no words", { kind: "turn", text: "  " }],
    ["words that are not text", { kind: "turn", text: 7 }],
    ["buttons that are not rows", { buttons: "yes", kind: "turn", text: "x" }],
    ["a row that is not a list", { buttons: [{ kind: "tap" }], kind: "turn", text: "x" }],
    ["a button with no label", { buttons: [[{ data: "s:yes", kind: "tap" }]], kind: "turn", text: "x" }],
    ["a tap with nothing to send", { buttons: [[{ kind: "tap", label: "Yes" }]], kind: "turn", text: "x" }],
    ["a link with no address", { buttons: [[{ kind: "link", label: "Open" }]], kind: "turn", text: "x" }],
    ["a button of no known kind", { buttons: [[{ kind: "pay", label: "Pay" }]], kind: "turn", text: "x" }],
  ] as const) {
    assert.equal(parseSupportResendPayload(value), null, `a kept message that is ${why} is not sent`);
  }

  // Who the desk is.
  assert.equal(supportMessageIsFromDesk({ author: "owner", sentByHrId: null, wordingKey: "owner_reply" }), true);
  assert.equal(supportMessageIsFromDesk({ author: "bot", sentByHrId: "ZZ-9001", wordingKey: "closed_by_owner" }), true, "a note a named person sent is the desk's");
  for (const key of ["fix_approved_phone", "fix_rejected", "fix_undone"]) assert.equal(supportMessageIsFromDesk({ author: "bot", sentByHrId: null, wordingKey: key }), true, `${key} is the desk's`);
  for (const key of ["guide_payslip", "solved_question", "fix_asked", null]) assert.equal(supportMessageIsFromDesk({ author: "bot", sentByHrId: null, wordingKey: key }), false, `${key} is the bot's own turn`);

  // When a lost message stops being worth sending.
  const until = iso(NOW + 40 * MINUTE);
  const now = new Date(NOW);
  const person: SupportResendLater = { author: "person", delivered: true, direction: "in", fromDesk: false };
  const botTurn: SupportResendLater = { author: "bot", delivered: true, direction: "out", fromDesk: false };
  const typed: SupportResendLater = { author: "owner", delivered: true, direction: "out", fromDesk: true };
  const typedLost: SupportResendLater = { ...typed, delivered: false };
  const note: SupportResendLater = { author: "bot", delivered: true, direction: "out", fromDesk: true };
  const noteLost: SupportResendLater = { ...note, delivered: false };
  const table: Array<[SupportResendKind, string, SupportResendLater[], "moved_on" | "send"]> = [
    ["turn", "nothing happened since", [], "send"],
    ["turn", "the person wrote or tapped again", [person], "moved_on"],
    ["turn", "another message of the bot's own arrived (one answer is often two messages)", [botTurn], "send"],
    ["turn", "a typed reply reached them", [typed], "moved_on"],
    ["turn", "a note from the desk reached them", [note], "moved_on"],
    ["turn", "a typed reply that also did not arrive", [typedLost], "send"],
    ["reply", "nothing happened since", [], "send"],
    ["reply", "the person wrote meanwhile (his words still answer them)", [person, botTurn], "send"],
    ["reply", "a later typed reply reached them", [typed], "moved_on"],
    ["reply", "a later typed reply that did not arrive either", [typedLost], "send"],
    ["reply", "a desk note reached them (it is not his answer)", [note], "send"],
    ["note", "nothing happened since", [], "send"],
    ["note", "the person wrote meanwhile", [person, botTurn], "send"],
    ["note", "a later message from the desk reached them", [note], "moved_on"],
    ["note", "a typed reply reached them", [typed], "moved_on"],
    ["note", "a later desk note that did not arrive either", [noteLost], "send"],
  ];
  for (const [kind, what, later, verdict] of table) {
    assert.equal(supportResendVerdict({ kind, later, now, until }), verdict, `🔴 HEADLINE 1: a lost ${kind} when ${what} → ${verdict}`);
  }
  for (const kind of ["turn", "reply", "note"] as const) {
    assert.equal(supportResendVerdict({ kind, later: [], now: new Date(NOW + 40 * MINUTE), until }), "expired", `🔴 HEADLINE 1: at its hour a lost ${kind} is no longer sent — the last try starts before it`);
    assert.equal(supportResendVerdict({ kind, later: [], now: new Date(NOW + 40 * MINUTE - 1), until }), "send");
    assert.equal(supportResendVerdict({ kind, later: [], now, until: "not a time" }), "expired", "an hour that cannot be read has passed");
  }

  // What he reads while it is still owed: he chose that the notice says so, so that he never types it twice.
  const trying = { untilText: "12:05" };
  assert.equal(
    supportSendProblem(SLOW, trying),
    "Telegram asked the bot to slow down. Phoenix Support keeps trying until 12:05, so do not send it again.",
    "🔴 HEADLINE 1: while a lost reply is still being offered the notice says so, with the time the tries end, and says NOT to send it again",
  );
  assert.equal(supportSendProblem("Telegram did not answer: the request timed out.", trying), "Telegram did not answer. Phoenix Support keeps trying until 12:05, so do not send it again.");
  assert.equal(supportSendProblem("Bad Gateway", trying), 'Telegram answered with a fault of its own: "Bad Gateway". Phoenix Support keeps trying until 12:05, so do not send it again.');
  assert.equal(supportSendProblem(SLOW, { untilText: null }), "Telegram asked the bot to slow down. Phoenix Support keeps trying for the next hour, so do not send it again.");
  assert.equal(supportSendProblem(SLOW), "Telegram asked the bot to slow down. Send it again in a minute.", "once nothing is trying any more the notice is the old one: sending it again is his to do");
  assert.equal(supportSendProblem(SLOW, null), "Telegram asked the bot to slow down. Send it again in a minute.");
  assert.equal(
    supportSendProblem("Forbidden: bot was blocked by the user", trying),
    "The person has blocked the bot on Telegram, so nothing reaches them there.",
    "a refusal that will not clear never promises another try",
  );
  assert.equal(supportCairoClock("2026-12-08T09:05:00.000Z"), "11:05", "the time the tries end is told on the Cairo clock");
}

// ── 2. A typed reply, lost and then delivered late ──

async function testATypedReplyArrivesLate() {
  const telegram: Telegram = { answer: "slow_down", took: [] };
  const standIn = world({ messages: [] }, telegram);
  const owner: SupportDeskActor = { hrId: OWNER.hrId, loginId: "test.owner", name: OWNER.name, role: "owner" };
  const words = "Open the portal, then Payslips.";

  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // Tickets here are dated by the test's own clock; this one is answered on the real one.
      const started = Date.now();
      const answer = await replyToSupportTicket({ actor: owner, conversationId: TICKET_A, text: words });
      assert.equal(answer.delivered, false);
      assert.equal(answer.unrecorded, false);
      assert.match(
        String(answer.error),
        /^Telegram asked the bot to slow down\. Phoenix Support keeps trying until \d\d:\d\d, so do not send it again\.$/,
        "🔴 HEADLINE 2: the Not delivered notice says Phoenix Support keeps trying, until when, and not to send it again",
      );
      assert.equal(telegram.took.length, 1, "control: the reply was offered to Telegram once");
      const offered = String(telegram.took[0]!.text);
      assert.ok(offered.includes(words) && offered !== words, "control: what went out is his words under his name");

      const kept = standIn.tables.support_bot_messages![0]!;
      // The column's own default in the database (`resend_tries integer not null default 0`), which the stand-in does not know.
      kept.resend_tries ??= 0;
      assert.deepEqual(
        kept.resend_payload,
        { buttons: null, kind: "reply", text: offered },
        "🔴 HEADLINE 2: a typed reply Telegram would not take is kept exactly as it was offered — the rendered words, not a text to be written again",
      );
      const hour = Date.parse(String(kept.resend_until)) - started;
      assert.ok(hour >= 60 * MINUTE && hour < 61 * MINUTE, `it is owed for one hour (${Math.round(hour / 1000)} s)`);
      assert.equal(kept.send_error, SLOW, "the row keeps Telegram's own reason");
      assert.equal((await getSupportConversation(TICKET_A))?.answeredAt, null, "control: a reply that reached nobody leaves the ticket waiting");

      // The thread says so too, in the same words.
      const [first] = await listSupportMessages(TICKET_A);
      const waiting = supportMessageView(TICKET_A, first!, new Date(started + MINUTE));
      assert.match(String(waiting.sendError), /keeps trying until \d\d:\d\d, so do not send it again\.$/);
      assert.equal(waiting.lateAtText, null);
      assert.equal(
        supportMessageView(TICKET_A, first!, new Date(started + 61 * MINUTE)).sendError,
        "Telegram asked the bot to slow down. Send it again in a minute.",
        "🔴 HEADLINE 2: past its hour the notice never promises a try that can no longer start",
      );

      // Ten minutes on Telegram is still unwell: offered, not taken, still owed.
      const stillUnwell = await runSupportResend({ now: new Date(started + 10 * MINUTE) });
      assert.deepEqual(stillUnwell, { delivered: 0, dryRun: false, ended: 0, owed: 1, stillOwed: 1, waiting: 0 });
      assert.equal(telegram.took.length, 2);
      assert.deepEqual([kept.resend_tries, kept.resend_claimed_at, kept.resend_until != null, kept.send_error], [1, null, true, SLOW], "it stays owed, its try counted and its claim let go for the next fire");
      assert.equal((await getSupportConversation(TICKET_A))?.answeredAt, null);

      // Twenty minutes on Telegram takes it.
      telegram.answer = "takes";
      const arrived = await runSupportResend({ now: new Date(started + 20 * MINUTE) });
      assert.deepEqual(arrived, { delivered: 1, dryRun: false, ended: 0, owed: 1, stillOwed: 0, waiting: 0 }, "🔴 HEADLINE 2: a lost reply reaches the person on a later fire of the watch");
      assert.equal(telegram.took.length, 3);
      assert.deepEqual(
        [telegram.took[2]!.chat_id, telegram.took[2]!.text],
        [PERSON.chat, offered],
        "🔴 HEADLINE 2: what arrives late is what was offered then, word for word, in the person's own chat",
      );
      assert.deepEqual(
        [kept.send_error, kept.resend_until, kept.resend_payload, kept.resend_claimed_at, kept.telegram_message_id, typeof kept.resent_at],
        [null, null, null, null, "4242", "string"],
        "delivered: no longer a failure, nothing more owed, and what was kept to send it is emptied",
      );
      const answeredAt = (await getSupportConversation(TICKET_A))?.answeredAt;
      assert.equal(answeredAt, kept.resent_at, "🔴 HEADLINE 2: his words reached the person, so the ticket stops being repeated to him as waiting");

      const [late] = await listSupportMessages(TICKET_A);
      const view = supportMessageView(TICKET_A, late!);
      assert.equal(view.sendError, null);
      assert.ok(view.lateAtText, "the thread says it was delivered late, and when");

      // And it is never sent a second time.
      const after = outboundCalls(seen).length;
      assert.deepEqual(await runSupportResend({ now: new Date(started + 30 * MINUTE) }), { delivered: 0, dryRun: false, ended: 0, owed: 0, stillOwed: 0, waiting: 0 });
      assert.equal(outboundCalls(seen).length, after, "🔴 HEADLINE 2: a reply that arrived is never offered again");
    },
    OPTIONS,
  );

  // What the store keeps is decided by the failure, never by the caller alone.
  const plan = { buttons: null, kind: "note" as const, text: "Closed.", until: iso(NOW + 60 * MINUTE) };
  const delivered = world({ messages: [] }, { answer: "takes", took: [] });
  await withPostgrestStandIn(
    delivered,
    async () => {
      await recordSupportMessage({ author: "bot", body: "Closed.", conversationId: TICKET_A, direction: "out", kind: "text", resend: plan, sendError: null });
      await recordSupportMessage({ author: "bot", body: "Closed.", conversationId: TICKET_A, direction: "out", kind: "text", resend: plan, sendError: SLOW });
      await recordSupportMessage({ author: "bot", body: "Closed.", conversationId: TICKET_A, direction: "out", kind: "text", sendError: "Forbidden: bot was blocked by the user" });
    },
    OPTIONS,
  );
  assert.deepEqual(
    delivered.tables.support_bot_messages!.map((kept) => kept.resend_until ?? null),
    [null, plan.until, null],
    "🔴 HEADLINE 2: only a message that did not go out is ever owed — a delivered one is not, whatever the caller handed in",
  );
}

// The desk's notes are owed too ("Both": everything the desk and the bot say on a ticket, not his typed words alone).
async function testTheDesksNotesAreOwedToo() {
  const telegram: Telegram = { answer: "slow_down", took: [] };
  const standIn = world({ messages: [] }, telegram);
  const owner: SupportDeskActor = { hrId: OWNER.hrId, loginId: "test.owner", name: OWNER.name, role: "owner" };
  const fix: SupportFix = {
    chatId: PERSON.chat,
    conversationId: TICKET_A,
    createdAt: iso(NOW),
    decidedAt: iso(NOW),
    decidedByHrId: OWNER.hrId,
    field: "mobile_number",
    hrId: PERSON.hrId,
    id: "7c1d0000-0000-4000-8000-0000000000f1",
    language: "en",
    newValue: null,
    oldValue: null,
    personName: PERSON.name,
    status: "rejected",
    undoneAt: null,
    undoneByHrId: null,
    undoUntil: null,
    valuesWipedAt: null,
  };

  await withPostgrestStandIn(
    standIn,
    async () => {
      const started = Date.now();
      const taken = await takeSupportTicket({ actor: owner, conversationId: TICKET_B });
      const closed = await closeSupportTicket({ actor: owner, conversationId: TICKET_B, solved: true });
      for (const [what, answer] of [
        ["I'll handle it", taken],
        ["Close", closed],
      ] as const) {
        assert.equal(answer.delivered, false);
        assert.match(String(answer.error), /keeps trying until \d\d:\d\d, so do not send it again\.$/, `🔴 HEADLINE 2: “${what}” whose note Telegram did not take says Phoenix Support keeps trying`);
      }
      assert.equal(await liveSupportFixPorts().tell(fix, "fix_rejected"), false, "control: the correction's outcome did not arrive either");

      const kept = standIn.tables.support_bot_messages!;
      assert.deepEqual(
        kept.map((message) => [message.conversation_id, message.wording_key, (message.resend_payload as Row | null)?.kind ?? null, (message.resend_payload as Row | null)?.text ?? null]),
        [
          [TICKET_B, "owner_handling", "note", telegram.took[0]!.text],
          [TICKET_B, "closed_by_owner", "note", telegram.took[1]!.text],
          [TICKET_A, "fix_rejected", "note", telegram.took[2]!.text],
        ],
        "🔴 HEADLINE 2: a note from the desk that Telegram did not take — somebody is on it, the ticket was closed, a correction's outcome — is kept as it was offered, as a note",
      );
      assert.ok(Array.isArray((kept[2]!.resend_payload as Row).buttons), "the correction's “Talk to Omar Gawish” button is kept with it");
      for (const message of kept) message.resend_tries ??= 0; // the column's default in the database

      telegram.answer = "takes";
      assert.deepEqual(await runSupportResend({ now: new Date(started + 10 * MINUTE) }), { delivered: 3, dryRun: false, ended: 0, owed: 3, stillOwed: 0, waiting: 0 });
      assert.deepEqual(
        telegram.took.slice(3).map((sent) => sent.text),
        telegram.took.slice(0, 3).map((sent) => sent.text),
        "🔴 HEADLINE 2: and each reaches the person later, word for word and in the order it was said — on a ticket that was closed meanwhile too",
      );
      assert.ok(telegram.took[5]!.reply_markup, "with its button");
      assert.equal((await getSupportConversation(TICKET_B))?.answeredAt, null, "a note is not an answer: only his typed words mark a ticket answered");
    },
    OPTIONS,
  );
}

// ── 3. What ends a lost message ──

async function testWhatEndsIt() {
  // Its hour. The message is 61 minutes old.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ messages: [owed({ at: NOW - 61 * MINUTE, id: "m-old" }), owed({ at: NOW - 59 * MINUTE, id: "m-young", ticket: TICKET_B })] }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(result, { delivered: 1, dryRun: false, ended: 1, owed: 2, stillOwed: 0, waiting: 0 });
    assert.deepEqual(state(standIn, "m-old"), GIVEN_UP, "🔴 HEADLINE 3: past its hour a lost message is given up — it stays on its ticket as not delivered, with nothing kept to send");
    assert.deepEqual(state(standIn, "m-young"), DELIVERED, "control: a minute inside its hour it is still sent");
    assert.deepEqual(telegram.took.map((sent) => sent.text), ["The words of m-young."], "🔴 and nothing an hour old reaches anybody");
  }

  // The conversation went on without it.
  const cases: Array<{ ends: boolean; kind: SupportResendKind; later: Row[]; tickets?: Row[]; what: string }> = [
    { ends: true, kind: "turn", later: [said({ author: "person", id: "p-1" })], what: "the bot's answer, after the person wrote again on the ticket" },
    { ends: false, kind: "turn", later: [said({ author: "bot", id: "b-1", wordingKey: "solved_question" })], what: "the bot's answer, when its own second message did arrive" },
    { ends: true, kind: "turn", later: [said({ author: "owner", id: "o-1" })], what: "the bot's answer, after his typed reply reached them" },
    { ends: false, kind: "turn", later: [said({ author: "owner", id: "o-1", lost: true })], what: "the bot's answer, when his typed reply did not arrive either" },
    { ends: false, kind: "turn", later: [said({ at: NOW - 30 * MINUTE, author: "person", id: "p-0" })], what: "the bot's answer, when the person's message is the one BEFORE it" },
    {
      ends: true,
      kind: "turn",
      later: [said({ author: "person", id: "p-2", ticket: TICKET_B })],
      tickets: [ticket(TICKET_A), ticket(TICKET_B, { last_message_at: iso(NOW - 5 * MINUTE) })],
      what: "the bot's answer, after the person wrote again on ANOTHER ticket of their chat",
    },
    {
      ends: false,
      kind: "turn",
      later: [said({ author: "bot", id: "b-2", ticket: TICKET_B })],
      tickets: [ticket(TICKET_A), ticket(TICKET_B, { last_message_at: iso(NOW - 5 * MINUTE) })],
      what: "the bot's answer, when their other ticket only heard from the bot",
    },
    {
      ends: false,
      kind: "turn",
      later: [said({ author: "person", id: "p-3", ticket: TICKET_C })],
      tickets: [ticket(TICKET_A), ticket(TICKET_C, { chat_id: OTHER.chat, hr_id: OTHER.hrId, last_message_at: iso(NOW - 5 * MINUTE) })],
      what: "the bot's answer, when it is somebody else who wrote",
    },
    { ends: false, kind: "reply", later: [said({ author: "person", id: "p-4" })], what: "his typed reply, after the person wrote again — his words still answer them" },
    { ends: true, kind: "reply", later: [said({ author: "owner", id: "o-2" })], what: "his typed reply, after a later typed reply reached them" },
    { ends: false, kind: "note", later: [said({ author: "person", id: "p-5" })], what: "a desk note, after the person wrote again" },
    { ends: true, kind: "note", later: [said({ author: "bot", id: "n-1", wordingKey: "fix_undone" })], what: "a desk note, after a later desk note reached them" },
  ];
  for (const entry of cases) {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ messages: [owed({ id: "m-1", kind: entry.kind }), ...entry.later], tickets: entry.tickets }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(
      [result.ended, result.delivered, telegram.took.length],
      entry.ends ? [1, 0, 0] : [0, 1, 1],
      `🔴 HEADLINE 3: ${entry.what} → ${entry.ends ? "it is given up and never sent" : "it is still sent"}`,
    );
    assert.deepEqual(state(standIn, "m-1"), entry.ends ? GIVEN_UP : DELIVERED);
  }

  // A refusal that will not clear.
  {
    const telegram: Telegram = { answer: "blocked", took: [] };
    const standIn = world({ messages: [owed({ id: "m-1" })] }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(result, { delivered: 0, dryRun: false, ended: 1, owed: 1, stillOwed: 0, waiting: 0 });
    assert.deepEqual(
      state(standIn, "m-1"),
      { late: false, owed: false, payload: false, reason: "Forbidden: bot was blocked by the user" },
      "🔴 HEADLINE 3: a later try the person's Telegram refuses for good ends it, and the ticket shows the new reason",
    );
    assert.equal((await fire(standIn)).result.owed, 0, "and it is not offered again");
    assert.equal(telegram.took.length, 1);
  }

  // Somebody who may no longer be served, a guide page no longer approved, and anything unreadable.
  const guide = SUPPORT_GUIDES[0]!;
  const approved = [{ approved_fingerprint: supportGuideFingerprint(guide), body_ar: null, body_en: null, guide_key: guide.key }];
  const gone: Array<{ approvals?: Row[]; ends: boolean; message: Row; people?: Row[]; what: string }> = [
    { ends: true, message: owed({ id: "m-1" }), people: [{ hr_id: PERSON.hrId, is_active: false, is_test_persona: false, name: PERSON.name }], what: "a person whose login was switched off" },
    { ends: true, message: owed({ id: "m-1" }), people: [{ hr_id: PERSON.hrId, is_active: true, is_test_persona: true, name: PERSON.name }], what: "a test account" },
    { ends: true, message: owed({ id: "m-1", wordingKey: `guide_${guide.key}` }), what: "a guide page he has not approved (or withdrew since)" },
    { approvals: [{ ...approved[0], approved_fingerprint: "an-older-text" }], ends: true, message: owed({ id: "m-1", wordingKey: `guide_${guide.key}` }), what: "a guide page rewritten since he approved it" },
    { approvals: approved, ends: false, message: owed({ id: "m-1", wordingKey: `guide_${guide.key}` }), what: "a guide page that is still approved" },
    { ends: true, message: owed({ id: "m-1", payload: { kind: "turn", text: "" } }), what: "a kept message with no words" },
    { ends: true, message: owed({ id: "m-1", payload: null }), what: "a kept message with nothing kept" },
    { ends: true, message: owed({ id: "m-1", ticket: NO_SUCH_TICKET }), what: "a message whose ticket is gone" },
  ];
  for (const entry of gone) {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ approvals: entry.approvals, messages: [entry.message], people: entry.people }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(
      [result.ended, result.delivered, telegram.took.length],
      entry.ends ? [1, 0, 0] : [0, 1, 1],
      `🔴 HEADLINE 3: ${entry.what} → ${entry.ends ? "nothing is sent, and it is given up" : "it is sent"}`,
    );
    assert.deepEqual(state(standIn, "m-1"), entry.ends ? GIVEN_UP : DELIVERED);
  }
}

// ── 4. One fire sends a message, never two ──

async function testOneFireSendsItNeverTwo() {
  // Another fire started on it two minutes ago and may still be inside its tries.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ messages: [owed({ claimedAt: NOW - 2 * MINUTE, id: "m-busy", tries: 1 }), owed({ claimedAt: NOW - 6 * MINUTE, id: "m-stale", ticket: TICKET_B, tries: 1 })] }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(result, { delivered: 1, dryRun: false, ended: 0, owed: 2, stillOwed: 0, waiting: 1 });
    assert.deepEqual(
      telegram.took.map((sent) => sent.text),
      ["The words of m-stale."],
      "🔴 HEADLINE 4: a message another fire started on two minutes ago is left alone; one whose fire died six minutes ago is taken up again",
    );
    assert.deepEqual([row(standIn, "m-busy").resend_tries, row(standIn, "m-busy").resend_claimed_at], [1, iso(NOW - 2 * MINUTE)], "and the other fire's claim is not touched");
    assert.deepEqual(state(standIn, "m-busy"), STILL_OWED);
  }

  // The claim itself: the count of tries is moved from the value this fire read, or not at all.
  {
    const standIn = world({ messages: [owed({ id: "m-1", tries: 1 })] }, { answer: "takes", took: [] });
    await withPostgrestStandIn(
      standIn,
      async () => {
        assert.equal(await claimOwedSupportMessage({ id: "m-1", tries: 0 }, iso(NOW)), false, "🔴 HEADLINE 4: a fire that read the count before another moved it cannot take the message");
        assert.deepEqual([row(standIn, "m-1").resend_tries, row(standIn, "m-1").resend_claimed_at], [1, null], "and it changes nothing");
        assert.equal(await claimOwedSupportMessage({ id: "m-1", tries: 1 }, iso(NOW)), true);
        assert.deepEqual([row(standIn, "m-1").resend_tries, row(standIn, "m-1").resend_claimed_at], [2, iso(NOW)]);
        assert.equal(await claimOwedSupportMessage({ id: "m-1", tries: 1 }, iso(NOW)), false, "the same read cannot take it twice");
        row(standIn, "m-1").resend_until = null;
        assert.equal(await claimOwedSupportMessage({ id: "m-1", tries: 2 }, iso(NOW)), false, "a message that stopped being owed in between is nobody's to send");
      },
      OPTIONS,
    );
  }

  // Two fires read the same row; the other one claims it between this fire's read and its own claim.
  {
    const telegram: Telegram = { answer: "takes", took: [] };
    const standIn = world({ messages: [owed({ id: "m-1" })] }, telegram);
    let raced = false;
    standIn.failWrites = {
      support_bot_messages: () => {
        if (!raced) {
          raced = true;
          Object.assign(row(standIn, "m-1"), { resend_claimed_at: iso(NOW), resend_tries: 1 });
        }
        return null;
      },
    };
    const { result, seen } = await fire(standIn);
    assert.equal(raced, true, "control: the other fire got in first");
    assert.deepEqual(result, { delivered: 0, dryRun: false, ended: 0, owed: 1, stillOwed: 0, waiting: 1 });
    assert.equal(telegram.took.length, 0, "🔴 HEADLINE 4: two fires that read the same message do not both send it — the one that lost the claim sends nothing");
    assert.equal(writesTo(seen, "support_bot_messages").length, 1, "its one write is the claim that took nothing");
    assert.deepEqual(state(standIn, "m-1"), STILL_OWED, "and the message is still the other fire's to deliver");
  }
}

// ── 5. A ticket's messages keep their order, and a fire stops after three ──

async function testOrderAndTheStop() {
  // One answer is two messages: the page, then "did that solve it?". A second ticket has one of its own.
  {
    const telegram: Telegram = { answer: "slow_down", took: [] };
    const standIn = world(
      {
        messages: [
          owed({ at: NOW - 20 * MINUTE, id: "a-page", text: "The page." }),
          owed({ at: NOW - 20 * MINUTE + 1000, id: "a-question", text: "Did that solve it?" }),
          owed({ at: NOW - 19 * MINUTE, id: "b-answer", text: "Another ticket's answer.", ticket: TICKET_B }),
        ],
      },
      telegram,
    );
    const first = await fire(standIn);
    assert.deepEqual(first.result, { delivered: 0, dryRun: false, ended: 0, owed: 3, stillOwed: 2, waiting: 1 });
    assert.deepEqual(
      telegram.took.map((sent) => sent.text),
      ["The page.", "Another ticket's answer."],
      "🔴 HEADLINE 5: once a ticket's message is left owed, its later ones wait — “did that solve it?” is never offered ahead of the answer it asks about",
    );
    assert.equal(row(standIn, "a-question").resend_tries, 0, "the one that waited was not tried");

    telegram.answer = "takes";
    telegram.took = [];
    const second = await fire(standIn, { now: NOW + 10 * MINUTE });
    assert.deepEqual(second.result, { delivered: 3, dryRun: false, ended: 0, owed: 3, stillOwed: 0, waiting: 0 });
    assert.deepEqual(telegram.took.map((sent) => sent.text), ["The page.", "Did that solve it?", "Another ticket's answer."], "🔴 HEADLINE 5: and they arrive in the order they were said, oldest first");
  }

  // Telegram is still unwell: five people are owed a message each.
  {
    const telegram: Telegram = { answer: "slow_down", took: [] };
    const ids = ["1", "2", "3", "4", "5"];
    const tickets = ids.map((n) => ticket(`7c1d0000-0000-4000-8000-00000000001${n}`));
    const standIn = world({ messages: ids.map((n, index) => owed({ at: NOW - (20 - index) * MINUTE, id: `m-${n}`, ticket: `7c1d0000-0000-4000-8000-00000000001${n}` })), tickets }, telegram);
    const { result } = await fire(standIn);
    assert.deepEqual(result, { delivered: 0, dryRun: false, ended: 0, owed: 5, stillOwed: 3, waiting: 2 });
    assert.equal(telegram.took.length, 3, "🔴 HEADLINE 5: a fire stops offering after three messages Telegram again did not take — the rest wait for the next fire");
    assert.deepEqual(ids.map((n) => row(standIn, `m-${n}`).resend_tries), [1, 1, 1, 0, 0]);
    for (const n of ids) assert.deepEqual(state(standIn, `m-${n}`), STILL_OWED, "and none of them is given up for it");
  }
}

// ── 6. A dry run ──

async function testADryRunWritesNothing() {
  const telegram: Telegram = { answer: "takes", took: [] };
  const standIn = world({ messages: [owed({ id: "m-send" }), owed({ at: NOW - 61 * MINUTE, id: "m-old", ticket: TICKET_B }), owed({ claimedAt: NOW - MINUTE, id: "m-busy", ticket: TICKET_C, tries: 1 })] }, telegram);
  const before = structuredClone(standIn.tables);
  const { result, seen } = await fire(standIn, { dryRun: true });
  assert.deepEqual(result, { delivered: 1, dryRun: true, ended: 1, owed: 3, stillOwed: 0, waiting: 1 }, "a dry run reports what a fire would do");
  assert.equal(telegram.took.length, 0, "🔴 HEADLINE 6: a dry run sends nothing");
  assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "🔴 HEADLINE 6: and writes nothing — not even the giving up");
  assert.deepEqual(standIn.tables, before);
}

// ── 7. The buttons, the watch, and the log line ──

async function logged<T>(body: () => Promise<T>): Promise<{ lines: string; value: T }> {
  const lines: string[] = [];
  const real = { error: console.error, log: console.log };
  const keep = (...parts: unknown[]) => {
    lines.push(parts.map(String).join(" "));
  };
  console.error = keep;
  console.log = keep;
  try {
    const value = await body();
    await new Promise((resolve) => setImmediate(resolve));
    return { lines: lines.join("\n"), value };
  } finally {
    console.error = real.error;
    console.log = real.log;
  }
}

async function testTheButtonsTheWatchAndTheLog() {
  const buttons: SupportResendButton[][] = [
    [
      { data: "s:yes", kind: "tap", label: "Yes, solved" },
      { data: "s:no", kind: "tap", label: "Still not working" },
    ],
    [{ kind: "link", label: "Open Phoenix", url: "https://phoenix.example.test/employee-portals/payslips" }],
  ];
  const telegram: Telegram = { answer: "takes", took: [] };
  const standIn = world(
    {
      messages: [owed({ buttons, id: "m-1", text: "A reply with the secret word marmalade in it." })],
      // This hour's own work is already claimed, so the fire is one of the three that are not the first of their hour.
      settings: [{ setting_key: SUPPORT_WATCH_STATE_SETTING, value: { lastHour: supportWatchHourStamp(new Date(NOW)) } }],
    },
    telegram,
  );

  let watch: Awaited<ReturnType<typeof runSupportWatch>> | null = null;
  const { lines } = await logged(async () => {
    await withPostgrestStandIn(
      standIn,
      async () => {
        watch = await runSupportWatch({ now: new Date(NOW) });
      },
      OPTIONS,
    );
  });
  const outcome = watch as Awaited<ReturnType<typeof runSupportWatch>> | null;
  assert.ok(outcome, "control: the watch answered");
  assert.equal(outcome.hourly, null, "control: this fire was not the first of its hour");
  assert.deepEqual(
    outcome.resend,
    { delivered: 1, dryRun: false, ended: 0, owed: 1, stillOwed: 0, waiting: 0 },
    "🔴 HEADLINE 7: the watch offers the lost replies again on EVERY fire, not once an hour — a lost reply waits minutes, never for the next hour",
  );
  assert.deepEqual(outcome.failed, [], "and no part of the fire failed");

  assert.deepEqual(
    telegram.took[0]!.reply_markup,
    {
      inline_keyboard: [
        [
          { callback_data: "s:yes", text: "Yes, solved" },
          { callback_data: "s:no", text: "Still not working" },
        ],
        [{ text: "Open Phoenix", url: "https://phoenix.example.test/employee-portals/payslips" }],
      ],
    },
    "🔴 HEADLINE 7: a lost message goes out again with the buttons it was first offered with",
  );
  assert.deepEqual(state(standIn, "m-1"), DELIVERED);
  assert.equal((await withStandInConversation(standIn, TICKET_A))?.answeredAt ?? null, null, "the bot's own late answer does not mark the ticket answered: only his typed words do");

  const line = lines.split("\n").find((entry) => entry.includes("support_bot_resend"));
  assert.ok(line, "the fire leaves one log line");
  assert.ok(/"delivered":\s*"?1\b/.test(line) && /"owed":\s*"?1\b/.test(line), "it names the counts");
  for (const secret of [PERSON.chat, PERSON.hrId, PERSON.name, "marmalade", "m-1", TICKET_A]) {
    assert.ok(!lines.includes(secret), `🔴 HEADLINE 7: the log names counts and nothing else — not "${secret}"`);
  }

  // A fire with nothing owed says nothing and sends nothing.
  const quiet = world({ messages: [said({ author: "person", id: "p-1" })] }, { answer: "takes", took: [] });
  const silent = await logged(() => fire(quiet));
  assert.deepEqual(silent.value.result, { delivered: 0, dryRun: false, ended: 0, owed: 0, stillOwed: 0, waiting: 0 });
  assert.ok(!silent.lines.includes("support_bot_resend"), "nothing owed, nothing logged");
  assert.equal(outboundCalls(silent.value.seen).length, 0);
}

/** A ticket read through the real store, in a stand-in run of its own. */
async function withStandInConversation(standIn: StandIn, id: string) {
  let found: Awaited<ReturnType<typeof getSupportConversation>> = null;
  await withPostgrestStandIn(
    standIn,
    async () => {
      found = await getSupportConversation(id);
    },
    OPTIONS,
  );
  return found as Awaited<ReturnType<typeof getSupportConversation>>;
}

export async function runSupportBotResendTests() {
  testTheRules();
  await testATypedReplyArrivesLate();
  await testTheDesksNotesAreOwedToo();
  await testWhatEndsIt();
  await testOneFireSendsItNeverTwo();
  await testOrderAndTheStop();
  await testADryRunWritesNothing();
  await testTheButtonsTheWatchAndTheLog();
}
