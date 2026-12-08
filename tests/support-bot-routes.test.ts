import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { supportChatDesk, supportDeskForbidden } from "../app/api/admin/support-bot/_lib/http.ts";
import { GET as answersGet, POST as answersPost } from "../app/api/admin/support-bot/answers/route.ts";
import { GET as audienceGet, POST as audiencePost } from "../app/api/admin/support-bot/audience/route.ts";
import { GET as chatsGet } from "../app/api/admin/support-bot/chats/route.ts";
import { POST as closePost } from "../app/api/admin/support-bot/close/route.ts";
import { GET as connectionGet, POST as connectionPost } from "../app/api/admin/support-bot/connection/route.ts";
import { GET as deskGet, POST as deskPost } from "../app/api/admin/support-bot/desk/route.ts";
import { GET as fileGet } from "../app/api/admin/support-bot/file/route.ts";
import { GET as fixesGet, POST as fixesPost } from "../app/api/admin/support-bot/fixes/route.ts";
import { GET as guidesGet, POST as guidesPost } from "../app/api/admin/support-bot/guides/route.ts";
import { POST as replyPost } from "../app/api/admin/support-bot/reply/route.ts";
import { GET as reportGet, POST as reportPost } from "../app/api/admin/support-bot/report/route.ts";
import { POST as takePost } from "../app/api/admin/support-bot/take/route.ts";
import { GET as ticketsGet } from "../app/api/admin/support-bot/tickets/route.ts";
import { GET as wordingGet, POST as wordingPost } from "../app/api/admin/support-bot/wording/route.ts";
import { GET as connectGet } from "../app/api/support-bot/connect/route.ts";
import { POST as helpLinkPost } from "../app/api/support-bot/help-link/route.ts";
import { getNavigationSections } from "../src/config/system-navigation.ts";
import { createAccessContext, phoenixRoles, type AccessContext } from "../src/lib/auth/permissions.ts";
import { closeSupportTicket, replyToSupportTicket, saveSupportAnswerFromTicket, takeSupportTicket } from "../src/lib/support-bot/admin.ts";
import { invalidateSupportAiSwitchCache } from "../src/lib/support-bot/cost.ts";
import { SUPPORT_GUIDES, supportGuideFingerprint } from "../src/lib/support-bot/guides.ts";
import { invalidateSupportOutageCache } from "../src/lib/support-bot/outage.ts";
import { supportStandInKey } from "../src/lib/support-bot/owner-admin.ts";
import { invalidateSupportAnswersCache, invalidateSupportGuideApprovalsCache, invalidateSupportOwnerDeskCache } from "../src/lib/support-bot/owner-store.ts";
import { SUPPORT_ADMIN_API, SUPPORT_BOT_ADMIN_PATH, SUPPORT_BOT_CONNECT_PATH, SUPPORT_BOT_HELP_LINK_PATH } from "../src/lib/support-bot/rules.ts";
import { invalidateSupportHelpAudienceCache, invalidateSupportWordingCache } from "../src/lib/support-bot/store.ts";
import { stripComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, RATE_LIMIT_ALLOWS, devAuthRequest, outboundCalls, telegramRefusesOnce, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — the routes, called for real against the in-memory database.
//
// These are employees' own words about their own problems, and the bot tells each of them "only the
// HR Manager can open it". So:
//   1. EVERY route of the desk refuses EVERY role but the Super Admin — by role, not by a permission
//      the matrix could hand to somebody else — and a refusal reads no ticket, writes nothing and
//      calls nobody.
//   2. A write from another site is refused before anything else.
//   3. The dial that shows the Get help button saves only one of its three stops, and only a team
//      that is really on the list.
//   4. A link that ties a Telegram to a person is never made for a caller who is not that person
//      signed in as themself.
//   5. Opening a ticket on the Chats tab marks it read with ONE narrow write: the unread count and
//      nothing else, and only while nothing was said on it meanwhile. It never puts back an older
//      copy of what the bot saved on the ticket (owner, 6 Dec 2026: "fix the Chats tab so opening a
//      ticket cannot rewind the bot").
//
// Phase 2 (owner, 6 Dec 2026 — while he is away the stand-in he named may do "EVERYTHING" with
// employees' chats):
//   6. the stand-in opens the CHATS, only while the away switch is on, only signed in as themself, and
//      never the desk itself; the switch is asked of the database on every request; and what a
//      stand-in sends goes out under the stand-in's own name.
//   7. a guide page is approved only by the owner, only a page the bot really has, and what is kept is
//      the page's text as it stands that day.
//   8. the away switch needs a stand-in from the list he was shown, and saving it is what opens the
//      chats — and closes them again.
//
// Phase 3 (the Report tab — the Super Admin's alone, the stand-in included in the refusals above):
//   9. what the tab hands a browser carries no HR ID and no Telegram number, and a part that could not
//      be read arrives as null, never as a zero; the off-switch saves exactly on or off; "Tell them"
//      moves a proposal once, and a second press does nothing.
//
// Phase 4 (the Fixes tab — the Super Admin's alone, the stand-in included in the refusals above):
//  10. Approve writes the person's own mobile number on the record, naming him; a second press does
//      nothing; Undo puts back exactly what was there and wipes the two values; "Do not approve" changes
//      nothing on the record and wipes them at once. The tab hands a browser no HR ID and no Telegram
//      number, and "Ask Claude" with no task set up starts nothing and says so.
// ─────────────────────────────────────────────────────────────────────────────

const TICKET = "11111111-1111-4111-8111-111111111111";
const MESSAGE = "22222222-2222-4222-8222-222222222222";
const PICTURE = "33333333-3333-4333-8333-333333333333";
const BLOCKED = "44444444-4444-4444-8444-444444444444";
const OUTAGE = "55555555-5555-4555-8555-555555555555";
const FIX_MOBILE = "88888888-8888-4888-8888-888888888888";
const FIX_ADDRESS = "99999999-9999-4999-8999-999999999999";
const RESETS = {
  env: DEV_AUTH_ENV,
  resets: [
    invalidateSupportHelpAudienceCache,
    invalidateSupportWordingCache,
    invalidateSupportAnswersCache,
    invalidateSupportGuideApprovalsCache,
    invalidateSupportOwnerDeskCache,
    invalidateSupportAiSwitchCache,
    invalidateSupportOutageCache,
  ],
};

type Handler = (request: Request) => Promise<Response>;
const DESK: Array<{ body?: unknown; handler: Handler; method: "GET" | "POST"; path: string }> = [
  { handler: ticketsGet, method: "GET", path: `${SUPPORT_ADMIN_API}/tickets?ticket=${TICKET}` },
  { handler: chatsGet, method: "GET", path: `${SUPPORT_ADMIN_API}/chats?chat=${TICKET}` },
  { body: { text: "On my way", ticket: TICKET }, handler: replyPost, method: "POST", path: `${SUPPORT_ADMIN_API}/reply` },
  { body: { solved: true, ticket: TICKET }, handler: closePost, method: "POST", path: `${SUPPORT_ADMIN_API}/close` },
  { handler: wordingGet, method: "GET", path: `${SUPPORT_ADMIN_API}/wording` },
  { body: { bodyText: "Hello", key: "btn_solved", language: "en" }, handler: wordingPost, method: "POST", path: `${SUPPORT_ADMIN_API}/wording` },
  { handler: connectionGet, method: "GET", path: `${SUPPORT_ADMIN_API}/connection` },
  { body: {}, handler: connectionPost, method: "POST", path: `${SUPPORT_ADMIN_API}/connection` },
  { handler: fileGet, method: "GET", path: `${SUPPORT_ADMIN_API}/file?ticket=${TICKET}&message=${MESSAGE}` },
  { handler: audienceGet, method: "GET", path: `${SUPPORT_ADMIN_API}/audience` },
  { body: { mode: "everyone" }, handler: audiencePost, method: "POST", path: `${SUPPORT_ADMIN_API}/audience` },
  { body: { ticket: TICKET }, handler: takePost, method: "POST", path: `${SUPPORT_ADMIN_API}/take` },
  { handler: answersGet, method: "GET", path: `${SUPPORT_ADMIN_API}/answers` },
  { body: { action: "keep", ticket: TICKET }, handler: answersPost, method: "POST", path: `${SUPPORT_ADMIN_API}/answers` },
  { handler: guidesGet, method: "GET", path: `${SUPPORT_ADMIN_API}/guides` },
  { body: { action: "approve", keys: [SUPPORT_GUIDES[0]!.key] }, handler: guidesPost, method: "POST", path: `${SUPPORT_ADMIN_API}/guides` },
  { handler: deskGet, method: "GET", path: `${SUPPORT_ADMIN_API}/desk` },
  { body: { away: false, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInKey: "" }, handler: deskPost, method: "POST", path: `${SUPPORT_ADMIN_API}/desk` },
  { handler: reportGet, method: "GET", path: `${SUPPORT_ADMIN_API}/report` },
  { body: { aiOff: true }, handler: reportPost, method: "POST", path: `${SUPPORT_ADMIN_API}/report` },
  { body: { outage: { action: "tell", id: OUTAGE } }, handler: reportPost, method: "POST", path: `${SUPPORT_ADMIN_API}/report` },
  { handler: fixesGet, method: "GET", path: `${SUPPORT_ADMIN_API}/fixes` },
  { body: { fix: { action: "approve", id: FIX_MOBILE } }, handler: fixesPost, method: "POST", path: `${SUPPORT_ADMIN_API}/fixes` },
  { body: { claude: { id: TICKET, source: "ticket" } }, handler: fixesPost, method: "POST", path: `${SUPPORT_ADMIN_API}/fixes` },
];

function request(method: string, path: string, who: { hrId: string; role: string } | null, body?: unknown, origin = "http://localhost:3000"): Request {
  if (who && origin === "http://localhost:3000" && method !== "GET") return devAuthRequest(method, path, who, body ?? {});
  return new Request(`http://localhost:3000${path}`, {
    ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }),
    headers: { "content-type": "application/json", host: "localhost:3000", origin, ...(who ? { "x-phoenix-hr-id": who.hrId, "x-phoenix-role": who.role } : {}) },
    method,
  });
}

