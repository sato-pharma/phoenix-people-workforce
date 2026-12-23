import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GET as chatsGet } from "../app/api/admin/support-bot/chats/route.ts";
import { supportCairoTime } from "../src/lib/support-bot/admin.ts";
import { supportChatSections, supportChatsOf } from "../src/lib/support-bot/all-chats.ts";
import { SUPPORT_ADMIN_API } from "../src/lib/support-bot/rules.ts";
import { invalidateSupportHelpAudienceCache, invalidateSupportWordingCache, type SupportConversation, type SupportMessage } from "../src/lib/support-bot/store.ts";
import { stripComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, RATE_LIMIT_ALLOWS, outboundCalls, withPostgrestStandIn, writesTo, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the All chats tab, called for real against the in-memory database.
//
// Owner, 6 Dec 2026: "I want in the admin account a page that have every chat and every reply to be
// separated chat by chat." He chose what one chat is: ONE PERSON, with a line where each ticket begins.
//
//   1. One chat a PERSON — across two Telegrams and an HR id typed two ways — and every person who
//      ever wrote is on the list, whatever state their tickets are in. The list hands the browser no
//      HR id and no Telegram number.
//   2. A person's chat is EVERY message of EVERY ticket of theirs, in the order it was said, each
//      under the ticket it was said on; nobody else's message is ever in it.
//   3. Opening a chat marks THAT person's tickets as read with one narrow write that touches nothing
//      the bot is in the middle of, and it is made before the messages are read.
//   4. A read that failed is an error — never an empty list that looks like "nobody has written".
//   5. Nothing is cut: a chat longer than one page of rows, and a list longer than one, are whole.
// ─────────────────────────────────────────────────────────────────────────────

const OWNER = { hrId: "B-10", role: "Super Admin" };
const RESETS = { env: DEV_AUTH_ENV, resets: [invalidateSupportHelpAudienceCache, invalidateSupportWordingCache] };
const BROKEN: Failure = { body: { code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" }, status: 500 };

// Mona wrote from two Telegrams; her second ticket was saved with her HR id typed in lower case.
const MONA_FIRST = "a1000000-0000-4000-8000-000000000001";
const MONA_WAITING = "a1000000-0000-4000-8000-000000000003";
const MONA_LATER = "a1000000-0000-4000-8000-000000000004";
const KARIM_WAITING = "b2000000-0000-4000-8000-000000000002";
const KARIM_SILENT = "b2000000-0000-4000-8000-000000000005";
const NOBODY = "c3000000-0000-4000-8000-000000000009";
const MONA_HR = "REP-77";
const KARIM_HR = "REP-88";
const TELEGRAMS = ["880011", "880022", "880033"];

const M = {
  first: "d0000000-0000-4000-8000-000000000001",
  firstAnswer: "d0000000-0000-4000-8000-000000000002",
  karim: "d0000000-0000-4000-8000-000000000003",
  waitingPhoto: "d0000000-0000-4000-8000-000000000004",
  waitingHandover: "d0000000-0000-4000-8000-000000000005",
  later: "d0000000-0000-4000-8000-000000000006",
  laterAnswer: "d0000000-0000-4000-8000-000000000007",
  ownerReply: "d0000000-0000-4000-8000-000000000008",
};

/** What the bot is in the middle of on Mona's waiting ticket. Opening her chat must leave it exactly as it is. */
const MID_CHAT = { coach: { stage: "awaiting_details", step: 2 }, followUpAckAt: "2026-12-05T08:06:00.000Z", lastSaid: "the pharmacy moved", ownerNoticeAt: "2026-12-05T08:05:00.000Z" };

function ticket(values: { chat: string; created: string; hr: string; id: string; last: string; name: string | null; number: number; preview?: string; status: string; unread?: number } & Row): Row {
  const { chat, created, hr, id, last, name, number, preview, status, unread, ...rest } = values;
  return { chat_id: chat, context: {}, created_at: created, hr_id: hr, id, language: "en", last_message_at: last, last_message_preview: preview ?? null, person_name: name, status, ticket_number: number, unread_for_owner: unread ?? 0, ...rest };
}

function said(values: { at: string; author: string; body: string | null; id: string; on: string } & Row): Row {
  const { at, author, body, id, on, ...rest } = values;
  return { author, body, conversation_id: on, created_at: at, direction: author === "person" ? "in" : "out", id, kind: "text", ...rest };
}

function world(): StandIn {
  return {
    rpc: { ...RATE_LIMIT_ALLOWS },
    tables: {
      support_bot_conversations: [
        ticket({ chat: TELEGRAMS[0]!, closed_at: "2026-12-01T08:10:00.000Z", closed_by: "person", created: "2026-12-01T08:00:00.000Z", hr: MONA_HR, id: MONA_FIRST, last: "2026-12-01T08:10:00.000Z", name: "Mona Adel", number: 1001, solved: true, status: "closed" }),
        ticket({ chat: TELEGRAMS[1]!, created: "2026-12-02T09:00:00.000Z", hr: KARIM_HR, id: KARIM_WAITING, last: "2026-12-02T10:00:00.000Z", name: "Karim Samy", number: 1002, status: "handed_over", unread: 1 }),
        ticket({ chat: TELEGRAMS[2]!, context: structuredClone(MID_CHAT), created: "2026-12-05T08:00:00.000Z", handed_over_at: "2026-12-05T08:05:00.000Z", hr: MONA_HR.toLowerCase(), id: MONA_WAITING, last: "2026-12-06T09:00:00.000Z", name: "Mona Adel Hassan", number: 1003, preview: "You: I will call the pharmacy", status: "handed_over", unread: 2 }),
        ticket({ chat: TELEGRAMS[0]!, created: "2026-12-05T20:00:00.000Z", hr: MONA_HR, id: MONA_LATER, last: "2026-12-05T20:02:00.000Z", name: null, number: 1004, status: "open" }),
        ticket({ chat: TELEGRAMS[1]!, created: "2026-12-06T10:00:00.000Z", hr: KARIM_HR, id: KARIM_SILENT, last: "2026-12-06T10:00:00.000Z", name: "Karim Samy", number: 1005, status: "open" }),
      ],
      // Deliberately not in the order they were said: the chat is put in order by time, never by row order.
      support_bot_messages: [
        said({ at: "2026-12-06T09:00:00.000Z", author: "owner", body: "I will call the pharmacy", id: M.ownerReply, on: MONA_WAITING }),
        said({ at: "2026-12-05T20:02:00.000Z", author: "bot", body: "Open the List and press Validate.", id: M.laterAnswer, on: MONA_LATER }),
        said({ at: "2026-12-02T10:00:00.000Z", author: "person", body: "My plan did not save", id: M.karim, on: KARIM_WAITING }),
        said({ at: "2026-12-01T08:00:00.000Z", author: "person", body: "How do I validate a clinic?", id: M.first, on: MONA_FIRST }),
        said({ at: "2026-12-05T08:05:00.000Z", author: "bot", body: "Passed to the HR Manager.", id: M.waitingHandover, on: MONA_WAITING }),
        said({ at: "2026-12-05T20:00:00.000Z", author: "person", body: "Another question", id: M.later, on: MONA_LATER }),
        said({ at: "2026-12-01T08:10:00.000Z", author: "bot", body: "Glad it worked.", id: M.firstAnswer, on: MONA_FIRST }),
        said({ at: "2026-12-05T08:00:00.000Z", author: "person", body: null, id: M.waitingPhoto, kind: "photo", on: MONA_WAITING, picture_text: "A closed shutter", telegram_file_id: "photo-file" }),
      ],
    },
  };
}

function ask(path: string, who: { hrId: string; role: string } | null = OWNER): Request {
  return new Request(`http://localhost:3000${SUPPORT_ADMIN_API}${path}`, {
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", ...(who ? { "x-phoenix-hr-id": who.hrId, "x-phoenix-role": who.role } : {}) },
    method: "GET",
  });
}

type Chat = { key: string; lastMessageAtText: string | null; lastMessagePreview: string | null; personName: string; tickets: number; unread: number; waiting: number };
type Line = { author: string; body: string | null; fileUrl: string | null; id: string; pictureText: string | null };
type Section = { continued: boolean; messages: Line[]; ticket: { id: string; personName: string; status: string; ticket: string; unread: number } };
type Board = { chats?: Chat[]; success?: boolean; thread?: { chat: Chat; firstWroteAtText: string | null; messageCount: number; sections: Section[] } | null };

async function read(path: string): Promise<{ board: Board; raw: string; status: number }> {
  const response = await chatsGet(ask(path));
  const raw = await response.text();
  return { board: JSON.parse(raw) as Board, raw, status: response.status };
}

const conversationRow = (standIn: StandIn, id: string) => standIn.tables.support_bot_conversations!.find((row) => row.id === id)!;

async function testOneChatAPersonAndTheWholeOfIt() {
  const standIn = world();
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // 1. The list.
      const before = JSON.stringify(standIn.tables);
      const list = await read("/chats");
      assert.equal(list.status, 200, `the Super Admin opens All chats (got ${list.status} ${list.raw})`);
      assert.deepEqual(
        list.board.chats?.map((chat) => ({ key: chat.key, name: chat.personName, tickets: chat.tickets, unread: chat.unread, waiting: chat.waiting })),
        [
          { key: KARIM_WAITING, name: "Karim Samy", tickets: 2, unread: 1, waiting: 1 },
          { key: MONA_FIRST, name: "Mona Adel Hassan", tickets: 3, unread: 2, waiting: 1 },
        ],
        "🔴 HEADLINE 1: one chat a PERSON — Mona's three tickets, from two Telegrams and an HR id typed two ways, are one chat; closed, waiting and still-with-the-bot tickets all count; whoever wrote last is first; the name is the one on her newest named ticket",
      );
      assert.equal(list.board.thread, null, "no chat is opened until one is asked for");
      assert.equal(list.board.chats?.[1]?.lastMessagePreview, "You: I will call the pharmacy", "the list line is the person's most recent message, from whichever ticket it was on");
      assert.equal(list.board.chats?.[1]?.lastMessageAtText, supportCairoTime("2026-12-06T09:00:00.000Z"), "with its time on Cairo's clock, written by the server");
      for (const secret of [MONA_HR, MONA_HR.toLowerCase(), KARIM_HR, ...TELEGRAMS]) {
        assert.ok(!list.raw.includes(secret), `🔴 HEADLINE 1: the list hands the browser no HR id and no Telegram number (${secret})`);
      }
      assert.equal(JSON.stringify(standIn.tables), before, "reading the list changes nothing");
      assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "and writes nothing");

      // 2 and 3. Her chat, opened by ANY one of her tickets — here her newest, which is not the list's key.
      const mark = seen.length;
      const opened = await read(`/chats?chat=${MONA_LATER}`);
      assert.equal(opened.status, 200, `a chat opens (got ${opened.status} ${opened.raw})`);
      const thread = opened.board.thread;
      assert.ok(thread, "the chat came back");
      assert.deepEqual(
        thread.sections.map((section) => ({ continued: section.continued, said: section.messages.map((line) => line.id), ticket: section.ticket.ticket })),
        [
          { continued: false, said: [M.first, M.firstAnswer], ticket: "PS-1001" },
          { continued: false, said: [M.waitingPhoto, M.waitingHandover], ticket: "PS-1003" },
          { continued: false, said: [M.later, M.laterAnswer], ticket: "PS-1004" },
          { continued: true, said: [M.ownerReply], ticket: "PS-1003" },
        ],
        "🔴 HEADLINE 2: every message of every ticket of hers, in the order it was said, each under the ticket it was said on — and a ticket that spoke again after another one opened comes back marked as continuing",
      );
      assert.ok(!opened.raw.includes(M.karim) && !opened.raw.includes("My plan did not save"), "🔴 HEADLINE 2: nobody else's message is in her chat — not Karim's, by its id or by its words");
      assert.equal(thread.messageCount, 7, "the count the header shows is the messages on the page");
      assert.deepEqual({ key: thread.chat.key, name: thread.chat.personName, tickets: thread.chat.tickets }, { key: MONA_LATER, name: "Mona Adel Hassan", tickets: 3 }, "the chat answers to the key it was asked with, so the screen shows the chat it opened");
      assert.equal(thread.firstWroteAtText, supportCairoTime("2026-12-01T08:00:00.000Z"), "the header says when she first wrote: her first ticket's time");
      const photo = thread.sections[1]!.messages[0]!;
      assert.deepEqual(
        { fileUrl: photo.fileUrl, pictureText: photo.pictureText },
        { fileUrl: `${SUPPORT_ADMIN_API}/file?ticket=${MONA_WAITING}&message=${M.waitingPhoto}`, pictureText: "A closed shutter" },
        "a picture opens from the ticket it was sent on, with what the bot read in it",
      );
      for (const secret of [MONA_HR, MONA_HR.toLowerCase(), KARIM_HR, ...TELEGRAMS]) {
        assert.ok(!opened.raw.includes(secret), `the chat hands the browser no HR id and no Telegram number (${secret})`);
      }

      // 3. Opening it is reading it — hers, and only hers.
      const since = seen.slice(mark);
      const writes = writesTo(since, "support_bot_conversations");
      assert.equal(since.filter((entry) => entry.kind === "write").length, 1, "opening a chat makes ONE write");
      assert.deepEqual(Object.keys(writes[0]!.body as Row).sort(), ["unread_for_owner", "updated_at"], "🔴 HEADLINE 3: the write is the unread count and nothing else — never the ticket's saved state");
      assert.deepEqual(
        { id: writes[0]!.params.get("id"), lastMessageAt: writes[0]!.params.get("last_message_at") },
        { id: `eq.${MONA_WAITING}`, lastMessageAt: "eq.2026-12-06T09:00:00.000Z" },
        "🔴 HEADLINE 3: it names one ticket, and only as that ticket stood when it was read",
      );
      assert.equal(conversationRow(standIn, MONA_WAITING).unread_for_owner, 0, "🔴 HEADLINE 3: her waiting ticket reads as read");
      assert.deepEqual(conversationRow(standIn, MONA_WAITING).context, MID_CHAT, "🔴 HEADLINE 3: what the bot was in the middle of on that ticket is exactly as it was");
      assert.equal(conversationRow(standIn, MONA_WAITING).status, "handed_over", "reading a ticket does not move it: it still waits for him on the Chats tab");
      assert.equal(conversationRow(standIn, KARIM_WAITING).unread_for_owner, 1, "🔴 HEADLINE 3: Karim's unread message is still unread — nobody opened his chat");
      const lastMessageRead = since.map((entry) => entry.kind === "read" && entry.table === "support_bot_messages").lastIndexOf(true);
      assert.ok(lastMessageRead >= 0 && lastMessageRead < since.indexOf(writes[0]!), "🔴 HEADLINE 3: a ticket is marked read only AFTER its messages were read");
      assert.deepEqual(
        opened.board.chats?.map((chat) => ({ name: chat.personName, unread: chat.unread })),
        [
          { name: "Karim Samy", unread: 1 },
          { name: "Mona Adel Hassan", unread: 0 },
        ],
        "and the list in the same answer already says so",
      );
      assert.ok(thread.sections.every((section) => section.ticket.unread === 0));

      // A second look writes nothing: there is nothing left to mark.
      const again = seen.length;
      await read(`/chats?chat=${MONA_FIRST}`);
      assert.equal(seen.slice(again).filter((entry) => entry.kind === "write").length, 0, "a chat with nothing unread is opened without a write");

      // A ticket nothing was said on still has its line.
      const karim = (await read(`/chats?chat=${KARIM_SILENT}`)).board.thread;
      assert.deepEqual(
        karim?.sections.map((section) => ({ said: section.messages.length, ticket: section.ticket.ticket })),
        [
          { said: 1, ticket: "PS-1002" },
          { said: 0, ticket: "PS-1005" },
        ],
        "a ticket nothing was said on still gets its line, where it was opened",
      );

      // A chat that is not there: the list is still whole, and nothing is looked up for a key that is not an id.
      for (const key of [NOBODY, "not-a-ticket", "REP-77"]) {
        const from = seen.length;
        const missing = await read(`/chats?chat=${encodeURIComponent(key)}`);
        assert.equal(missing.status, 200, `a chat that is not there is not an error (${key})`);
        assert.equal(missing.board.thread, null, `it is simply not opened (${key})`);
        assert.equal(missing.board.chats?.length, 2, `and the list beside it is whole (${key})`);
        // The real database answers a malformed id with an error, not with "no rows" (src/lib/http/uuid.ts).
        if (key !== NOBODY) assert.equal(seen.slice(from).filter((entry) => entry.params.get("id") === `eq.${key}`).length, 0, `🔴 a key that is not an id is never handed to the database (${key})`);
      }
      assert.equal(outboundCalls(seen).length, 0, "the page never reaches Telegram");
    },
    RESETS,
  );
}

