import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GET as audienceGet, POST as audiencePost } from "../app/api/admin/support-bot/audience/route.ts";
import { GET as chatsGet } from "../app/api/admin/support-bot/chats/route.ts";
import { POST as closePost } from "../app/api/admin/support-bot/close/route.ts";
import { GET as connectionGet, POST as connectionPost } from "../app/api/admin/support-bot/connection/route.ts";
import { GET as fileGet } from "../app/api/admin/support-bot/file/route.ts";
import { POST as replyPost } from "../app/api/admin/support-bot/reply/route.ts";
import { GET as ticketsGet } from "../app/api/admin/support-bot/tickets/route.ts";
import { GET as wordingGet, POST as wordingPost } from "../app/api/admin/support-bot/wording/route.ts";
import { GET as connectGet } from "../app/api/support-bot/connect/route.ts";
import { POST as helpLinkPost } from "../app/api/support-bot/help-link/route.ts";
import { getNavigationSections } from "../src/config/system-navigation.ts";
import { phoenixRoles } from "../src/lib/auth/permissions.ts";
import { SUPPORT_ADMIN_API, SUPPORT_BOT_ADMIN_PATH, SUPPORT_BOT_CONNECT_PATH, SUPPORT_BOT_HELP_LINK_PATH } from "../src/lib/support-bot/rules.ts";
import { invalidateSupportHelpAudienceCache, invalidateSupportWordingCache } from "../src/lib/support-bot/store.ts";
import { stripComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, RATE_LIMIT_ALLOWS, devAuthRequest, outboundCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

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
// ─────────────────────────────────────────────────────────────────────────────

const TICKET = "11111111-1111-4111-8111-111111111111";
const MESSAGE = "22222222-2222-4222-8222-222222222222";
const PICTURE = "33333333-3333-4333-8333-333333333333";
const BLOCKED = "44444444-4444-4444-8444-444444444444";
const RESETS = { env: DEV_AUTH_ENV, resets: [invalidateSupportHelpAudienceCache, invalidateSupportWordingCache] };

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

  const standIn = world();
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

  // The page is a server component a plain node run cannot render; its gate is one line, read as text.
  // The behaviour behind it — who `canManageSupportBot` says yes to — is tests/support-bot-rules.test.ts.
  const page = stripComments(readFileSync("app/(admin)/admin/phoenix-support/page.tsx", "utf8"));
  const gate = page.indexOf('if (!canManageSupportBot(access)) redirect("/admin");');
  assert.ok(gate > 0, "the page turns away everyone but the Super Admin");
  assert.ok(gate < page.indexOf("loadSupportDeskBoard("), "before a single ticket is read");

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

export async function runSupportBotRoutesTests(): Promise<void> {
  await testEveryRoleButTheSuperAdminIsRefused();
  await testTheSuperAdminIsServedAndCrossSiteIsNot();
  await testOpeningATicketMarksItReadAndNothingElse();
  await testALinkIsNeverMadeForSomebodyWhoIsNotThemself();
  testTheScreenAndItsSidebarRow();
}