function orgRow(values: { hr: string | null; parent: string | null; path: string[]; seat: string; tier: string }): Row {
  return { area_code: null, area_name: "Delta (1)", is_other_pseudo_dm: false, line_code: "PED", line_name: "Pedia", occupant_hr_id: values.hr, parent_seat_id: values.parent, path: values.path, region_code: null, region_name: null, seat_id: values.seat, seat_label: null, seat_tier: values.tier };
}

function world(): StandIn {
  return {
    rpc: { ...RATE_LIMIT_ALLOWS },
    tables: {
      au_v_org_tree: [
        orgRow({ hr: "D-1", parent: null, path: ["DM1"], seat: "DM1", tier: "DM" }),
        orgRow({ hr: "E-1", parent: "DM1", path: ["DM1", "REP1"], seat: "REP1", tier: "REP" }),
        orgRow({ hr: "E-2", parent: "DM1", path: ["DM1", "REP2"], seat: "REP2", tier: "REP" }),
      ],
      support_bot_conversations: [
        { chat_id: "501", context: {}, hr_id: "E-1", id: TICKET, language: "en", last_message_at: "2026-12-05T09:00:00.000Z", person_name: "Mona Adel", status: "handed_over", ticket_number: 1001, unread_for_owner: 2 },
      ],
      support_bot_messages: [
        { author: "person", body: "The clinic has no sign", conversation_id: TICKET, created_at: "2026-12-05T08:58:00.000Z", direction: "in", id: MESSAGE, kind: "voice", telegram_file_id: "voice-file" },
        { author: "person", body: null, conversation_id: TICKET, created_at: "2026-12-05T08:59:00.000Z", direction: "in", id: PICTURE, kind: "photo", picture_text: "A Phoenix screen with a red notice\n\nValidate again", telegram_file_id: "picture-file" },
        { author: "bot", body: "Passed to the HR Manager.", conversation_id: TICKET, created_at: "2026-12-05T09:00:00.000Z", direction: "out", id: BLOCKED, kind: "text", send_error: "Forbidden: bot was blocked by the user" },
      ],
    },
  };
}

const touchedTheDesk = (seen: Seen[]) => seen.filter((entry) => (entry.table ?? "").startsWith("support_bot_"));
const anyWrite = (seen: Seen[]) => seen.filter((entry) => entry.kind === "write");

async function testEveryRoleButTheSuperAdminIsRefused() {
  const refusedRoles = phoenixRoles.filter((role) => role !== "Super Admin");
  assert.ok(refusedRoles.length >= 10 && refusedRoles.includes("CEO") && refusedRoles.includes("HR Operations"), "the sweep covers every other role, the CEO and HR included");

  // The hardest world for a refusal: the owner is away, and the HR ID every caller below types into the
  // header is the stand-in's own. A header is not a person signed in, so it still opens nothing.
  const standIn = world();
  standIn.tables.app_auth_users = [{ hr_id: "X-1", is_active: true, is_test_persona: false, name: "Nour Stand-In", role: "HR Operations" }];
  standIn.tables.support_bot_settings = [{ setting_key: "owner_desk", value: { away: true, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInHrId: "X-1" } }];
  const before = JSON.stringify(standIn.tables);
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      for (const route of DESK) {
        for (const who of [...refusedRoles.map((role) => ({ hrId: "X-1", role })), null]) {
          const mark = seen.length;
          const response = await route.handler(request(route.method, route.path, who, route.body));
          const label = `${route.method} ${route.path.split("?")[0]} as ${who?.role ?? "nobody signed in"}`;
          assert.equal(response.status, 403, `🔴 HEADLINE 1: ${label} is refused (got ${response.status})`);
          const since = seen.slice(mark);
          assert.equal(touchedTheDesk(since).length, 0, `🔴 HEADLINE 1: ${label} reads no ticket, no wording and no setting`);
          assert.equal(anyWrite(since).length, 0, `${label} writes nothing`);
          assert.equal(outboundCalls(since).length, 0, `${label} never reaches Telegram`);
        }
      }
    },
    RESETS,
  );
  assert.equal(JSON.stringify(standIn.tables), before, "after every refusal the database is exactly as it was");
}

async function testTheSuperAdminIsServedAndCrossSiteIsNot() {
  const owner = { hrId: "B-10", role: "Super Admin" };
  const standIn = world();
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // The same sweep must say yes to somebody, or the refusals above would prove nothing.
      const board = await ticketsGet(request("GET", `${SUPPORT_ADMIN_API}/tickets`, owner));
      const boardBody = (await board.json()) as { counts?: Record<string, number>; success?: boolean; tickets?: Array<{ ticket?: string }> };
      assert.equal(board.status, 200, `the Super Admin opens the desk (got ${board.status} ${JSON.stringify(boardBody)})`);
      assert.deepEqual(boardBody.counts, { closed: 0, handed_over: 1, open: 0 });
      assert.equal(boardBody.tickets?.length, 1);

      // The ticket itself: the picture with what the bot read in it, and a failed send in plain words.
      type Line = { body: string | null; fileUrl: string | null; id: string; kind: string; pictureText: string | null; sendError: string | null };
      const opened = await ticketsGet(request("GET", `${SUPPORT_ADMIN_API}/tickets?ticket=${TICKET}`, owner));
      const thread = ((await opened.json()) as { thread?: { messages?: Line[] } }).thread?.messages ?? [];
      const picture = thread.find((line) => line.id === PICTURE);
      assert.deepEqual(
        { body: picture?.body, fileUrl: picture?.fileUrl, kind: picture?.kind, pictureText: picture?.pictureText },
        { body: null, fileUrl: `${SUPPORT_ADMIN_API}/file?ticket=${TICKET}&message=${PICTURE}`, kind: "photo", pictureText: "A Phoenix screen with a red notice\n\nValidate again" },
        "the owner reads under a picture what the bot read in it, and can open the picture itself",
      );
      assert.equal(thread.find((line) => line.id === MESSAGE)?.pictureText, null, "a voice note has no reading of a picture");
      assert.equal(thread.find((line) => line.id === BLOCKED)?.sendError, "The person has blocked the bot on Telegram, so nothing reaches them there.", "🔴 a message that did not arrive is explained in the owner's words, not Telegram's");
      assert.equal(thread.find((line) => line.id === MESSAGE)?.sendError, null);

      // 2. A write from another site: refused before the role is even asked.
      for (const route of DESK.filter((candidate) => candidate.method === "POST")) {
        const mark = seen.length;
        const response = await route.handler(request("POST", route.path, owner, route.body, "https://elsewhere.example"));
        assert.equal(response.status, 403, `🔴 HEADLINE 2: POST ${route.path} from another site is refused even for the Super Admin`);
        assert.equal(seen.length, mark, `POST ${route.path} from another site reaches nothing at all`);
      }

      // 3. The dial.
      const dial = async (body: unknown) => {
        const response = await audiencePost(request("POST", `${SUPPORT_ADMIN_API}/audience`, owner, body));
        return { body: (await response.json()) as { audience?: { mode?: string; says?: string; teamSeatId?: string | null; teams?: Array<{ label: string; reps: number; seatId: string }> }; message?: string }, status: response.status };
      };
      const read = await audienceGet(request("GET", `${SUPPORT_ADMIN_API}/audience`, owner));
      const readBody = (await read.json()) as { audience?: { mode?: string; teams?: Array<{ reps: number; seatId: string }> } };
      assert.equal(readBody.audience?.mode, "off", "🔴 HEADLINE 3: until the owner turns it, the dial is OFF");
      assert.deepEqual(readBody.audience?.teams?.map((team) => ({ reps: team.reps, seatId: team.seatId })), [{ reps: 2, seatId: "DM1" }], "the picker lists each team with its reps");

      for (const bad of [{}, { mode: "all" }, { mode: "team" }, { mode: "team", teamSeatId: "NOT-ON-THE-LIST" }, { mode: "team", teamSeatId: "REP1" }]) {
        const mark = seen.length;
        const answer = await dial(bad);
        assert.equal(answer.status, 400, `🔴 HEADLINE 3: ${JSON.stringify(bad)} is refused (got ${answer.status})`);
        assert.ok(answer.body.message?.startsWith("Choose "), `with a sentence the owner can act on: ${answer.body.message}`);
        assert.equal(writesTo(seen.slice(mark), "support_bot_settings").length, 0, `${JSON.stringify(bad)} saves nothing`);
      }

      const team = await dial({ mode: "team", teamSeatId: "DM1" });
      assert.equal(team.status, 200, `one real team is saved (got ${team.status} ${JSON.stringify(team.body)})`);
      assert.deepEqual({ mode: team.body.audience?.mode, teamSeatId: team.body.audience?.teamSeatId }, { mode: "team", teamSeatId: "DM1" });
      assert.deepEqual(standIn.tables.support_bot_settings?.map((row) => ({ by: row.updated_by_hr_id, key: row.setting_key, value: row.value })), [
        { by: "B-10", key: "help_audience", value: { mode: "team", teamSeatId: "DM1" } },
      ]);
      const audit = (standIn.tables.audit_logs ?? []).map((row) => row.entity_type);
      assert.ok(audit.includes("support_bot_settings"), `turning the dial is written to the audit log (${JSON.stringify(Object.keys(standIn.tables))})`);

      const everyone = await dial({ mode: "everyone", teamSeatId: "DM1" });
      assert.deepEqual(standIn.tables.support_bot_settings?.map((row) => row.value), [{ mode: "everyone" }], "every rep carries no team");
      assert.equal(everyone.body.audience?.says, "Every rep sees the Get help button on the validation screen.");
      const off = await dial({ mode: "off" });
      assert.equal(off.body.audience?.mode, "off");
      assert.deepEqual(standIn.tables.support_bot_settings?.map((row) => row.value), [{ mode: "off" }], "and it can always be turned back off");
      assert.equal(outboundCalls(seen).length, 0);

      // The owner's own reply, on a server where the bot is not connected: kept, and the reason is a plain sentence.
      const long = `${"word ".repeat(60)}end`;
      const savedKey = process.env.TELEGRAM_SUPPORT_BOT_TOKEN;
      delete process.env.TELEGRAM_SUPPORT_BOT_TOKEN;
      let replied: Response;
      try {
        replied = await replyPost(request("POST", `${SUPPORT_ADMIN_API}/reply`, owner, { text: long, ticket: TICKET }));
      } finally {
        if (savedKey !== undefined) process.env.TELEGRAM_SUPPORT_BOT_TOKEN = savedKey;
      }
      const repliedBody = (await replied.json()) as { delivered?: boolean; error?: string | null };
      assert.equal(replied.status, 200);
      assert.deepEqual(repliedBody.delivered === false ? repliedBody.error : "delivered", "The Phoenix Support bot is not connected on this server.", "a reply that did not go out says why in the owner's words");
      const kept = standIn.tables.support_bot_messages?.find((row) => row.author === "owner");
      assert.equal(kept?.body, long.trim(), "the whole reply is kept on the ticket");
      assert.equal(kept?.send_error, "The Phoenix Support bot key is not set on this server.", "and the row keeps the reason as it came");
      const line = String(standIn.tables.support_bot_conversations?.[0]?.last_message_preview);
      assert.ok(line.startsWith("You: word word") && line.endsWith(" (more)"), `🔴 a long reply's line on the list is cut and says so — never silently (${line})`);
      assert.ok(!line.includes("…") && !line.includes("..."));
    },
    RESETS,
  );
}