async function testAFailedReadIsAnErrorNeverAnEmptyList() {
  for (const table of ["support_bot_conversations", "support_bot_messages"]) {
    const standIn: StandIn = { ...world(), failReads: { [table]: BROKEN } };
    await withPostgrestStandIn(
      standIn,
      async (seen) => {
        const response = await chatsGet(ask(`/chats?chat=${MONA_FIRST}`));
        const body = (await response.json()) as Board & { message?: string };
        assert.equal(response.status, 500, `🔴 HEADLINE 4: when ${table} cannot be read the page says so (got ${response.status})`);
        assert.equal(body.chats, undefined, `🔴 HEADLINE 4: and hands back no list — an empty one would read as "nobody has written" (${table})`);
        assert.equal(body.thread, undefined);
        assert.equal(body.success, false);
        assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, `🔴 HEADLINE 4: a chat that could not be read is not marked as read (${table})`);
        assert.equal(conversationRow(standIn, MONA_WAITING).unread_for_owner, 2);
      },
      RESETS,
    );
  }
  // The list on its own, with no chat asked for: the one read left is the list's, and it must not fail quietly.
  await withPostgrestStandIn(
    { ...world(), failReads: { support_bot_conversations: BROKEN } },
    async () => {
      const response = await chatsGet(ask("/chats"));
      const body = (await response.json()) as Board;
      assert.equal(response.status, 500, `🔴 HEADLINE 4: a list that could not be read says so (got ${response.status})`);
      assert.equal(body.chats, undefined, '🔴 HEADLINE 4: a list that could not be read is never shown as "No chats yet"');
    },
    RESETS,
  );
}