/** What the bot has saved on a ticket that waits for the owner: its place, the person's latest words, when it last acknowledged them and alerted him. */
const SAVED_BY_THE_BOT = { coach: { stage: "awaiting_details", step: 2 }, followUpAckAt: "2026-12-05T08:50:00.000Z", lastSaid: "The clinic has no sign", ownerNoticeAt: "2026-12-05T08:45:00.000Z" };
/** The same, a moment later: the person wrote again and the bot saved that. */
const SAVED_AFTER_A_FOLLOW_UP = { ...SAVED_BY_THE_BOT, followUpAckAt: "2026-12-05T09:30:00.000Z", lastSaid: "And the doctor has moved", ownerNoticeAt: "2026-12-05T09:30:00.000Z" };

async function testOpeningATicketMarksItReadAndNothingElse() {
  const owner = { hrId: "B-10", role: "Super Admin" };
  type Opened = { thread?: { messages?: unknown[]; ticket?: { unread?: number } } | null; tickets?: Array<{ unread?: number }> };
  const open = async () => {
    const response = await ticketsGet(request("GET", `${SUPPORT_ADMIN_API}/tickets?ticket=${TICKET}`, owner));
    return { body: (await response.json()) as Opened, status: response.status };
  };
  const waiting = (standIn: StandIn) => standIn.tables.support_bot_conversations![0]!;
  const waitingWorld = () => {
    const standIn = world();
    waiting(standIn).context = structuredClone(SAVED_BY_THE_BOT);
    return standIn;
  };

  // Opening a ticket with two unread messages.
  const standIn = waitingWorld();
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const opened = await open();
      assert.equal(opened.status, 200, `the Super Admin opens the ticket (got ${opened.status})`);
      assert.equal(opened.body.thread?.messages?.length, 3, "with everything said on it");

      const writes = writesTo(seen, "support_bot_conversations");
      assert.equal(anyWrite(seen).length, 1, "opening a ticket makes ONE write");
      assert.equal(writes.length, 1, "and it is to the ticket");
      assert.deepEqual(Object.keys(writes[0]!.body as Row).sort(), ["unread_for_owner", "updated_at"], "🔴 HEADLINE 5: the write is the unread count and nothing else — never the ticket's saved state");
      assert.deepEqual(
        { id: writes[0]!.params.get("id"), lastMessageAt: writes[0]!.params.get("last_message_at") },
        { id: `eq.${TICKET}`, lastMessageAt: "eq.2026-12-05T09:00:00.000Z" },
        "🔴 HEADLINE 5: it names this ticket, and only as the ticket stood when it was read",
      );
      assert.equal(waiting(standIn).unread_for_owner, 0, "the ticket reads as read");
      assert.deepEqual(waiting(standIn).context, SAVED_BY_THE_BOT, "🔴 HEADLINE 5: what the bot saved on the ticket is exactly as it was");
      assert.equal(waiting(standIn).status, "handed_over", "reading a ticket does not move it");
      const lastMessageRead = seen.map((entry) => entry.kind === "read" && entry.table === "support_bot_messages").lastIndexOf(true);
      assert.ok(lastMessageRead >= 0 && lastMessageRead < seen.indexOf(writes[0]!), "a ticket is marked read only AFTER its messages were read");
      assert.deepEqual({ list: opened.body.tickets?.[0]?.unread, thread: opened.body.thread?.ticket?.unread }, { list: 0, thread: 0 }, "and the same answer already shows it as read, on the ticket and on the list beside it");

      // A second look writes nothing: there is nothing left to mark.
      const mark = seen.length;
      await open();
      assert.equal(anyWrite(seen.slice(mark)).length, 0, "a ticket with nothing unread is opened without a write");
    },
    RESETS,
  );

  // The person writes again while the ticket is being opened: after the ticket was read, before it is marked.
  // The bot saves that follow-up — one more unread, its own state moved on. Opening the ticket must undo none of it.
  const racing = waitingWorld();
  let arriving = true;
  racing.failReads = {
    support_bot_messages: () => {
      if (arriving) {
        arriving = false;
        const row = waiting(racing);
        row.context = structuredClone(SAVED_AFTER_A_FOLLOW_UP);
        row.last_message_at = "2026-12-05T09:30:00.000Z";
        row.unread_for_owner = Number(row.unread_for_owner) + 1;
      }
      return null;
    },
  };
  await withPostgrestStandIn(
    racing,
    async () => {
      const first = await open();
      assert.equal(first.status, 200);
      assert.equal(waiting(racing).unread_for_owner, 3, "🔴 HEADLINE 5: a follow-up that arrived while the ticket was being opened stays unread — it is not on the page yet");
      assert.deepEqual(waiting(racing).context, SAVED_AFTER_A_FOLLOW_UP, "🔴 HEADLINE 5: and what the bot saved with that follow-up is never put back to the older copy");
      assert.equal(first.body.tickets?.[0]?.unread, 3, "the list beside the ticket still counts it");
      // The next read (ten seconds later on the screen) shows the message and clears the count.
      await open();
      assert.equal(waiting(racing).unread_for_owner, 0, "the next read of the ticket marks it read");
      assert.deepEqual(waiting(racing).context, SAVED_AFTER_A_FOLLOW_UP, "still without touching what the bot saved");
    },
    RESETS,
  );
}

async function testALinkIsNeverMadeForSomebodyWhoIsNotThemself() {
  const rep = { hrId: "E-1", role: "Medical Rep" };
  const standIn: StandIn = { rpc: { ...RATE_LIMIT_ALLOWS }, tables: { support_bot_help_links: [] } };
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // A dev-header caller is a name typed into a header, not a person signed in.
      const asked = await helpLinkPost(request("POST", SUPPORT_BOT_HELP_LINK_PATH, rep, { customerName: "Dr Hany Fawzy", topic: "validation" }));
      const body = (await asked.json()) as { message?: string; url?: string };
      assert.equal(asked.status, 403, `🔴 HEADLINE 4: no help link for a caller who is not signed in as themself (got ${asked.status} ${JSON.stringify(body)})`);
      assert.equal(body.message, "Sign in to Phoenix with your own account to reach Phoenix Support.");
      assert.equal(body.url, undefined);

      const crossSite = await helpLinkPost(request("POST", SUPPORT_BOT_HELP_LINK_PATH, rep, { topic: "validation" }, "https://elsewhere.example"));
      assert.equal(crossSite.status, 403);

      const confirm = await connectGet(request("GET", SUPPORT_BOT_CONNECT_PATH, rep));
      assert.equal(confirm.status, 403, "🔴 HEADLINE 4: no confirm link for a caller who is not signed in as themself");
      assert.equal(await confirm.text(), "Sign in to Phoenix with your own account to reach Phoenix Support.");

      // Nobody signed in: sent to sign in and back — on this app's own address.
      const signedOut = await connectGet(request("GET", SUPPORT_BOT_CONNECT_PATH, null));
      assert.ok([302, 307].includes(signedOut.status), `a signed-out person is sent to sign in (got ${signedOut.status})`);
      const target = new URL(signedOut.headers.get("location") ?? "");
      assert.equal(target.pathname, "/login");
      assert.equal(target.searchParams.get("returnUrl"), SUPPORT_BOT_CONNECT_PATH, "and comes back to be connected");

      assert.equal(standIn.tables.support_bot_help_links?.length, 0, "🔴 HEADLINE 4: not one link was written");
      assert.equal(writesTo(seen, "support_bot_help_links").length, 0);
      assert.equal(outboundCalls(seen).length, 0);
    },
    RESETS,
  );
}

// ── Phase 2: the stand-in, and the owner's new tabs ──

const STAND_IN = { hrId: "S-7", loginId: "test-only-stand-in-login", name: "Salma Nabil", role: "HR Operations" };
const AWAY = { away: true, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInHrId: STAND_IN.hrId };
const OWNER_REPLY = "55555555-5555-4555-8555-555555555555";
const OWNER_REPLY_TEXT = "Open My Requests and press the request to see who has it.";
const TEST_BOT_KEY = "test-only-support-bot-key";

const deskRow = (value: Record<string, unknown>): Row => ({ setting_key: "owner_desk", value });

/** The Phase 1 world plus the people the stand-in list and the chat gate read. */
function staffedWorld(desk: Record<string, unknown> | null): StandIn {
  const standIn = world();
  // Telegram refuses outright in this world, so each message is offered once. The stand-in's own 503 is a
  // fault the sender tries again, and these tests count messages, never tries.
  standIn.outbound = telegramRefusesOnce;
  standIn.tables.app_auth_users = [
    { hr_id: "B-10", is_active: true, is_test_persona: false, name: "Omar Gawish", role: "Super Admin" },
    { hr_id: STAND_IN.hrId, is_active: true, is_test_persona: false, name: STAND_IN.name, role: STAND_IN.role },
    { hr_id: "E-1", is_active: true, is_test_persona: false, name: "Mona Adel", role: "Medical Rep" },
    { hr_id: "T-1", is_active: true, is_test_persona: true, name: "Test Account One", role: "HR Operations" },
    { hr_id: "L-1", is_active: true, is_test_persona: false, name: "Hala Gone", role: "HR Operations" },
    { hr_id: "O-1", is_active: false, is_test_persona: false, name: "Sameh Off", role: "HR Operations" },
  ];
  standIn.tables.employees = [
    { employment_status: "Active", full_name: STAND_IN.name, hr_id: STAND_IN.hrId },
    { employment_status: "Active", full_name: "Mona Adel", hr_id: "E-1" },
    { employment_status: "Resigned", full_name: "Hala Gone", hr_id: "L-1" },
  ];
  if (desk) standIn.tables.support_bot_settings = [deskRow(desk)];
  return standIn;
}

/** Somebody signed in to Phoenix for real — what a route gets from a session cookie, which no header can make. */
function session(who: { hrId: string; loginId?: string; role: string }, extra: Partial<Parameters<typeof createAccessContext>[0]> = {}): AccessContext {
  return createAccessContext({ hrId: who.hrId, loginId: who.loginId ?? null, role: who.role, source: "session", ...extra });
}

/** Runs `body` with the support bot's key set to `key`, or with no key at all, and puts it back. */
async function withBotKey(key: string | null, body: () => Promise<void>): Promise<void> {
  const saved = process.env.TELEGRAM_SUPPORT_BOT_TOKEN;
  if (key === null) delete process.env.TELEGRAM_SUPPORT_BOT_TOKEN;
  else process.env.TELEGRAM_SUPPORT_BOT_TOKEN = key;
  try {
    await body();
  } finally {
    if (saved === undefined) delete process.env.TELEGRAM_SUPPORT_BOT_TOKEN;
    else process.env.TELEGRAM_SUPPORT_BOT_TOKEN = saved;
  }
}

const tablesOf = (seen: Seen[]) => [...new Set(seen.map((entry) => entry.table ?? entry.kind))].sort();

async function testTheStandInOpensTheChatsOnlyWhileTheOwnerIsAway() {
  const standIn = staffedWorld(AWAY);
  const salma = session(STAND_IN);
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // Admitted — on the away switch and their own account. No ticket is read to decide it.
      let mark = seen.length;
      const admitted = await supportChatDesk(salma);
      assert.equal(admitted.forbidden, null, "🔴 HEADLINE 6: while the owner is away, the stand-in he named opens employees' chats");
      assert.deepEqual({ name: admitted.actor?.name, role: admitted.actor?.role }, { name: STAND_IN.name, role: "stand_in" }, "as themself: what they send goes out under their own name");
      assert.deepEqual(tablesOf(seen.slice(mark)), ["app_auth_users", "employees", "support_bot_settings"], "decided from the away switch and their own account, never from a ticket");
      assert.equal(anyWrite(seen.slice(mark)).length, 0);

      // The desk itself is not part of "everything with employees' chats".
      assert.equal(supportDeskForbidden(salma)?.status, 403, "🔴 HEADLINE 6: the desk itself — wording, guides, saved answers, the away switch — stays closed to the stand-in");
      assert.equal(supportDeskForbidden(session({ hrId: "B-10", role: "Super Admin" })), null);

      // Nobody who is not that person, signed in as themself — and each is refused before anything is read.
      const impostors: Array<[string, AccessContext | null]> = [
        ["the stand-in's HR ID typed into a dev header", session(STAND_IN, { source: "dev-header" })],
        ["a test account that mirrors the stand-in", session(STAND_IN, { testPersona: { loginId: "TEST-1", mirrorsHrId: STAND_IN.hrId } })],
        ["a seat view of the stand-in", session(STAND_IN, { seatView: { expiresAt: 4_102_444_800, ownerLoginId: "test-only-owner-login", personName: STAND_IN.name } })],
        ["a system caller carrying the stand-in's HR ID", session(STAND_IN, { source: "system" })],
        ["a guest", createAccessContext({ source: "guest" })],
        ["nobody signed in", null],
      ];
      for (const [who, access] of impostors) {
        mark = seen.length;
        const answer = await supportChatDesk(access);
        assert.equal(answer.forbidden?.status, 403, `🔴 HEADLINE 6: ${who} is refused`);
        assert.equal(answer.actor, null);
        assert.equal(seen.length, mark, `${who} is refused before anything at all is read`);
      }

      mark = seen.length;
      const somebodyElse = await supportChatDesk(session({ hrId: "E-1", role: "Medical Rep" }));
      assert.equal(somebodyElse.forbidden?.status, 403, "🔴 HEADLINE 6: somebody else, signed in, is refused while the owner is away");
      assert.deepEqual(seen.slice(mark).map((entry) => `${entry.kind}:${entry.table}`), ["read:support_bot_settings"], "at the cost of one setting row — no account and no ticket is read");

      mark = seen.length;
      const owner = await supportChatDesk(session({ hrId: "B-10", role: "Super Admin" }));
      assert.equal(owner.actor?.role, "owner");
      assert.equal(seen.length, mark, "the Super Admin costs no read");

      // The same named person is not served once their own account says no.
      for (const [why, hrId] of [["whose login was switched off", "O-1"], ["who has left the company", "L-1"], ["that is a test account", "T-1"]] as const) {
        standIn.tables.support_bot_settings = [deskRow({ ...AWAY, standInHrId: hrId })];
        assert.equal((await supportChatDesk(session({ hrId, role: "HR Operations" }))).forbidden?.status, 403, `a stand-in ${why} is not served`);
      }

      // The switch is read from the database on EVERY request. Changed here underneath, as another server
      // saving it would: a copy remembered from the request before must not keep the door open.
      standIn.tables.support_bot_settings = [deskRow(AWAY)];
      assert.equal((await supportChatDesk(salma)).forbidden, null);
      standIn.tables.support_bot_settings = [deskRow({ ...AWAY, away: false })];
      assert.equal((await supportChatDesk(salma)).forbidden?.status, 403, "🔴 HEADLINE 6: the moment the away switch is off the stand-in is out — asked of the database, never of a remembered copy");
      standIn.tables.support_bot_settings = [deskRow(AWAY)];
      standIn.failReads = { support_bot_settings: { body: { code: "XX000", message: "stand-in: the settings cannot be read" }, status: 500 } };
      assert.equal((await supportChatDesk(salma)).forbidden?.status, 403, "🔴 a switch that cannot be read admits nobody");
      standIn.failReads = {};

      // What the stand-in does reaches the employee under the stand-in's OWN name, and is kept as theirs.
      const actor = (await supportChatDesk(salma)).actor!;
      await withBotKey(TEST_BOT_KEY, async () => {
        mark = seen.length;
        await takeSupportTicket({ actor, conversationId: TICKET });
        await replyToSupportTicket({ actor, conversationId: TICKET, text: "Press Validate again from the list." });
        const sent = outboundCalls(seen.slice(mark)).map((entry) => String((entry.body as { text?: unknown } | null)?.text ?? ""));
        assert.equal(sent.length, 2, "one message to the employee for I'll handle it, one for the reply");
        for (const said of sent) {
          assert.ok(said.includes(STAND_IN.name) && said.includes("on behalf of Omar Gawish"), `🔴 HEADLINE 6: a stand-in's words go out under the stand-in's name, never as the owner's own (${said})`);
        }
        assert.ok(sent[1]!.endsWith("Press Validate again from the list."), "the reply itself is sent whole");

        // A saved answer is sent to other employees as the HR Manager's own: never made from a stand-in's reply.
        await assert.rejects(
          saveSupportAnswerFromTicket({ actor, conversationId: TICKET }),
          (error: unknown) => (error as { status?: number }).status === 403,
          "🔴 a stand-in can never save an answer for the bot to give again",
        );
        const kept = await answersPost(request("POST", `${SUPPORT_ADMIN_API}/answers`, { hrId: "B-10", role: "Super Admin" }, { action: "keep", ticket: TICKET }));
        assert.equal(kept.status, 400, "and the owner is not offered the stand-in's reply as his own answer either");
        assert.equal(((await kept.json()) as { message?: string }).message, "Send your reply on this ticket first. The answer that is saved is the last reply of yours that reached the person.");
        assert.equal(standIn.tables.support_bot_answers?.length ?? 0, 0);

        await closeSupportTicket({ actor, conversationId: TICKET, solved: true });
      });

      const theirs = (standIn.tables.support_bot_messages ?? []).filter((row) => row.sent_by_hr_id !== undefined && row.sent_by_hr_id !== null);
      assert.deepEqual(
        theirs.map((row) => ({ author: row.author, by: row.sent_by_hr_id, key: row.wording_key })),
        [
          { author: "bot", by: "S-7", key: "standin_handling" },
          { author: "owner", by: "S-7", key: "standin_reply" },
          { author: "bot", by: "S-7", key: "closed_by_standin" },
        ],
        "each row says who sent it, and that it was the stand-in",
      );
      const ticket = standIn.tables.support_bot_conversations?.[0];
      assert.equal((ticket?.context as { handlingBy?: string } | undefined)?.handlingBy, STAND_IN.name, "the list shows who took the ticket");
      assert.ok(String(ticket?.last_message_preview).startsWith(`${STAND_IN.name}: `), `and whose line the last one is (${String(ticket?.last_message_preview)})`);
      assert.equal(ticket?.status, "closed");
    },
    RESETS,
  );
}