async function testAMessageThatArrivesMeanwhileStaysUnread() {
  // Somebody writes on her waiting ticket while her chat is being gathered: after the tickets were read,
  // before the messages were. That message is not on the page, so its ticket must not be marked read.
  const standIn = world();
  let arriving = true;
  standIn.failReads = {
    support_bot_messages: () => {
      if (arriving) {
        arriving = false;
        const row = conversationRow(standIn, MONA_WAITING);
        row.last_message_at = "2026-12-06T09:30:00.000Z";
        row.unread_for_owner = Number(row.unread_for_owner) + 1;
      }
      return null;
    },
  };
  await withPostgrestStandIn(
    standIn,
    async () => {
      const first = await read(`/chats?chat=${MONA_FIRST}`);
      assert.equal(first.status, 200);
      assert.equal(conversationRow(standIn, MONA_WAITING).unread_for_owner, 3, "🔴 HEADLINE 3: a ticket somebody wrote on while the chat was being read stays unread — its new message is not on the page yet");
      assert.equal(first.board.chats?.find((chat) => chat.personName === "Mona Adel Hassan")?.unread, 3, "and the list says so");
      // The next read (ten seconds later on the screen) shows the message and clears it.
      await read(`/chats?chat=${MONA_FIRST}`);
      assert.equal(conversationRow(standIn, MONA_WAITING).unread_for_owner, 0, "the next read of the chat marks it read");
    },
    RESETS,
  );
}