async function testTheOwnersGuidesDeskAndSavedAnswers() {
  const owner = { hrId: "B-10", role: "Super Admin" };
  const standIn = staffedWorld(null);
  standIn.tables.support_bot_messages!.push({ author: "owner", body: OWNER_REPLY_TEXT, conversation_id: TICKET, created_at: "2026-12-05T09:05:00.000Z", direction: "out", id: OWNER_REPLY, kind: "text", send_error: null, wording_key: "owner_reply" });

  type Answer = { body: Record<string, unknown>; status: number };
  const call = async (handler: Handler, method: "GET" | "POST", path: string, body?: unknown): Promise<Answer> => {
    const response = await handler(request(method, `${SUPPORT_ADMIN_API}/${path}`, owner, body));
    return { body: (await response.json()) as Record<string, unknown>, status: response.status };
  };

  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      await withBotKey(null, async () => {
        // ── Guide pages: nothing is approved until he approves it, and what is approved is the text of today.
        const first = SUPPORT_GUIDES[0]!;
        const second = SUPPORT_GUIDES[1]!;
        const withLink = SUPPORT_GUIDES.find((guide) => guide.body.en.includes("{link}"))!;
        assert.ok(first && second && withLink, "the bot has guide pages, and at least one carries its page's address");

        const before = await call(guidesGet, "GET", "guides");
        assert.deepEqual(before.body.counts, { approved: 0, changed: 0, waiting: SUPPORT_GUIDES.length }, "🔴 HEADLINE 7: until the owner approves it, every guide page waits — none is approved by default");

        const guideRefusals: Array<[Record<string, unknown>, string]> = [
          [{}, "Choose what to do with the page."],
          [{ action: "approve" }, "Choose at least one page to approve."],
          [{ action: "approve", keys: ["page_that_does_not_exist"] }, "That is not a guide page the bot has."],
          [{ action: "approve", keys: [first.key, "page_that_does_not_exist"] }, "That is not a guide page the bot has."],
          [{ action: "save", bodyText: "Some words. {link}", key: withLink.key, language: "fr" }, "Choose English or Arabic."],
          [{ action: "save", bodyText: "Words with no address.", key: withLink.key, language: "en" }, "Keep {link} in the text — the bot puts the page's address there."],
          [{ action: "save", bodyText: "Your pay is {salary}. {link}", key: withLink.key, language: "en" }, "{salary} is not something the bot can fill in here."],
          [{ action: "withdraw", key: "page_that_does_not_exist" }, "That is not a guide page the bot has."],
        ];
        for (const [body, message] of guideRefusals) {
          const mark = seen.length;
          const answer = await call(guidesPost, "POST", "guides", body);
          assert.equal(answer.status, 400, `${JSON.stringify(body)} is refused (got ${answer.status})`);
          assert.equal(answer.body.message, message);
          assert.equal(writesTo(seen.slice(mark), "support_bot_guide_approvals").length, 0, `🔴 HEADLINE 7: ${JSON.stringify(body)} approves nothing — not even the real page beside a made-up one`);
        }

        const approved = await call(guidesPost, "POST", "guides", { action: "approve", keys: [first.key, second.key, first.key] });
        assert.equal(approved.status, 200, `pages are approved in a batch (got ${approved.status} ${JSON.stringify(approved.body)})`);
        assert.deepEqual(approved.body.counts, { approved: 2, changed: 0, waiting: SUPPORT_GUIDES.length - 2 });
        assert.deepEqual(
          standIn.tables.support_bot_guide_approvals?.map((row) => ({ by: row.approved_by_hr_id, key: row.guide_key, print: row.approved_fingerprint })),
          [first, second].map((guide) => ({ by: "B-10", key: guide.key, print: supportGuideFingerprint(guide) })),
          "🔴 HEADLINE 7: what is kept is the page's text as it stands today, and who approved it",
        );
        let mark = seen.length;
        await call(guidesPost, "POST", "guides", { action: "approve", keys: [first.key] });
        assert.equal(writesTo(seen.slice(mark), "support_bot_guide_approvals").length, 0, "approving an approved page again writes nothing");

        const edited = await call(guidesPost, "POST", "guides", { action: "save", bodyText: "Open the page and follow it. {link}", key: withLink.key, language: "en" });
        assert.equal(edited.status, 200);
        const editedRow = standIn.tables.support_bot_guide_approvals?.find((row) => row.guide_key === withLink.key);
        assert.deepEqual({ ar: editedRow?.body_ar, en: editedRow?.body_en, print: editedRow?.approved_fingerprint }, { ar: null, en: "Open the page and follow it. {link}", print: supportGuideFingerprint(withLink) }, "his own wording is kept in the language he wrote it in, and saving it approves the page");

        const withdrawn = await call(guidesPost, "POST", "guides", { action: "withdraw", key: first.key });
        assert.equal(withdrawn.status, 200);
        assert.ok(!standIn.tables.support_bot_guide_approvals?.some((row) => row.guide_key === first.key), "a withdrawn page has no approval left, so the bot stops sending it");
        assert.ok((standIn.tables.audit_logs ?? []).filter((row) => row.entity_type === "support_bot_settings").length >= 3, "approving, rewording and withdrawing a page are each written to the audit log");

        // ── His desk: the away switch and the stand-in.
        const desk = await call(deskGet, "GET", "desk");
        const deskView = desk.body.desk as { away: boolean; candidates: Array<{ key: string; label: string }>; standIn: unknown };
        assert.deepEqual({ away: deskView.away, standIn: deskView.standIn }, { away: false, standIn: null }, "🔴 HEADLINE 8: until he says so, he is not away and nobody stands in");
        assert.deepEqual(deskView.candidates.map((candidate) => candidate.label), ["Mona Adel — Medical Rep", "Salma Nabil — HR Operations"], "the list offers active people only — no test account, no switched-off login, nobody who left, no Super Admin");
        for (const hrId of ["S-7", "E-1", "s-7", "e-1"]) assert.ok(!JSON.stringify(desk.body).includes(hrId), `🔴 no HR ID reaches the browser from the desk (${hrId})`);

        const hours = { digestHours: [16, 10], nightFromHour: 22, nightToHour: 8 };
        const salmaKey = supportStandInKey(STAND_IN.hrId);
        assert.equal(deskView.candidates.find((candidate) => candidate.label.startsWith(STAND_IN.name))?.key, salmaKey);
        const deskRefusals: Array<[Record<string, unknown>, string]> = [
          [{ ...hours, away: true }, "Name a stand-in before you switch away on. Without one, nobody would be alerted in your place."],
          [{ ...hours, away: true, standInKey: STAND_IN.hrId }, "Choose the stand-in from the list."],
          [{ ...hours, away: true, standInKey: supportStandInKey("L-1") }, "Choose the stand-in from the list."],
          [{ ...hours, away: true, standInKey: supportStandInKey("T-1") }, "Choose the stand-in from the list."],
          [{ ...hours, away: true, standInKey: supportStandInKey("B-10") }, "Choose the stand-in from the list."],
          [{ ...hours, away: false, digestHours: [] }, "Choose between one and four hours for the digests."],
          [{ ...hours, away: false, digestHours: [9, 10, 11, 12, 13] }, "Choose between one and four hours for the digests."],
          [{ ...hours, away: false, nightFromHour: 24 }, "Choose the hour the night starts and the hour it ends."],
          [{ ...hours, away: false, digestHours: [10, 23] }, "23:00 is inside the night hours, when nothing is sent. Move it or change the night hours."],
        ];
        for (const [body, message] of deskRefusals) {
          mark = seen.length;
          const answer = await call(deskPost, "POST", "desk", body);
          assert.equal(answer.status, 400, `${JSON.stringify(body)} is refused (got ${answer.status})`);
          assert.equal(answer.body.message, message);
          assert.equal(writesTo(seen.slice(mark), "support_bot_settings").length, 0, `🔴 HEADLINE 8: ${JSON.stringify(body)} saves nothing`);
        }

        const salma = session(STAND_IN);
        assert.equal((await supportChatDesk(salma)).forbidden?.status, 403, "before he switches away on, the person he will name is refused like anybody else");
        const away = await call(deskPost, "POST", "desk", { ...hours, away: true, standInKey: salmaKey });
        assert.equal(away.status, 200, `the desk is saved (got ${away.status} ${JSON.stringify(away.body)})`);
        assert.deepEqual(
          standIn.tables.support_bot_settings?.map((row) => ({ by: row.updated_by_hr_id, key: row.setting_key, value: row.value })),
          [{ by: "B-10", key: "owner_desk", value: { away: true, digestHours: [10, 16], nightFromHour: 22, nightToHour: 8, standInHrId: "S-7" } }],
        );
        const awayView = away.body.desk as { says: string; standIn: Record<string, unknown> };
        assert.deepEqual(awayView.standIn, { key: salmaKey, name: STAND_IN.name, screen: true, stillServed: true, telegram: false });
        assert.ok(awayView.says.startsWith(`You are marked away: ${STAND_IN.name} is also alerted and can answer and close every chat until you switch it off.`), awayView.says);
        assert.equal((await supportChatDesk(salma)).actor?.role, "stand_in", "🔴 HEADLINE 8: what he saved on the desk is what opens the chats to the stand-in");

        const back = await call(deskPost, "POST", "desk", { ...hours, away: false, standInKey: salmaKey });
        assert.equal(back.status, 200);
        assert.equal((await supportChatDesk(salma)).forbidden?.status, 403, "🔴 HEADLINE 8: and switching away off closes them, with the stand-in still on file");
        assert.equal((standIn.tables.support_bot_settings?.[0]?.value as { standInHrId?: string }).standInHrId, "S-7");

        // ── "I'll handle it", from the screen.
        assert.equal((await call(takePost, "POST", "take", {})).body.message, "Open a ticket first.");
        const taken = await call(takePost, "POST", "take", { ticket: TICKET });
        assert.equal(taken.status, 200, `the owner takes a ticket (got ${taken.status} ${JSON.stringify(taken.body)})`);
        const takenTicket = standIn.tables.support_bot_conversations?.[0];
        assert.equal((takenTicket?.context as { handlingBy?: string }).handlingBy, "Omar Gawish", "the ticket says who is handling it");
        assert.equal(takenTicket?.status, "handed_over", "and stays open to answer and close");
        assert.equal(standIn.tables.support_bot_messages?.at(-1)?.wording_key, "owner_handling", "the employee is told somebody has seen it");
        const again = await call(takePost, "POST", "take", { ticket: TICKET });
        assert.deepEqual({ message: again.body.message, status: again.status }, { message: "Omar Gawish is already handling this ticket.", status: 409 });

        // ── An answer worth keeping: his own delivered reply, saved once.
        assert.deepEqual((await call(answersGet, "GET", "answers")).body.answers, []);
        assert.equal((await call(answersPost, "POST", "answers", {})).body.message, "Choose what to do with the answer.");
        assert.equal((await call(answersPost, "POST", "answers", { action: "keep" })).body.message, "Open a ticket first.");
        const kept = await call(answersPost, "POST", "answers", { action: "keep", ticket: TICKET });
        assert.equal(kept.status, 200, `his reply is kept (got ${kept.status} ${JSON.stringify(kept.body)})`);
        assert.equal(kept.body.already, false);
        assert.deepEqual(
          standIn.tables.support_bot_answers?.map((row) => ({ answer: row.answer_text, by: row.created_by_hr_id, from: row.source_conversation_id, language: row.language, question: row.question })),
          [{ answer: OWNER_REPLY_TEXT, by: "B-10", from: TICKET, language: "en", question: "The clinic has no sign" }],
          "the answer is his reply as it reached the person, under the question the person asked",
        );
        const twice = await call(answersPost, "POST", "answers", { action: "keep", ticket: TICKET });
        assert.equal(twice.body.already, true);
        assert.equal(standIn.tables.support_bot_answers?.length, 1, "pressing Save twice keeps one answer");

        const id = String(standIn.tables.support_bot_answers?.[0]?.id);
        assert.equal((await call(answersPost, "POST", "answers", { action: "save", id: "not-an-answer", isActive: false })).body.message, "That saved answer could not be found.");
        assert.equal((await call(answersPost, "POST", "answers", { action: "save", id })).body.message, "Nothing was changed.");
        assert.equal((await call(answersPost, "POST", "answers", { action: "save", answerText: "  ", id })).body.message, "Write the answer, or delete it instead.");
        assert.equal((await call(answersPost, "POST", "answers", { action: "save", id, isActive: false })).status, 200);
        assert.equal(standIn.tables.support_bot_answers?.[0]?.is_active, false, "an answer can be switched off without being lost");
        assert.equal((await call(answersPost, "POST", "answers", { action: "delete", id })).status, 200);
        assert.equal(standIn.tables.support_bot_answers?.length, 0);

        assert.equal(outboundCalls(seen).length, 0, "with no bot key on the server nothing here reaches Telegram");
      });
    },
    RESETS,
  );
}

/**
 * Which gate each route asks, read from the routes themselves. A session cookie cannot be made in a test,
 * so the stand-in's way through a ROUTE is pinned in two halves: `supportChatDesk` is called for real above,
 * and here every handler is shown to ask exactly one gate, before anything else is awaited — with the
 * stand-in's gate on the five chat routes and nowhere else.
 */
function testEveryDeskRouteAsksOneGateFirst() {
  const root = "app/api/admin/support-bot";
  const folders = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith("_")).map((entry) => entry.name).sort();
  assert.deepEqual(folders, ["answers", "audience", "chats", "close", "connection", "desk", "file", "fixes", "guides", "reply", "report", "take", "tickets", "wording"], "every route of the desk is known to this test: a new one is added here, with its gate, on purpose");
  assert.equal(new Set(DESK.map((route) => route.path.split("?")[0])).size, folders.length, "and every one of them is in the role sweep");

  const chats = new Set<string>();
  const deskOnly = new Set<string>();
  for (const folder of folders) {
    const source = stripComments(readFileSync(`${root}/${folder}/route.ts`, "utf8"));
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\(/).slice(1);
    assert.ok(handlers.length > 0, `${folder} has a handler`);
    for (const handler of handlers) {
      const desk = handler.indexOf("supportDeskForbidden(access)");
      const chat = handler.indexOf("supportChatDesk(access)");
      assert.ok(desk >= 0 !== chat >= 0, `every handler of ${folder} asks exactly one of the two gates`);
      // The chat gate is itself awaited (it reads the away switch), so its own `await` is not counted.
      const beforeTheGate = handler.slice(0, Math.max(desk, chat)).replace("await resolveAccessContext(request)", "").replace(/await $/, "");
      assert.ok(!beforeTheGate.includes("await "), `🔴 ${folder}: nothing is read or waited for before the gate has answered`);
      (chat >= 0 ? chats : deskOnly).add(folder);
    }
  }
  assert.deepEqual([...chats].sort(), ["close", "file", "reply", "take", "tickets"], "🔴 HEADLINE 6: the stand-in's gate is on the chats — the list, a ticket, a file in it, reply, close, I'll handle it — and on nothing else");
  assert.deepEqual([...chats].filter((folder) => deskOnly.has(folder)), [], "no route asks one gate in one handler and the other in the next");
}

/** Every object under `value` that carries this `href`. */
function navItems(value: unknown, href: string, found: Array<Record<string, unknown>> = []): Array<Record<string, unknown>> {
  if (Array.isArray(value)) for (const entry of value) navItems(entry, href, found);
  else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.href === href) found.push(record);
    for (const [key, entry] of Object.entries(record)) if (key !== "icon") navItems(entry, href, found);
  }
  return found;
}

function testTheScreenAndItsSidebarRow() {
  const rows = navItems(getNavigationSections("admin"), SUPPORT_BOT_ADMIN_PATH);
  assert.equal(rows.length, 1, "Phoenix Support has one row in the admin sidebar");
  assert.deepEqual(rows[0]!.roles, ["Super Admin"], "shown to the Super Admin only");
  assert.equal(rows[0]!.label, "Phoenix Support");
  assert.equal(navItems(getNavigationSections("hr"), SUPPORT_BOT_ADMIN_PATH).length, 0);
  assert.equal(navItems(getNavigationSections("employee-portal"), SUPPORT_BOT_ADMIN_PATH).length, 0);

  // The page is a server component a plain node run cannot render; its gate is two lines, read as text.
  // The behaviour behind them — who `canManageSupportBot` and `supportDeskRole` say yes to — is
  // tests/support-bot-rules.test.ts, and the same question asked by the routes is headline 6 above.
  const page = stripComments(readFileSync("app/(admin)/admin/phoenix-support/page.tsx", "utf8"));
  const who = page.indexOf('const role = canManageSupportBot(access) ? "owner" : supportDeskRole(access, await loadSupportOwnerDesk({ fresh: true }));');
  const gate = page.indexOf('if (!role) redirect("/admin");');
  assert.ok(who > 0, "the page asks who this is: the Super Admin, or the stand-in while the away switch — read fresh — is on");
  assert.ok(gate > who, "and turns away everybody else");
  assert.ok(gate < page.indexOf("loadSupportDeskBoard("), "before a single ticket is read");
  const guides = page.indexOf("loadSupportGuidesView()");
  assert.ok(guides > gate && page.lastIndexOf('role === "owner"', guides) > gate, "the guide pages are read for the owner alone");
  assert.ok(page.includes("role={role}"), "the screen is told which of the two it is drawn for");

  // The stand-in is shown the Chats tab and nothing else; every other tab is drawn for the owner only.
  const screen = stripComments(readFileSync("src/components/support-bot/support-bot-screen.tsx", "utf8"));
  assert.ok(screen.includes('const tabs = owner ? TABS : TABS.filter((item) => item.id === "chats");'), "a stand-in's screen has one tab");
  for (const tab of ["all", "guides", "answers", "wording", "desk", "connection"]) {
    assert.ok(screen.includes(`{owner && tab === "${tab}" ?`), `the ${tab} tab is drawn for the owner only`);
  }

  // The rep's button asks the server whether it is shown; it never decides that itself.
  const portalPage = stripComments(readFileSync("app/employee-portals/field-crm/[module]/page.tsx", "utf8"));
  assert.ok(portalPage.includes("supportHelpButtonFor(access)"), "the rep's page asks the server who sees Get help");
  const button = stripComments(readFileSync("src/components/phoenix-crm/get-help.tsx", "utf8"));
  assert.ok(button.includes("createContext(false)"), "🔴 with no answer from the server the button is NOT shown");
  assert.ok(button.includes('url.startsWith("https://t.me/")'), "the one link the screen opens is a Telegram address, whatever the server sent");

  // The voice-note player is the browser's own control, drawn as a rounded pill from a shadow tree no class on
  // the page reaches. The admin shell has no rule that squares it (globals.css RULE 1b is the portal's), so the
  // element carries the square edge itself, as the CRM's players do (tests/phoenix-crm-card-table-parity.test.ts).
  // Measured 6 Dec 2026 on a local test file: without the classes the player's corner pixel is the page behind it.
  const chats = stripComments(readFileSync("src/components/support-bot/support-bot-chats.tsx", "utf8"));
  const audio = chats.slice(chats.indexOf("<audio"), chats.indexOf("/>", chats.indexOf("<audio")));
  assert.ok(audio.length > 0, "the desk still plays a voice note");
  assert.ok(/[\s"]rounded-none[\s"]/.test(audio), "the desk's voice-note player is square on its own box");
  for (const part of ["[&::-webkit-media-controls-enclosure]:rounded-none", "[&::-webkit-media-controls-panel]:rounded-none"]) {
    assert.ok(audio.includes(part), `the desk's voice-note player carries ${part}, or it is a rounded pill on a square screen`);
  }
}