async function testNothingIsCut() {
  // More rows than one request returns (1,000), on both reads.
  const LONG = "e5000000-0000-4000-8000-000000000001";
  const id = (prefix: string, n: number) => `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const start = Date.parse("2026-11-01T06:00:00.000Z");
  const MESSAGES = 1203;
  const PEOPLE = 1004;
  const conversations: Row[] = [ticket({ chat: "880044", created: new Date(start).toISOString(), hr: "REP-500", id: LONG, last: new Date(start + MESSAGES * 60_000).toISOString(), name: "Long Talker", number: 5000, status: "open" })];
  for (let n = 1; n <= PEOPLE; n += 1) {
    conversations.push(ticket({ chat: String(990000 + n), created: new Date(start - n * 60_000).toISOString(), hr: `REP-${1000 + n}`, id: id("f6000000", n), last: new Date(start - n * 60_000).toISOString(), name: `Person ${n}`, number: 6000 + n, status: "closed" }));
  }
  // Ids run one way and time the other, so a chat left in row order would read backwards.
  const messages: Row[] = [];
  for (let n = 1; n <= MESSAGES; n += 1) {
    messages.push(said({ at: new Date(start + (MESSAGES - n) * 60_000).toISOString(), author: n % 2 ? "person" : "bot", body: `line ${MESSAGES - n + 1}`, id: id("e7000000", n), on: LONG }));
  }
  const standIn: StandIn = { rpc: { ...RATE_LIMIT_ALLOWS }, tables: { support_bot_conversations: conversations, support_bot_messages: messages } };
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const opened = await read(`/chats?chat=${LONG}`);
      assert.equal(opened.status, 200, `the long chat opens (got ${opened.status})`);
      assert.equal(opened.board.chats?.length, PEOPLE + 1, `🔴 HEADLINE 5: every person is on the list — ${PEOPLE + 1} of them, more than one request returns`);
      assert.equal(opened.board.chats?.[0]?.personName, "Long Talker", "whoever wrote last is first, however the rows came back");
      const lines = opened.board.thread?.sections.flatMap((section) => section.messages) ?? [];
      assert.equal(lines.length, MESSAGES, `🔴 HEADLINE 5: every reply is in the chat — all ${MESSAGES}, not the first page of them`);
      assert.equal(opened.board.thread?.messageCount, MESSAGES);
      assert.deepEqual([lines[0]?.body, lines[1]?.body, lines[lines.length - 1]?.body], ["line 1", "line 2", `line ${MESSAGES}`], "in the order they were said, not the order the rows came back");
      assert.equal(opened.board.thread?.sections.length, 1, "one ticket, one line");
      assert.ok(seen.filter((entry) => entry.kind === "read" && entry.table === "support_bot_messages").length >= 2, "the long chat was read a page at a time");
    },
    RESETS,
  );
}

function conversation(values: Partial<SupportConversation> & Pick<SupportConversation, "hrId" | "id" | "ticketNumber">): SupportConversation {
  return {
    answeredAt: null,
    chatId: "880011",
    closedAt: null,
    coach: { customerId: null, customerName: null, fix: null, heard: false, lastGuide: null, lastPage: null, listType: null, pendingReason: null, reason: null, service: null, stage: "chatting", step: null, topic: null, unclearCount: 0 },
    createdAt: "2026-12-01T08:00:00.000Z",
    draft: null,
    followUpAckAt: null,
    handedOverAt: null,
    handlingAt: null,
    handlingBy: null,
    handoverReason: null,
    language: "en",
    lastMessageAt: "2026-12-01T08:00:00.000Z",
    lastMessagePreview: null,
    lastSaid: null,
    ownerNoticeAt: null,
    personName: null,
    solved: null,
    status: "open",
    summary: null,
    topic: null,
    unreadForOwner: 0,
    ...values,
  };
}

function message(values: Pick<SupportMessage, "conversationId" | "createdAt" | "id">): SupportMessage {
  return { author: "person", body: "x", direction: "in", hasFile: false, kind: "text", pictureText: null, resendUntil: null, resentAt: null, sendError: null, wordingKey: null, ...values };
}

function testTheTwoRulesOnTheirOwn() {
  // A ticket handed over twice is one ticket, and a person nobody named is still on the list.
  const one = conversation({ hrId: "REP-9", id: "t-1", ticketNumber: 1, unreadForOwner: 3 });
  const chats = supportChatsOf([one, one, conversation({ hrId: "rep-9", id: "t-2", status: "handed_over", ticketNumber: 2 })]);
  assert.deepEqual(chats.map((chat) => ({ key: chat.key, name: chat.personName, tickets: chat.tickets, unread: chat.unread, waiting: chat.waiting })), [{ key: "t-1", name: "Name not on file", tickets: 2, unread: 3, waiting: 1 }]);

  // A message of a ticket that is not this person's never appears, and a message handed over twice is said once.
  const mine = message({ conversationId: "t-1", createdAt: "2026-12-01T08:01:00.000Z", id: "m-1" });
  const sections = supportChatSections([one], [mine, mine, message({ conversationId: "somebody-else", createdAt: "2026-12-01T08:02:00.000Z", id: "m-2" })]);
  assert.deepEqual(sections.map((section) => section.messages.map((line) => line.id)), [["m-1"]], "🔴 a message of somebody else's ticket is left out of the chat");
}

function testTheScreenOffersTheTab() {
  // A tab nobody can reach is a feature nobody has: the screen names it and draws it.
  const screen = stripComments(readFileSync("src/components/support-bot/support-bot-screen.tsx", "utf8"));
  assert.ok(screen.includes('{ id: "all", label: "All chats" }'), "the Phoenix Support screen has an All chats tab");
  assert.ok(screen.includes('tab === "all" ? <SupportBotAllChats />'), "and draws it when it is chosen");
  // It is a page for reading: it names no address that answers, closes or changes anything.
  // The path of the shared connection sentences is taken out first: it is an import, not the "/connection" address.
  const tab = stripComments(readFileSync("src/components/support-bot/support-bot-all-chats.tsx", "utf8")).replace('"@/lib/http/connection-words"', "");
  assert.ok(tab.includes("${SUPPORT_ADMIN_API}/chats"), "the tab reads its own address");
  for (const forbidden of ["postJson", "/reply", "/close", "/wording", "/connection", "/audience"]) {
    assert.ok(!tab.includes(forbidden), `the All chats tab only reads: it never names ${forbidden}`);
  }
}

export async function runSupportBotAllChatsTests(): Promise<void> {
  await testOneChatAPersonAndTheWholeOfIt();
  await testAFailedReadIsAnErrorNeverAnEmptyList();
  await testAMessageThatArrivesMeanwhileStaysUnread();
  await testNothingIsCut();
  testTheTwoRulesOnTheirOwn();
  testTheScreenOffersTheTab();
}