async function testTheReportTab() {
  const owner = { hrId: "B-10", role: "Super Admin" };
  const recently = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const TOLD_HR = "ZZ-9301";
  const TOLD_CHAT = "987650321";
  const standIn = world();
  standIn.tables.support_bot_conversations![0]!.created_at = recently(90);
  standIn.tables.support_bot_conversations![0]!.handed_over_at = recently(80);
  standIn.tables.support_bot_outages = [
    { announced_at: null, created_at: recently(12), decided_at: null, ended_at: null, ended_by: null, error_count: 5, first_seen_at: recently(20), id: OUTAGE, last_seen_at: recently(11), people_count: 3, screen_key: "phoenix_crm", screen_label: "Phoenix CRM", status: "proposed", told_count: 0 },
  ];
  standIn.tables.support_bot_outreach = [
    { chat_id: TOLD_CHAT, created_at: recently(300), dedupe_key: `returned_reminder:${TOLD_HR.toLowerCase()}:vacation:1:2026-12-05`, detail: "Annual leave · 3 days", hr_id: TOLD_HR, id: "66666666-6666-4666-8666-666666666666", kind: "returned_reminder", outage_id: null, person_name: "Test Person One", send_error: null, sent_at: recently(300), status: "sent" },
    { chat_id: TOLD_CHAT, created_at: recently(400), dedupe_key: `returned_seen:${TOLD_HR.toLowerCase()}:vacation:1`, detail: "Annual leave · 3 days", hr_id: TOLD_HR, id: "77777777-7777-4777-8777-777777777777", kind: "returned_seen", outage_id: null, person_name: "Test Person One", send_error: null, sent_at: null, status: "noted" },
  ];
  standIn.tables.phoenix_crm_validation_reviews = [
    { decided_at: recently(600), id: "v1", is_test: false, status: "approved" },
    { decided_at: recently(600), id: "v2", is_test: null, status: "rejected" },
    { decided_at: recently(600), id: "v3", is_test: true, status: "rejected" },
  ];
  standIn.tables.app_error_events = [1, 2, 3].map((n) => ({ created_at: recently(15), environment: "production", hr_id: `ZZ-930${n + 4}`, id: `e${n}`, login_id: null, message: "The page could not be loaded.", module_key: "phoenix_crm", module_label: "Phoenix CRM", role: "Medical Rep", route: "/phoenix-crm/list", source: "server", stack: null }));

  type Report = {
    ai: { off: boolean | null; periods: Array<{ calls: number; costText: string | null; label: string }> | null; priced: unknown[] };
    outages: Array<{ actions: string[]; id: string; peopleCount: number; screenLabel: string; statusText: string }> | null;
    outreach: Array<{ detail: string | null; kindLabel: string; personName: string | null; statusText: string }> | null;
    week: { numbers: { handedOver: number; opened: number }; refusalRate: number | null; refusals: { approved: number; rejected: number } | null } | null;
  };
  const read = async (response: Response) => ({ body: (await response.json()) as { error?: string; message?: string; report?: Report; success?: boolean }, raw: "", status: response.status });
  const post = async (body: unknown) => read(await reportPost(request("POST", `${SUPPORT_ADMIN_API}/report`, owner, body)));

  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      // With no meter function in the database the readings cannot be read: null, and everything else still arrives.
      const first = await reportGet(request("GET", `${SUPPORT_ADMIN_API}/report`, owner));
      const text = await first.clone().text();
      const { body } = await read(first);
      assert.equal(first.status, 200, `the Super Admin opens the Report tab (got ${first.status} ${text})`);
      assert.equal(body.report?.ai.periods, null, "🔴 HEADLINE 9: AI readings that could not be read arrive as null — the screen says so, and never shows a zero");
      assert.equal(body.report?.ai.off, false, "until he switches it, the AI is on");
      assert.deepEqual(body.report?.week?.numbers.opened, 1);
      assert.deepEqual(body.report?.week?.numbers.handedOver, 1);
      assert.deepEqual(body.report?.week?.refusals, { approved: 1, rejected: 1 }, "a test account's validation is not in the refusal rate");
      assert.equal(body.report?.week?.refusalRate, 50);
      assert.deepEqual(
        body.report?.outages?.map((outage) => ({ actions: outage.actions, id: outage.id, people: outage.peopleCount, screen: outage.screenLabel, status: outage.statusText })),
        [{ actions: ["tell", "skip"], id: OUTAGE, people: 3, screen: "Phoenix CRM", status: "Waiting for you. Nothing has been sent." }],
      );
      assert.deepEqual(
        body.report?.outreach?.map((row) => ({ detail: row.detail, kind: row.kindLabel, name: row.personName, status: row.statusText })),
        [{ detail: "Annual leave · 3 days", kind: "Reminder — a returned request", name: "Test Person One", status: "Sent" }],
        "what the bot sent on its own is listed by name; the first-sight note is not a message and is not listed",
      );
      assert.ok(!text.includes(TOLD_HR) && !text.toLowerCase().includes(TOLD_HR.toLowerCase()) && !text.includes(TOLD_CHAT), "🔴 HEADLINE 9: no HR ID and no Telegram number reaches the browser");
      assert.equal(anyWrite(seen).length, 0, "opening the tab writes nothing");

      // The meter, once the database can add it up.
      standIn.rpc!.phx_support_bot_ai_usage_summary = () => [{ calls: 4, input_tokens: 2_000_000, model: "claude-haiku-5-5", output_tokens: 0, provider: "anthropic", purpose: "understanding" }];
      const metered = (await read(await reportGet(request("GET", `${SUPPORT_ADMIN_API}/report`, owner)))).body.report?.ai.periods;
      assert.deepEqual(metered?.map((period) => [period.label, period.calls, period.costText]), [["Last 24 hours", 4, "$0.20"], ["Last 7 days", 4, "$0.20"], ["Last 30 days", 4, "$0.20"]]);

      // The off-switch: exactly on or off.
      for (const bad of [{ aiOff: "yes" }, { aiOff: 1 }, { aiOff: null }]) {
        const mark = seen.length;
        assert.equal((await post(bad)).status, 400, `${JSON.stringify(bad)} is not on or off`);
        assert.equal(anyWrite(seen.slice(mark)).length, 0, "and saves nothing");
      }
      const nothing = await post({});
      assert.deepEqual([nothing.status, nothing.body.error], [400, "Nothing was asked for."]);
      const off = await post({ aiOff: true });
      assert.equal(off.status, 200, JSON.stringify(off.body));
      assert.match(off.body.message ?? "", /^The AI is off\. The bot still answers with its buttons/);
      assert.equal(off.body.report?.ai.off, true);
      assert.deepEqual(standIn.tables.support_bot_settings?.filter((row) => row.setting_key === "ai_switch").map((row) => row.value), [{ off: true }]);
      assert.ok((standIn.tables.audit_logs ?? []).some((row) => String(row.summary ?? row.action_summary ?? JSON.stringify(row)).includes("Switched the Phoenix Support AI off")), "switching the AI off is written to the audit log");
      const on = await post({ aiOff: false });
      assert.equal(on.body.report?.ai.off, false);

      // "Tell them": refused for anything that is not one of the three buttons on a real notice.
      for (const bad of [{ outage: { action: "erase", id: OUTAGE } }, { outage: { action: "tell", id: "not-an-id" } }, { outage: { action: "tell" } }]) {
        assert.equal((await post(bad)).status, 400, `${JSON.stringify(bad)} is refused`);
      }
      assert.equal(standIn.tables.support_bot_outages![0]!.status, "proposed", "and the proposal has not moved");
      assert.match((await post({ outage: { action: "tell", id: "55555555-5555-4555-8555-55555555ffff" } })).body.message ?? "", /^That notice could not be found\./);

      const mark = seen.length;
      const told = await post({ outage: { action: "tell", id: OUTAGE } });
      assert.equal(told.status, 200, JSON.stringify(told.body));
      assert.match(told.body.message ?? "", /^The notice for “Phoenix CRM” is on\. None of the people who met the error has a chat with Phoenix Support, so nobody was written to yet\./);
      assert.equal(standIn.tables.support_bot_outages![0]!.status, "announced");
      assert.equal(standIn.tables.support_bot_outages![0]!.decided_by_hr_id, "B-10", "the decision carries who made it");
      assert.deepEqual(told.body.report?.outages?.[0]?.actions, ["fixed"]);
      assert.equal(outboundCalls(seen.slice(mark)).length, 0, "with nobody connected, nothing went to Telegram");
      const again = await post({ outage: { action: "tell", id: OUTAGE } });
      assert.match(again.body.message ?? "", /^Nothing was done: for “Phoenix CRM”, the notice was already sent\./, "🔴 HEADLINE 9: a second press does nothing");
      const fixed = await post({ outage: { action: "fixed", id: OUTAGE } });
      assert.match(fixed.body.message ?? "", /^“Phoenix CRM” is marked as fixed\. Nobody had been told, so nobody was written to\./);
      assert.deepEqual([standIn.tables.support_bot_outages![0]!.status, standIn.tables.support_bot_outages![0]!.ended_by], ["ended", "owner"]);
    },
    RESETS,
  );
}

async function testTheFixesTab() {
  const owner = { hrId: "B-10", role: "Super Admin" };
  const PERSON_HR = "ZZ-9401";
  const PERSON_CHAT = "987650401";
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  // Each request gets its OWN age. The tab lists the newest first, and two rows stamped by two calls of
  // "30 minutes ago" land a millisecond apart on a busy runner, which swapped them (CI, 8 Dec 2026).
  const fixRow = (id: string, field: string, oldValue: unknown, newValue: unknown, askedMinutesAgo: number) => ({
    chat_id: PERSON_CHAT,
    conversation_id: TICKET,
    created_at: minutesAgo(askedMinutesAgo),
    decided_at: null,
    decided_by_hr_id: null,
    field,
    hr_id: PERSON_HR,
    id,
    language: "en",
    new_value: newValue,
    old_value: oldValue,
    person_name: "Test Person One",
    status: "proposed",
    undo_until: null,
    undone_at: null,
    undone_by_hr_id: null,
    updated_at: minutesAgo(askedMinutesAgo),
    values_wiped_at: null,
  });
  const standIn = world();
  standIn.tables.employees = [{ hr_id: PERSON_HR, mobile_number: "01000000001", residence_address: "1 Test Street", residence_area: "Test Area", residence_city: "Test City", updated_at: minutesAgo(900) }];
  standIn.tables.employee_locations = [];
  standIn.tables.support_bot_fixes = [
    fixRow(FIX_MOBILE, "mobile_number", { mobile: "01000000001" }, { mobile: "01000000002" }, 30),
    fixRow(FIX_ADDRESS, "home_address", { address: "1 Test Street", area: "Test Area", city: "Test City" }, { address: "2 Test Road", area: "Test Area", city: "Test City" }, 31),
  ];
  standIn.tables.support_bot_fix_sessions = [];

  type Fixes = { claudeReady: boolean; fixes: Array<{ actions: string[]; id: string; newLine: string | null; oldLine: string | null; status: string }> | null };
  const read = async (response: Response) => {
    const raw = await response.text();
    return { body: JSON.parse(raw) as { fixes?: Fixes; message?: string; url?: string | null }, raw, status: response.status };
  };
  const post = async (body: unknown) => read(await fixesPost(request("POST", `${SUPPORT_ADMIN_API}/fixes`, owner, body)));
  const row = (id: string) => standIn.tables.support_bot_fixes!.find((candidate) => candidate.id === id)!;

  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      const first = await read(await fixesGet(request("GET", `${SUPPORT_ADMIN_API}/fixes`, owner)));
      assert.equal(first.status, 200, `the Super Admin opens the Fixes tab (got ${first.status} ${first.raw})`);
      assert.deepEqual(
        first.body.fixes?.fixes?.map((fix) => ({ actions: fix.actions, id: fix.id, newLine: fix.newLine, oldLine: fix.oldLine })),
        [
          { actions: ["approve", "reject"], id: FIX_MOBILE, newLine: "01000000002", oldLine: "01000000001" },
          { actions: ["approve", "reject"], id: FIX_ADDRESS, newLine: "2 Test Road, Test Area, Test City", oldLine: "1 Test Street, Test Area, Test City" },
        ].filter((expected) => first.body.fixes?.fixes?.some((fix) => fix.id === expected.id)),
        "a waiting request shows what the record holds beside what the person sent",
      );
      assert.equal(first.body.fixes?.fixes?.length, 2);
      assert.equal(first.body.fixes?.claudeReady, false, "with no Claude task set up the screen is told so");
      assert.ok(!first.raw.includes(PERSON_HR) && !first.raw.includes(PERSON_HR.toLowerCase()) && !first.raw.includes(PERSON_CHAT), "🔴 the tab hands a browser no HR ID and no Telegram number");

      for (const [bad, said] of [
        [{}, "Nothing was asked for."],
        [{ fix: { action: "approve", id: "not-a-request" } }, "That is not a request this screen has."],
        [{ fix: { action: "delete", id: FIX_MOBILE } }, "That is not a request this screen has."],
      ] as const) {
        const mark = seen.length;
        const answer = await post(bad);
        assert.equal(answer.status, 400, `${JSON.stringify(bad)} is refused (got ${answer.status})`);
        assert.equal(answer.body.message ?? (JSON.parse(answer.raw) as { error?: string }).error, said);
        assert.equal(anyWrite(seen.slice(mark)).length, 0, `${JSON.stringify(bad)} writes nothing`);
      }

      // Approve: the record changes, naming who decided it, and the request remembers what was there.
      const approved = await post({ fix: { action: "approve", id: FIX_MOBILE } });
      assert.equal(approved.status, 200, `Approve is done (got ${approved.status} ${approved.raw})`);
      assert.equal(standIn.tables.employees![0]!.mobile_number, "01000000002", "🔴 HEADLINE 10: the approved number is on the record");
      assert.equal(row(FIX_MOBILE).status, "approved");
      assert.equal(row(FIX_MOBILE).decided_by_hr_id, "B-10", "the decision carries who made it");
      assert.ok(typeof row(FIX_MOBILE).undo_until === "string", "and the time it can be undone until");
      assert.match(approved.body.message ?? "", /is now: 01000000002/);
      const audits = (standIn.tables.audit_logs ?? []).filter((entry) => entry.entity_type === "support_bot_fix");
      assert.equal(audits.length, 1, "the decision is in the audit log");
      assert.ok(!JSON.stringify(audits).includes("01000000002"), "🔴 the audit row names the detail and who decided, never the value");

      const again = await post({ fix: { action: "approve", id: FIX_MOBILE } });
      assert.match(again.body.message ?? "", /^Nothing was done/, "a second press does nothing");
      assert.equal(standIn.tables.audit_logs!.filter((entry) => entry.entity_type === "support_bot_fix").length, 1);

      // Undo: exactly what was there comes back, and the two values are no longer kept.
      const undone = await post({ fix: { action: "undo", id: FIX_MOBILE } });
      assert.equal(undone.status, 200, `Undo is done (got ${undone.status} ${undone.raw})`);
      assert.equal(standIn.tables.employees![0]!.mobile_number, "01000000001", "🔴 HEADLINE 10: Undo puts back exactly the number that was there");
      assert.deepEqual([row(FIX_MOBILE).status, row(FIX_MOBILE).old_value, row(FIX_MOBILE).new_value, row(FIX_MOBILE).undone_by_hr_id], ["undone", null, null, "B-10"]);
      assert.ok(row(FIX_MOBILE).values_wiped_at, "and says when they were wiped");

      // Do not approve: nothing on the record changes, and the values go at once.
      const refused = await post({ fix: { action: "reject", id: FIX_ADDRESS } });
      assert.equal(refused.status, 200, `Do not approve is done (got ${refused.status} ${refused.raw})`);
      assert.deepEqual([row(FIX_ADDRESS).status, row(FIX_ADDRESS).old_value, row(FIX_ADDRESS).new_value], ["rejected", null, null]);
      assert.equal(standIn.tables.employees![0]!.residence_address, "1 Test Street", "🔴 a refused address never reaches the record");
      assert.equal((standIn.tables.employee_locations ?? []).length, 0);

      // The list now shows no value for either, in words.
      const after = await read(await fixesGet(request("GET", `${SUPPORT_ADMIN_API}/fixes`, owner)));
      assert.deepEqual(after.body.fixes?.fixes?.map((fix) => [fix.oldLine, fix.newLine, fix.actions.length]), [
        [null, null, 0],
        [null, null, 0],
      ]);

      // Ask Claude, with no task set up: nothing is claimed, nothing is fired.
      const mark = seen.length;
      const claude = await post({ claude: { id: TICKET, source: "ticket" } });
      assert.equal(claude.status, 200);
      assert.equal(claude.body.message, "The Claude task is not set up in Phoenix yet, so nothing was started.");
      assert.equal(claude.body.url, null);
      assert.equal(writesTo(seen.slice(mark), "support_bot_fix_sessions").length, 0, "no session is claimed");
      assert.equal(outboundCalls(seen).length, 0, "with no bot key and no Claude task nothing here leaves Phoenix");
    },
    RESETS,
  );
}

export async function runSupportBotRoutesTests(): Promise<void> {
  await testEveryRoleButTheSuperAdminIsRefused();
  await testTheSuperAdminIsServedAndCrossSiteIsNot();
  await testOpeningATicketMarksItReadAndNothingElse();
  await testALinkIsNeverMadeForSomebodyWhoIsNotThemself();
  await testTheStandInOpensTheChatsOnlyWhileTheOwnerIsAway();
  await testTheOwnersGuidesDeskAndSavedAnswers();
  await testTheReportTab();
  await testTheFixesTab();
  testEveryDeskRouteAsksOneGateFirst();
  testTheScreenAndItsSidebarRow();
}
