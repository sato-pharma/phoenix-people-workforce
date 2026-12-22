import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import bcrypt from "bcryptjs";

import { aegisEntryKey, aegisMessagesToken, aegisOrigin } from "@/lib/aegis/config.ts";
import { aegisDoorOf, aegisMessageNumber } from "@/lib/aegis/door.ts";
import { AEGIS_ENTRY_LIMIT, handleAegisEntryRequest, whyNotThisSession } from "@/lib/aegis/entry.ts";
import { AegisFeedError, parseAegisFeed, readAegisFeed, type AegisFeed, type AegisMessage } from "@/lib/aegis/feed.ts";
import { EMPTY_AEGIS_LINK, aegisLinkOf, aegisPersonOf, type AegisLink } from "@/lib/aegis/link.ts";
import { AEGIS_LOOKS_WITHIN_MS, AEGIS_MOST_A_PERSON, AEGIS_TELL_FIRST_MS, AEGIS_TELL_OTHERS_MS, runAegisMessages, type AegisMessagesDeps } from "@/lib/aegis/messages.ts";
import { AEGIS_TICKET_SECONDS, aegisEntryAddress, signAegisTicket } from "@/lib/aegis/ticket.ts";
import type { AccessContext } from "@/lib/auth/permissions.ts";
import { forbiddenError } from "@/lib/http/api-errors.ts";
import { NOTIFICATION_TYPES } from "@/lib/notifications/notification-types.ts";
import { resolveNotificationPolicy } from "@/lib/notifications/policy.ts";
import { ORPHANED_DELIVERY_CLAIM_REASON, type SystemNotificationResult } from "@/lib/notifications/system.ts";
import { rateLimitIdentity } from "@/lib/security/api-rate-limit.ts";

import { stripComments } from "./support/comment-strip.ts";
import { RATE_LIMIT_ALLOWS, outboundCalls, withPostgrestStandIn, writesTo, writtenRow, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";
import { quietHoursAroundNow } from "./support/quiet-hours-window.ts";

/**
 * AEGIS INSIDE PHOENIX (owner, 22 Dec 2026: "من جوه Phoenix"; docs/aegis-in-phoenix.md).
 *
 * AEGIS is the company's separate quality system. Phoenix shows people the short messages it prepared,
 * and vouches once for a person who wants to choose their AEGIS password. What this suite pins:
 *
 *  1. unset is off, and a setting of the wrong shape is unset;
 *  2. AEGIS's answer is somebody else's words: a line is kept only in the exact shape agreed, a text with
 *     a link, an address or markup never reaches a phone, and the token never follows a redirect;
 *  3. the ticket is what AEGIS accepts: read here by the rules AEGIS reads it with;
 *  4. the way in refuses everything but the person themself, their own Phoenix password, five tries, and
 *     leaves a trace before the ticket exists;
 *  5. a message is told once, urgent first, by the bell and push only, and never to somebody without an
 *     open login: something that cannot wait for such a person is told to AEGIS's administrators. Section
 *     6 runs the REAL notification engine in memory for this;
 *  7. an AEGIS that is down, or answers and looks at nothing, is told to its administrators, one by one,
 *     each once, and so is its return.
 *
 * Everyone here is invented.
 */

const AEGIS = "https://aegis.stand-in.invalid";
const TOKEN = "stand-in-messages-token-0123456789-abcdef"; // gitleaks:allow — invented
/** 22 Dec 2026, 09:00 in Cairo. */
const NOW = Date.parse("2026-12-22T07:00:00.000Z");
const MINUTE = 60_000;

const pair = generateKeyPairSync("ed25519");
const PRIVATE_KEY = String(pair.privateKey.export({ format: "jwk" }).d);
const LINKED: Record<string, string> = { AEGIS_ENTRY_PRIVATE_KEY: PRIVATE_KEY, AEGIS_MESSAGES_TOKEN: TOKEN, AEGIS_URL: AEGIS };

const line = (over: Record<string, unknown> = {}) => ({
  at: "2026-12-22T07:00:00.000Z",
  hrId: "MR-77",
  id: 41,
  path: "/m/41",
  text: "عندك حاجتين في AEGIS النهارده. أقرب ميعاد: الخميس.",
  title: "شغلك في AEGIS النهارده",
  urgent: false,
  ...over,
});
const frame = (over: Record<string, unknown> = {}) => ({
  admins: ["Q-1", "Q-2"],
  at: "2026-12-22T07:00:00.000Z",
  lookedAt: "2026-12-22T06:59:00.000Z",
  messages: [line()],
  people: [{ hrId: "MR-77", mayChoose: true, signsIn: false }],
  ...over,
});
const answerOf = (body: unknown, status = 200) => async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

/** AEGIS's own reading of a ticket (src/lib/phoenix-entry.ts there), so that a change on this side alone fails here. */
function asAegisReads(ticket: string, key: KeyObject, now: number): { by: string; exp: number; hr: string; iat: number; jti: string } | null {
  const parts = /^([A-Za-z0-9_-]{20,600})\.([A-Za-z0-9_-]{86})$/.exec(ticket);
  if (!parts) return null;
  const [, payload, signature] = parts;
  if (!verify(null, Buffer.from(`aegis-entry.v1.${payload}`), key, Buffer.from(signature, "base64url"))) return null;
  const t = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  if (t.aud !== "aegis" || t.by !== "password" || typeof t.hr !== "string" || t.hr.length > 60 || typeof t.jti !== "string" || t.jti.length < 16) return null;
  const seconds = now / 1000;
  return t.exp - t.iat > 120 || t.exp <= t.iat || t.exp + 30 < seconds || t.iat - 30 > seconds ? null : t;
}

const REP: AccessContext = { hrId: "mr-77", loginId: "mr.seventy.seven", role: "Medical Rep", scope: "self", source: "session" };
const link = (over: Partial<AegisLink> = {}): AegisLink => ({ ...EMPTY_AEGIS_LINK, admins: ["Q-1", "Q-2", "Q-3"], people: [{ hrId: "MR-77", mayChoose: true, signsIn: false }], ...over });
const sent = (channel: "in_app" | "push" = "in_app"): SystemNotificationResult => ({ deliveries: [{ channel, idempotencyKey: "k", status: "sent" }], eventId: "1", eventKey: "k" });

type Notice = Parameters<AegisMessagesDeps["send"]>[0];

/** The step with a clock and a memory of its own; what a test does not say is the ordinary day. */
function step(over: Partial<AegisMessagesDeps> & { feed?: AegisFeed; startLink?: AegisLink | null } = {}) {
  const state = { link: over.startLink === undefined ? link() : over.startLink, now: NOW, saved: 0 };
  const notices: Notice[] = [];
  const deps: AegisMessagesDeps = {
    activeLogins: async (hrIds) => new Map(hrIds.map((hrId) => [hrId.toLowerCase(), hrId.toUpperCase()])),
    alreadyTold: async () => new Set(),
    load: async () => (state.link ? structuredClone(state.link) : null),
    names: async (hrIds) => new Map(hrIds.map((hrId) => [hrId.toLowerCase(), `Stand-in ${hrId}`])),
    now: () => state.now,
    read: async () => over.feed ?? parseAegisFeed(frame()),
    save: async (next) => {
      state.link = structuredClone(next);
      state.saved += 1;
    },
    send: async (notice) => {
      notices.push(notice);
      return sent();
    },
    ...over,
  };
  return { deps, notices, state };
}
const silent: AegisMessagesDeps["read"] = async () => {
  throw new AegisFeedError("has not answered", "TimeoutError");
};
const keyOf = (notice: Notice) => String(notice.metadata?.idempotencyKey);

async function quietly<T>(body: () => Promise<T>): Promise<T> {
  const real = { error: console.error, info: console.info, log: console.log, warn: console.warn };
  Object.assign(console, { error: () => undefined, info: () => undefined, log: () => undefined, warn: () => undefined });
  try {
    return await body();
  } finally {
    Object.assign(console, real);
  }
}

// ── The company in memory, for the parts that run the real engine and the real password check ──────

const PASSWORD = "Stand-in-Phoenix-password-9"; // gitleaks:allow — invented
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

function company(): Record<string, Row[]> {
  const login = (hr_id: string, login_id: string, over: Row = {}): Row => ({
    auth_email: `phx-${login_id}@auth.phoenix.local`, hr_id, is_active: true, is_test_persona: false, login_id, name: `Stand-in ${hr_id}`, password_hash: PASSWORD_HASH, role: "Medical Rep", session_version: 1, ...over,
  });
  return {
    aegis_link: [{ admins: [], down_since: null, down_why: null, id: 1, last_answer_at: null, people: [], told: [] }],
    app_auth_users: [
      login("MR-77", "mr.seventy.seven"),
      login("MR-78", "mr.seventy.eight"),
      login("MR-79", "mr.left", { is_active: false }),
      login("MR-80", "TEST-mirror", { is_test_persona: true }),
      login("Q-1", "q.one"),
      login("Q-2", "q.two"),
    ],
    employees: ["MR-77", "MR-78", "MR-79", "MR-80", "Q-1", "Q-2"].map((hr_id) => ({ employment_status: "active", full_name: `Stand-in ${hr_id}`, hr_id, manager_hr_id: null, work_email: `${hr_id.toLowerCase()}@stand-in.invalid` })),
    notification_preferences: [],
    push_subscriptions: ["MR-77", "MR-78", "Q-1", "Q-2"].map((hr_id) => ({ hr_id, status: "subscribed" })),
    telegram_connections: [{ hr_id: "MR-77", status: "connected", telegram_chat_id: "1" }],
  };
}

const ENGINE_ENV: Record<string, string> = { ...LINKED, NEXT_PUBLIC_ONESIGNAL_APP_ID: "stand-in-app", ONESIGNAL_REST_API_KEY: "stand-in-push-key" };
const PUSH = "onesignal.com";

/** The company, an AEGIS that answers `body`, and a push service that takes everything. */
const world = (body: unknown | null, over: Partial<StandIn> = {}): StandIn => ({
  outbound: (seen) =>
    seen.target === PUSH
      ? { body: { id: "stand-in-push" }, status: 200 }
      : seen.target === new URL(AEGIS).host && body !== null
        ? { body, status: 200 }
        : null,
  tables: company(),
  ...over,
});
const inTheEngine = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>, env = ENGINE_ENV) => quietly(() => withPostgrestStandIn(standIn, body, { env }));
const pushes = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === PUSH).map((call) => call.body as Record<string, unknown>);
const events = (standIn: StandIn) => standIn.tables.notification_events ?? [];
const deliveries = (standIn: StandIn, hrId?: string) => (standIn.tables.notification_deliveries ?? []).filter((row) => !hrId || row.recipient_hr_id === hrId);
const linkRow = (standIn: StandIn) => standIn.tables.aegis_link[0];

export async function runAegisInPhoenixTests(): Promise<void> {
  // Every check runs, and the failure names each one that broke.
  const failures: string[] = [];
  async function check(name: string, body: () => void | Promise<void>): Promise<void> {
    try {
      await body();
    } catch (error) {
      failures.push(`[${name}] ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── 1. Unset is off ───────────────────────────────────────────────────────────────────────────────
  await check("settings: an address is https with nothing behind it, or a developer's own machine", () => {
    assert.equal(aegisOrigin({ AEGIS_URL: " https://aegis.stand-in.invalid/somewhere?x=1 " }), AEGIS);
    assert.equal(aegisOrigin({ AEGIS_URL: "http://localhost:3200" }), "http://localhost:3200");
    for (const bad of [undefined, "", "aegis.stand-in.invalid", "http://aegis.stand-in.invalid", "javascript:alert(1)", "https://user:pass@aegis.stand-in.invalid", "http://localhost.evil.invalid"]) {
      assert.equal(aegisOrigin({ AEGIS_URL: bad }), null, `HEADLINE: ${String(bad)} is no address of AEGIS: the token and the tickets would go there`);
    }
  });
  await check("settings: a token and a key of the wrong shape are not set", () => {
    assert.equal(aegisMessagesToken({ AEGIS_MESSAGES_TOKEN: ` ${TOKEN} ` }), TOKEN);
    for (const bad of [undefined, "", "short", "x".repeat(31), `${"x".repeat(32)} ${"x".repeat(8)}`]) assert.equal(aegisMessagesToken({ AEGIS_MESSAGES_TOKEN: bad }), null, `the token "${String(bad)}" is not one`);
    assert.equal(aegisEntryKey({ AEGIS_ENTRY_PRIVATE_KEY: PRIVATE_KEY })?.asymmetricKeyType, "ed25519");
    for (const bad of [undefined, "", PRIVATE_KEY.slice(1), `${PRIVATE_KEY}A`, "-----BEGIN PRIVATE KEY-----"]) assert.equal(aegisEntryKey({ AEGIS_ENTRY_PRIVATE_KEY: bad }), null);
  });
  await check("settings: with an address or a token missing the step asks nobody and writes nothing", async () => {
    for (const missing of ["AEGIS_URL", "AEGIS_MESSAGES_TOKEN"]) {
      const standIn = world(frame());
      await inTheEngine(
        standIn,
        async (seen) => {
          assert.deepEqual(await runAegisMessages(), { failed: 0, noLogin: 0, sent: 0, status: "off", waiting: 0 });
          assert.equal(seen.length, 0, `HEADLINE: without ${missing} not one request is made`);
        },
        { ...ENGINE_ENV, [missing]: "" },
      );
    }
  });

  // ── 2. AEGIS's answer is somebody else's words ────────────────────────────────────────────────────
  await check("answer: the agreed shape is read whole", () => {
    const isolated = "الميعاد \u2066Thu 24 Dec\u2069.";
    const feed = parseAegisFeed(frame({ messages: [line(), line({ id: 42, path: "/m/42", text: isolated, urgent: true })] }));
    assert.equal(feed.refused, 0);
    assert.deepEqual(feed.admins, ["Q-1", "Q-2"]);
    assert.deepEqual(feed.people, [{ hrId: "MR-77", mayChoose: true, signsIn: false }]);
    assert.deepEqual(feed.messages.map((m) => [m.id, m.hrId, m.urgent]), [[41, "MR-77", false], [42, "MR-77", true]]);
    assert.equal(feed.messages[1].text, isolated, "the marks that keep a date the right way round inside Arabic are kept");
    assert.equal(feed.lookedAt, "2026-12-22T06:59:00.000Z");
    assert.equal(parseAegisFeed(frame({ lookedAt: null })).lookedAt, null, "an AEGIS that never looked says so");
    // "e.g." and a version number are words, not addresses.
    assert.equal(parseAegisFeed(frame({ messages: [line({ text: "SOP QAS012 version 2.0, e.g. its form, is due on 24 Dec." })] })).messages.length, 1);
  });
  await check("answer: a line that is not in the shape is left out and counted, and the others go on", () => {
    const bad: Array<[string, Record<string, unknown>]> = [
      ["a link", { text: "Open https://evil.invalid now" }],
      ["a link to a machine with no dot in its name", { text: "Open http://aegis/m now" }],
      ["a bare address of a site", { text: "Sign in at aegis-login.com today" }],
      ["www", { text: "See www.evil.invalid" }],
      ["two words with a dot between them, whatever the second is", { text: "Sign in at aegis-login.shop today" }],
      ["a short link", { text: "Read bit.ly/3xAegis" }],
      ["an Arabic address", { text: "ادخل على ايجيس.مصر الآن" }],
      ["a bare number address", { text: "Open 10.20.30.40 now" }],
      ["an e-mail address", { text: "Write to help@evil.invalid" }],
      ["markup", { text: "<b>Now</b>" }],
      ["a link in the title", { title: "Go to evil.net" }],
      ["a mark that turns text round", { text: "abc\u202edcba" }],
      ["a control character", { text: "a\u0007b" }],
      ["an empty text", { text: "   " }],
      ["a text too long for a phone", { text: "a ".repeat(500) }],
      ["a title too long", { title: "a ".repeat(100) }],
      ["no person", { hrId: "" }],
      ["a person that is not an HR id", { hrId: "MR-77' or 1=1" }],
      ["a number that is not one", { id: "41" }],
      ["a number out of range", { id: 0, path: "/m/0" }],
      ["a path of its own", { path: "/admin" }],
      ["another message's path", { path: "/m/42" }],
      ["no moment", { at: "yesterday" }],
      ["urgent as a word", { urgent: "yes" }],
    ];
    for (const [name, over] of bad) {
      const feed = parseAegisFeed(frame({ messages: [line(over), line({ id: 99, path: "/m/99" })] }));
      assert.deepEqual(feed.messages.map((m) => m.id), [99], `HEADLINE: a message with ${name} never reaches a phone`);
      assert.equal(feed.refused, 1, `a message with ${name} is counted`);
    }
    const doubled = parseAegisFeed(frame({ messages: [line(), line({ text: "Something else." })] }));
    assert.deepEqual([doubled.messages.length, doubled.refused], [1, 1], "one number is one message");
    const people = parseAegisFeed(frame({ admins: ["Q-1", 7], people: [{ hrId: "MR-77", mayChoose: "true", signsIn: false }, null, { hrId: "MR-78", mayChoose: false, signsIn: true }] }));
    assert.deepEqual([people.people.map((p) => p.hrId), people.admins, people.refused], [["MR-78"], ["Q-1"], 3], "nobody may choose a password by a word that only looks like yes");
  });
  await check("answer: a frame that is not the one agreed is no answer", () => {
    const many = (n: number, one: unknown) => Array.from({ length: n }, () => one);
    for (const body of [null, [], "x", {}, frame({ at: null }), frame({ people: null }), frame({ messages: {} }), frame({ admins: undefined }), frame({ lookedAt: undefined }), frame({ lookedAt: "a while ago" }), frame({ messages: many(1_001, line()) }), frame({ people: many(2_001, {}) }), frame({ admins: many(51, "Q-1") })]) {
      assert.throws(() => parseAegisFeed(body), (error: unknown) => error instanceof AegisFeedError && error.why === "has answered something Phoenix cannot read");
    }
  });
  await check("asking: one request, with the token, no redirect, no cache and a limit on time", async () => {
    const calls: Array<{ init: RequestInit; url: string }> = [];
    const feed = await readAegisFeed({ origin: AEGIS, token: TOKEN }, async (url, init) => {
      calls.push({ init: init ?? {}, url: String(url) });
      return new Response(JSON.stringify(frame()));
    });
    assert.equal(feed.messages.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${AEGIS}/api/phoenix/messages`);
    assert.equal(new Headers(calls[0].init.headers).get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(calls[0].init.redirect, "error", "HEADLINE: the token goes to AEGIS and nowhere AEGIS might point");
    assert.equal(calls[0].init.cache, "no-store");
    assert.ok(calls[0].init.signal instanceof AbortSignal);
  });
  await check("asking: each way of not answering has its own words", async () => {
    const why = async (fetcher: typeof fetch, timeoutMs?: number) => {
      try {
        await readAegisFeed({ origin: AEGIS, token: TOKEN }, fetcher, timeoutMs);
        return "answered";
      } catch (error) {
        assert.ok(error instanceof AegisFeedError, String(error));
        assert.ok(!error.message.includes(TOKEN), "the token is in no message");
        return error.why;
      }
    };
    assert.equal(await why(answerOf("", 401)), "has refused Phoenix's token");
    assert.equal(await why(answerOf("", 403)), "has refused Phoenix's token");
    assert.equal(await why(answerOf(frame(), 500)), "has not answered");
    assert.equal(await why(answerOf(frame(), 201)), "has not answered");
    assert.equal(await why(answerOf("<html>")), "has answered something Phoenix cannot read");
    assert.equal(await why(answerOf(JSON.stringify({ ...frame(), pad: "x".repeat(1_000_000) }))), "has answered something Phoenix cannot read", "an answer of more than a million characters is dropped while it is read");
    assert.equal(await why(async () => Promise.reject(new TypeError("fetch failed"))), "has not answered");
    // Headers at once and a body that never ends: the limit covers both.
    const endless: typeof fetch = async (_url, init) =>
      new Response(new ReadableStream({ start: (controller) => void init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "TimeoutError"))) }));
    // Node does not stay awake for a time limit alone, and here nothing else is running.
    let awake: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<string>((done) => void (awake = setTimeout(() => done("still waiting"), 5_000)));
    assert.equal(await Promise.race([why(endless, 40), late]), "has not answered", "HEADLINE: an answer that starts and never ends is no answer");
    clearTimeout(awake);
  });

  // ── 3. The ticket ─────────────────────────────────────────────────────────────────────────────────
  await check("ticket: AEGIS reads it by its own rules, for two minutes", () => {
    const key = aegisEntryKey(LINKED);
    assert.ok(key);
    const ticket = signAegisTicket("MR-77", key, NOW);
    const read = asAegisReads(ticket, pair.publicKey, NOW);
    assert.ok(read, "HEADLINE: AEGIS accepts what Phoenix signs");
    assert.equal(read.hr, "MR-77");
    assert.equal(read.exp - read.iat, AEGIS_TICKET_SECONDS);
    assert.ok(asAegisReads(ticket, pair.publicKey, NOW + 149_000), "the two clocks may differ by half a minute");
    assert.equal(asAegisReads(ticket, pair.publicKey, NOW + 151_000), null, "two minutes and that half minute, and no more");
    assert.equal(asAegisReads(ticket, generateKeyPairSync("ed25519").publicKey, NOW), null, "another key's ticket is nothing");
    const [payload, signature] = ticket.split(".");
    const other = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), hr: "Q-1" })).toString("base64url");
    assert.equal(asAegisReads(`${other}.${signature}`, pair.publicKey, NOW), null, "the name cannot be changed on the way");
    assert.notEqual(asAegisReads(signAegisTicket("MR-77", key, NOW), pair.publicKey, NOW)?.jti, read.jti, "each ticket has a mark of its own, so AEGIS can spend it once");
  });
  await check("ticket: it travels where no server and no log sees it", () => {
    const url = new URL(aegisEntryAddress(AEGIS, "abc.def"));
    assert.equal(url.pathname, "/set-up/phoenix");
    assert.equal(url.search, "");
    assert.equal(url.hash, "#t=abc.def", "HEADLINE: the ticket is after the #, which a browser never sends");
  });

  // ── 4. The way in ─────────────────────────────────────────────────────────────────────────────────
  const post = (body: unknown = { password: PASSWORD }, headers: Record<string, string> = { origin: "http://localhost:3000" }) =>
    new Request("http://localhost:3000/api/aegis/entry", { body: JSON.stringify(body), headers: { "content-type": "application/json", host: "localhost:3000", ...headers }, method: "POST" });
  type Overrides = NonNullable<Parameters<typeof handleAegisEntryRequest>[1]>;
  const OPEN = [{ hrId: "MR-77", mayChoose: true, signsIn: false }];

  /** One request with everything real but the session: the link, the limit, the password and the history are read and written in memory. */
  async function enter(input: { env?: Record<string, string>; limit?: StandIn["rpc"]; people?: unknown[]; request?: Request; times?: number; world?: Partial<StandIn> } & Pick<Overrides, "access" | "now"> = {}) {
    const standIn = world(null, { rpc: input.limit ?? RATE_LIMIT_ALLOWS, ...input.world });
    linkRow(standIn).people = input.people ?? OPEN;
    let response!: Response;
    const seen = await inTheEngine(standIn, async () => {
      for (let i = 0; i < (input.times ?? 1); i += 1) {
        response = await handleAegisEntryRequest(input.request ?? post(), { access: input.access ?? (async () => REP), env: input.env ?? LINKED, now: input.now ?? (() => NOW) });
      }
    });
    const history = writesTo(seen, "audit_logs").map(writtenRow);
    return { body: (await response.json()) as { error?: string; message?: string; url?: string }, history, response, seen, standIn };
  }

  await check("way in: the person, their own password, and a ticket for AEGIS's own spelling of them", async () => {
    const { body, history, response } = await enter();
    assert.equal(response.status, 200, JSON.stringify(body));
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const url = new URL(String(body.url));
    assert.equal(url.origin + url.pathname, `${AEGIS}/set-up/phoenix`);
    assert.equal(asAegisReads(url.hash.slice(3), pair.publicKey, NOW)?.hr, "MR-77", "HEADLINE: the session holds the id in small letters; the ticket carries it as AEGIS writes it");
    assert.equal(history.length, 1);
    assert.match(String(history[0].summary), /Went to AEGIS/);
    assert.ok(!JSON.stringify(history).includes(PASSWORD) && !JSON.stringify(history).includes(url.hash.slice(3)), "neither the password nor the ticket is in the history");
  });
  await check("way in: a wrong password gives nothing and is written down", async () => {
    for (const password of ["wrong", "", "x".repeat(201), 7, undefined]) {
      const { body, history, response } = await enter({ request: post({ password }) });
      assert.deepEqual([response.status, body.error, body.url], [403, "wrong_password", undefined], `the password ${String(password)} opens nothing`);
      assert.deepEqual(history.map((row) => row.summary), ["Way in to AEGIS refused: wrong Phoenix password"]);
    }
    const { response } = await enter({ request: new Request("http://localhost:3000/api/aegis/entry", { body: "not json", headers: { host: "localhost:3000" }, method: "POST" }) });
    assert.equal(response.status, 403, "a body that is not JSON is a wrong password, not a crash");
  });
  await check("way in: the five tries are the account's own, in the shared store", async () => {
    const used = new Map<string, number>();
    const limit: StandIn["rpc"] = {
      api_rate_limit_consume: (args) => {
        const n = (used.get(String(args.p_bucket_key)) ?? 0) + 1;
        used.set(String(args.p_bucket_key), n);
        return [{ allowed: n <= Number(args.p_limit), retry_after_seconds: n <= Number(args.p_limit) ? 0 : 300 }];
      },
    };
    const wrong = await enter({ limit, request: undefined, times: 5 });
    assert.equal(wrong.response.status, 200, "the fifth is still allowed");
    const sixth = await enter({ limit });
    assert.deepEqual([sixth.response.status, sixth.body.error, sixth.response.headers.get("retry-after")], [429, "rate_limited", "300"], "HEADLINE: the sixth is refused, even with the right password");
    assert.equal(sixth.history.length, 0);
    assert.equal(used.size, 1, "one bucket: the account's, whatever address it comes from");
    assert.deepEqual([AEGIS_ENTRY_LIMIT.limit, AEGIS_ENTRY_LIMIT.windowMs], [5, 15 * MINUTE]);
    const route = stripComments(readFileSync(new URL("../app/api/auth/change-password/route.ts", import.meta.url), "utf8"));
    assert.ok(route.includes(`scope: "${AEGIS_ENTRY_LIMIT.scope}"`) && route.includes("rateLimitIdentity({ actor: loginId, request })"), "HEADLINE: the tries are those of \"change my password\", not five more");
    const actor = rateLimitIdentity({ actor: "MR.Seventy.Seven", request: post() });
    assert.equal([...used.keys()][0], `auth:change-password:${createHash("sha256").update(actor).digest("hex")}`, "the bucket that page fills for the same login");
    const down = await enter({ limit: { api_rate_limit_consume: () => ({ body: { code: "57P03", message: "the database is starting up" }, status: 503 }) } });
    assert.deepEqual([down.response.status, down.body.url], [500, undefined], "a limit that cannot be counted is not a limit that passed");
  });
  await check("way in: never a view, a test account, a preview or a system session", async () => {
    const seatView = { expiresAt: 0, ownerLoginId: "owner", personName: "Stand-in" };
    const persona = { loginId: "TEST-1", mirrorsHrId: "MR-77" };
    const cases: Array<[string, Partial<AccessContext>, number]> = [
      ["signed out", { hrId: null, loginId: null, source: "guest" }, 401],
      ["a session with no login", { loginId: null }, 401],
      ["View as Seat", { seatView }, 403],
      ["a test account", { testPersona: persona }, 403],
      ["a developer's preview", { source: "dev-header" }, 403],
      ["a system session", { source: "system" }, 403],
      ["a login that is nobody's", { hrId: null }, 403],
    ];
    for (const [name, over, status] of cases) {
      const { body, history, response } = await enter({ access: async () => ({ ...REP, ...over }) });
      assert.deepEqual([response.status, body.url, history.length], [status, undefined, 0], `HEADLINE: ${name} never vouches for a person`);
    }
    assert.equal(whyNotThisSession(REP), null);
    // Where every request is guarded, a view and a test account are refused by throwing.
    const { body, response } = await enter({ access: async () => Promise.reject(forbiddenError("This view only looks.")) });
    assert.deepEqual([response.status, body.error], [403, "forbidden"]);
  });
  await check("way in: only for whom AEGIS said it is open", async () => {
    const asked = async (people: unknown[], over: Partial<StandIn> = {}) => {
      const { body, response, seen } = await enter({ people, world: over });
      assert.equal(seen.filter((call) => call.rpc === "api_rate_limit_consume").length, 0, "no password is asked about");
      return [response.status, body.error];
    };
    const NOT_OPEN = [403, "not_open"];
    assert.deepEqual(await asked([]), NOT_OPEN);
    assert.deepEqual(await asked([{ hrId: "MR-77", mayChoose: false, signsIn: true }]), NOT_OPEN, "HEADLINE: whoever controls documents, approves or administers AEGIS is not let in from here");
    assert.deepEqual(await asked([{ hrId: "MR-78", mayChoose: true, signsIn: false }]), NOT_OPEN);
    assert.deepEqual(await asked(OPEN, { failReads: { aegis_link: { body: { code: "PGRST205", message: "Could not find the table 'public.aegis_link' in the schema cache" }, status: 404 } } }), NOT_OPEN, "nothing known is nobody open");
  });
  await check("way in: nothing from another site, and nothing while it is not connected", async () => {
    const foreign = await enter({ request: post(undefined, { origin: "https://evil.invalid" }) });
    assert.deepEqual([foreign.response.status, foreign.body.error, foreign.seen.length], [400, "invalid_origin", 0]);
    for (const missing of ["AEGIS_URL", "AEGIS_ENTRY_PRIVATE_KEY"]) {
      const { body, response, seen } = await enter({ env: { ...LINKED, [missing]: "" } });
      assert.deepEqual([response.status, body.error, seen.length], [503, "not_connected", 0], `without ${missing} there is no way in`);
      const stranger = await enter({ access: async () => ({ ...REP, hrId: null, loginId: null, source: "guest" }), env: { ...LINKED, [missing]: "" } });
      assert.deepEqual([stranger.response.status, stranger.body.error], [401, "unauthenticated"], "HEADLINE: somebody signed out is refused first, and told nothing about what is connected");
    }
  });
  await check("way in: one that cannot be written down is not given", async () => {
    const { body, response } = await enter({ world: { failWrites: { audit_logs: { body: { code: "42501", message: "permission denied" }, status: 403 } } } });
    assert.deepEqual([response.status, body.error, body.url], [500, "failed", undefined], "HEADLINE: no trace, no ticket");
  });

  // ── The page ──────────────────────────────────────────────────────────────────────────────────────
  await check("page: what each person sees at /aegis", () => {
    const door = (over: Partial<Parameters<typeof aegisDoorOf>[0]> = {}) => aegisDoorOf({ access: REP, env: LINKED, link: link(), message: null, ...over });
    const has = link({ people: [{ hrId: "MR-77", mayChoose: true, signsIn: true }] });
    assert.deepEqual(door(), { kind: "door", mayChoose: true, open: AEGIS, signsIn: false });
    assert.deepEqual(door({ message: 41 }), { kind: "door", mayChoose: true, open: `${AEGIS}/m/41`, signsIn: false }, "somebody with no password first chooses one");
    assert.deepEqual(door({ link: has, message: 41 }), { kind: "go", open: `${AEGIS}/m/41` }, "somebody who signs in there goes straight to the message");
    assert.deepEqual(door({ link: has }), { kind: "door", mayChoose: true, open: AEGIS, signsIn: true }, "without a message the page stays, so a password can be chosen again");
    assert.deepEqual(door({ link: null }), { kind: "door", mayChoose: false, open: AEGIS, signsIn: null });
    assert.deepEqual(door({ env: { ...LINKED, AEGIS_ENTRY_PRIVATE_KEY: "" } }), { kind: "door", mayChoose: false, open: AEGIS, signsIn: false }, "a form that could only fail is not shown");
    assert.deepEqual(door({ env: {} }), { kind: "not_connected" });
    assert.deepEqual(door({ access: { ...REP, loginId: null, source: "guest" } }), { kind: "signed_out" });
    assert.deepEqual(door({ access: { ...REP, seatView: { expiresAt: 0, ownerLoginId: "owner", personName: null } }, link: has, message: 41 }), { kind: "not_the_person" }, "a view never goes on to AEGIS");
  });
  await check("page: the number in the address is a number", () => {
    assert.equal(aegisMessageNumber("41"), 41);
    for (const bad of [undefined, "", "0", "-1", "041", "4.1", "41/../admin", "//evil.invalid", "1234567890", ["41", "42"]]) assert.equal(aegisMessageNumber(bad), null, `${String(bad)} is no message`);
  });
  await check("row: what is not in the agreed shape is not read back from it", () => {
    assert.deepEqual(aegisLinkOf(null), EMPTY_AEGIS_LINK);
    const read = aegisLinkOf({ admins: ["Q-1", 7], down_since: 5, people: [{ hrId: "AA", mayChoose: true, signsIn: true }, { hrId: "MR-1", mayChoose: "yes", signsIn: true }, null], told: null });
    assert.deepEqual([read.admins, read.downSince, read.people.length, read.told], [["Q-1"], null, 1, []]);
    assert.equal(aegisPersonOf(read, "aaa")?.hrId, "AA", "the old spelling of an HR id finds the same person");
    assert.equal(aegisPersonOf(read, null), null);
  });

  // ── 5. The step, on a clock of its own ────────────────────────────────────────────────────────────
  const message = (id: number, over: Partial<AegisMessage> = {}): AegisMessage => ({ at: "2026-12-22T07:00:00.000Z", hrId: `MR-${id}`, id, text: "One thing waits.", title: "AEGIS", urgent: false, ...over });
  const feedOf = (messages: AegisMessage[]): AegisFeed => ({ admins: ["Q-1", "Q-2", "Q-3"], at: new Date(NOW).toISOString(), lookedAt: new Date(NOW - MINUTE).toISOString(), messages, people: [], refused: 0 });

  await check("step: what cannot wait goes first, then the oldest", async () => {
    const { deps, notices } = step({ feed: feedOf([message(9), message(3), message(12, { urgent: true }), message(11, { urgent: true })]) });
    assert.deepEqual(await runAegisMessages(deps), { failed: 0, noLogin: 0, sent: 4, status: "ok", waiting: 0 });
    assert.deepEqual(notices.map((n) => n.metadata?.aegisMessage), [11, 12, 3, 9]);
    assert.deepEqual([notices[0].eventType, notices[0].priority, notices[2].eventType, notices[2].priority], ["message_urgent", "high", "message", "normal"]);
    for (const notice of notices) {
      assert.deepEqual(notice.channels, ["in_app", "push"], "HEADLINE: the bell and the phone, never e-mail and never Telegram");
      assert.equal(notice.actionUrl, `/aegis?m=${String(notice.metadata?.aegisMessage)}`, "it opens its own number, through Phoenix's own page");
    }
  });
  await check("step: no send starts after 20 seconds, and the rest wait for the next run", async () => {
    const many = Array.from({ length: 30 }, (_, i) => message(i + 1));
    const seat = step({ feed: feedOf(many) });
    seat.deps.send = async (notice) => {
      seat.notices.push(notice);
      seat.state.now += 5_000;
      return sent();
    };
    const result = await runAegisMessages(seat.deps);
    assert.equal(result.sent + result.waiting, 30);
    assert.ok(seat.notices.length <= 8, `HEADLINE: ${seat.notices.length} were started: the drain stops waiting for a step at 30 seconds`);
  });
  await check("step: one that fails stops nobody else's", async () => {
    const seat = step({ feed: feedOf([message(1), message(2), message(3)]) });
    seat.deps.send = async (notice) => {
      if (notice.metadata?.aegisMessage === 2) throw new Error("the database is away");
      seat.notices.push(notice);
      return sent();
    };
    assert.deepEqual(await quietly(() => runAegisMessages(seat.deps)), { failed: 1, noLogin: 0, sent: 2, status: "ok", waiting: 0 });
  });

  await check("step: one person is shown twenty at most, what cannot wait among them", async () => {
    const many = Array.from({ length: 30 }, (_, i) => message(i + 1, { hrId: "MR-77" }));
    const { deps, notices } = step({ feed: feedOf([...many, message(31, { hrId: "mr-77", urgent: true }), message(32, { hrId: "MR-78" })]) });
    assert.equal((await quietly(() => runAegisMessages(deps))).sent, AEGIS_MOST_A_PERSON + 1);
    const ids = notices.map((n) => Number(n.metadata?.aegisMessage)).sort((a, b) => a - b);
    assert.deepEqual(ids, [...Array.from({ length: 19 }, (_, i) => i + 1), 31, 32], "HEADLINE: a flood for one person stops at twenty, and costs nobody else theirs");
    // The twenty are the same twenty next time: the ones already told are counted in them.
    const again = step({ alreadyTold: async (keys) => new Set(keys), feed: feedOf([...many, message(31, { hrId: "MR-77", urgent: true })]) });
    assert.equal((await quietly(() => runAegisMessages(again.deps))).sent, 0);
  });
  await check("step: what cannot wait, for somebody with no login, is told to the administrators, each once, by name", async () => {
    const told = new Set<string>();
    const seat = step({
      activeLogins: async (hrIds) => new Map(hrIds.filter((hrId) => ["MR-1", "Q-1", "Q-3"].includes(hrId)).map((hrId) => [hrId.toLowerCase(), hrId])),
      alreadyTold: async (keys) => new Set(keys.filter((key) => told.has(key))),
      feed: feedOf([message(1), message(2), message(3, { urgent: true })]),
    });
    const { send } = seat.deps;
    seat.deps.send = async (notice) => (told.add(keyOf(notice)), send(notice));
    assert.deepEqual(await quietly(() => runAegisMessages(seat.deps)), { failed: 0, noLogin: 2, sent: 1, status: "ok", waiting: 0 });
    assert.deepEqual(seat.notices.map((n) => [n.eventType, n.recipientHrId]), [["message", "MR-1"], ["message_unreached", "Q-1"], ["message_unreached", "Q-3"]], "HEADLINE: harm to a patient that rang nobody's phone is not left in silence; what waits for the morning is");
    assert.match(seat.notices[1].message, /^Stand-in MR-3 has something in AEGIS that cannot wait/);
    assert.equal(seat.notices[1].actionUrl, "/aegis");
    await quietly(() => runAegisMessages(seat.deps));
    assert.equal(seat.notices.length, 3, "five minutes later nobody is told again");
    const nameless = step({ activeLogins: async () => new Map([["q-1", "Q-1"]]), feed: feedOf([message(3, { urgent: true })]), names: async () => Promise.reject(new Error("away")) });
    await quietly(() => runAegisMessages(nameless.deps));
    assert.match(nameless.notices[0].message, /^Somebody Phoenix does not know has something/, "a name that cannot be read holds nothing back");
  });
  await check("step: lines that were left out are told to the administrators once a day", async () => {
    const seat = step({ feed: { ...feedOf([message(1)]), refused: 2 } });
    await quietly(() => runAegisMessages(seat.deps));
    assert.deepEqual(seat.notices.map((n) => [n.eventType, n.recipientHrId]), [["message_unreached", "Q-1"], ["message_unreached", "Q-2"], ["message_unreached", "Q-3"], ["message", "MR-1"]]);
    assert.equal(keyOf(seat.notices[0]), "aegis:unreached:refused:2026-12-22:Q-1", "HEADLINE: one a day, not one every five minutes");
  });

  // ── 6. The real engine ────────────────────────────────────────────────────────────────────────────
  const morning = frame({
    messages: [line(), line({ hrId: "MR-78", id: 42, path: "/m/42" }), line({ hrId: "MR-79", id: 43, path: "/m/43" }), line({ hrId: "MR-80", id: 44, path: "/m/44" }), line({ hrId: "MR-99", id: 45, path: "/m/45" })],
    people: [{ hrId: "MR-77", mayChoose: true, signsIn: false }, { hrId: "MR-78", mayChoose: true, signsIn: true }],
  });
  await check("engine: each person is told once, in the bell and on the phone, and nobody without an open login", async () => {
    const standIn = world(morning);
    await inTheEngine(standIn, async (seen) => {
      assert.deepEqual(await runAegisMessages(), { failed: 0, noLogin: 3, sent: 2, status: "ok", waiting: 0 }, "MR-79 has left, MR-80 is a test account, MR-99 has no login");
      assert.deepEqual(events(standIn).map((row) => row.employee_hr_id).sort(), ["MR-77", "MR-78"]);
      assert.deepEqual(events(standIn).map((row) => row.event_key).sort(), ["aegis:message:41:2026-12-22T07:00:00.000Z", "aegis:message:42:2026-12-22T07:00:00.000Z"]);
      assert.deepEqual(deliveries(standIn).map((row) => `${String(row.recipient_hr_id)} ${String(row.channel)} ${String(row.status)}`).sort(), ["MR-77 in_app sent", "MR-77 push sent", "MR-78 in_app sent", "MR-78 push sent"], "HEADLINE: two channels and no third, though MR-77 has Telegram connected and an e-mail address");
      assert.deepEqual(pushes(seen).map((push) => push.include_external_user_ids), [["MR-77"], ["MR-78"]]);
      assert.match(JSON.stringify(pushes(seen)[0]), /عندك حاجتين/, "in the words AEGIS wrote");
      assert.ok(String(pushes(seen)[0].url).endsWith("/aegis?m=41"));
      assert.deepEqual(linkRow(standIn).people, morning.people, "whom AEGIS is open to is kept for the page");

      const before = { events: structuredClone(events(standIn)), pushes: pushes(seen).length };
      assert.deepEqual(await runAegisMessages(), { failed: 0, noLogin: 3, sent: 0, status: "ok", waiting: 0 });
      assert.equal(pushes(seen).length, before.pushes, "HEADLINE: five minutes later AEGIS still lists them and nobody's phone rings again");
      assert.deepEqual(events(standIn), before.events);
    });
  });
  await check("engine: a run that stopped between the bell and the phone is finished by the next", async () => {
    const standIn = world(frame());
    await inTheEngine(standIn, async (seen) => {
      await runAegisMessages();
      standIn.tables.notification_deliveries = deliveries(standIn).filter((row) => row.channel === "in_app");
      assert.equal((await runAegisMessages()).sent, 1);
      assert.deepEqual(deliveries(standIn).map((row) => row.channel).sort(), ["in_app", "push"], "the phone's half is there, and the bell's was not written twice");
      assert.equal(events(standIn).length, 1);
      assert.equal(pushes(seen).length, 2);
      assert.equal((await runAegisMessages()).sent, 0);
    });
  });
  await check("engine: a channel that was claimed and never filled in is not told, once nobody can still be sending it", async () => {
    const urgent = world(frame({ messages: [line({ urgent: true })] }));
    await inTheEngine(urgent, async (seen) => {
      await runAegisMessages();
      const push = () => deliveries(urgent).find((row) => row.channel === "push")!;
      const cut = (minutesAgo: number, over: Row = {}) => Object.assign(push(), { last_error: null, metadata: {}, provider_message_id: null, status: "pending", updated_at: new Date(Date.now() - minutesAgo * MINUTE).toISOString(), ...over });
      cut(1);
      assert.equal((await runAegisMessages()).sent, 0, "a minute ago: it may still be on its way");
      assert.equal(pushes(seen).length, 1);
      cut(6);
      assert.equal((await runAegisMessages()).sent, 1);
      assert.deepEqual([pushes(seen).length, push().status], [2, "sent"], "HEADLINE: a restart between the claim and the phone does not lose harm to a patient");
      // The drain of the phone closes such a claim first, and says so.
      cut(6, { last_error: ORPHANED_DELIVERY_CLAIM_REASON, status: "skipped" });
      assert.equal((await runAegisMessages()).sent, 1);
      assert.deepEqual([pushes(seen).length, push().status, deliveries(urgent).length, events(urgent).length], [3, "sent", 2, 1], "the bell's half and the event are the same ones");
      cut(600, { last_error: "Push disabled by preference.", status: "skipped" });
      assert.equal((await runAegisMessages()).sent, 0, "somebody who turned the phone off was told in the bell");
    });
  });
  await check("engine: somebody whose login has an older spelling of the HR id is told", async () => {
    const standIn = world(frame({ messages: [line({ hrId: "AA" })] }));
    standIn.tables.app_auth_users.push({ ...standIn.tables.app_auth_users[0], hr_id: "AAA", login_id: "old.spelling" });
    standIn.tables.employees.push({ ...standIn.tables.employees[0], hr_id: "AAA" });
    await inTheEngine(standIn, async () => {
      assert.deepEqual(await runAegisMessages(), { failed: 0, noLogin: 0, sent: 1, status: "ok", waiting: 0 });
      assert.deepEqual(deliveries(standIn).map((row) => row.recipient_hr_id), ["AAA", "AAA"]);
    });
  });
  await check("engine: an urgent message for whoever has left rings an administrator of AEGIS, by the person's name", async () => {
    const standIn = world(frame({ messages: [line({ hrId: "MR-79", urgent: true })] }));
    await inTheEngine(standIn, async (seen) => {
      await runAegisMessages();
      await runAegisMessages();
      assert.deepEqual(events(standIn).map((row) => [row.event_type, row.employee_hr_id]), [["message_unreached", "Q-1"], ["message_unreached", "Q-2"]]);
      assert.match(JSON.stringify(events(standIn)[0]), /"Stand-in MR-79 has something in AEGIS that cannot wait/);
      assert.equal(pushes(seen).length, 2, "each phone once");
    });
  });
  await check("engine: quiet hours hold an ordinary message on the phone, and never one that cannot wait", async () => {
    const quiet = quietHoursAroundNow();
    const standIn = world(frame({ messages: [line(), line({ id: 42, path: "/m/42", urgent: true })] }));
    standIn.tables.notification_preferences = [{ email_enabled: true, hr_id: "MR-77", in_app_enabled: true, module_preferences: {}, preferred_channel: "email", push_enabled: true, quiet_hours_end: quiet.end, quiet_hours_start: quiet.start, telegram_enabled: true, user_id: "mr.seventy.seven" }];
    await inTheEngine(standIn, async (seen) => {
      await runAegisMessages();
      const eventOf = new Map(events(standIn).map((row) => [String(row.id), String(row.event_type)]));
      assert.deepEqual(
        deliveries(standIn).map((row) => `${eventOf.get(String(row.notification_event_id))} ${String(row.channel)} ${String(row.status)}`).sort(),
        ["message in_app sent", "message push pending", "message_urgent in_app sent", "message_urgent push sent"],
        "HEADLINE: harm to a patient rings now; the morning's waits for the end of the quiet hours",
      );
      assert.equal(pushes(seen).length, 1);
      assert.equal((await runAegisMessages()).sent, 0, "one that waits for the morning is told already: the push drain sends it");
      const held = deliveries(standIn).find((row) => row.status === "pending")!;
      held.updated_at = new Date(Date.now() - 300 * MINUTE).toISOString();
      assert.equal((await runAegisMessages()).sent, 0, "HEADLINE: a whole night held is not a send that was cut");
      assert.equal(deliveries(standIn).filter((row) => row.status === "pending").length, 1);
    });
  });
  await check("engine: a row that is missing or cannot be written costs nobody a message", async () => {
    const missing = { body: { code: "PGRST205", message: "Could not find the table 'public.aegis_link' in the schema cache" }, status: 404 };
    const noTable = world(frame(), { failReads: { aegis_link: missing }, failWrites: { aegis_link: missing } });
    await inTheEngine(noTable, async (seen) => {
      assert.equal((await runAegisMessages()).sent, 1, "HEADLINE: before the migration the messages go all the same");
      assert.equal(writesTo(seen, "aegis_link").length, 0, "what could not be read is not written over");
    });
    const unwritable = world(frame(), { failWrites: { aegis_link: { body: { code: "42501", message: "permission denied" }, status: 403 } } });
    await inTheEngine(unwritable, async () => assert.equal((await runAegisMessages()).sent, 1));
  });
  await check("engine: an AEGIS that does not answer is written down, and nothing else happens", async () => {
    const standIn = world(null);
    await inTheEngine(standIn, async (seen) => {
      assert.deepEqual(await runAegisMessages(), { failed: 0, noLogin: 0, sent: 0, status: "down", waiting: 0 });
      assert.ok(typeof linkRow(standIn).down_since === "string");
      assert.equal(linkRow(standIn).down_why, "has not answered");
      assert.deepEqual([events(standIn).length, pushes(seen).length], [0, 0], "a restart is not news");
    });
  });
  await check("engine: the administrators are told that it is down, and that it is back", async () => {
    const standIn = world(null);
    Object.assign(linkRow(standIn), { admins: ["Q-1", "Q-2"], down_since: new Date(Date.now() - 20 * MINUTE).toISOString() });
    await inTheEngine(standIn, async (seen) => {
      await runAegisMessages();
      await runAegisMessages();
      assert.deepEqual(events(standIn).map((row) => [row.event_type, row.employee_hr_id]), [["link_down", "Q-1"]], "the first one, once");
      standIn.outbound = world(frame({ messages: [] })).outbound;
      await runAegisMessages();
      assert.deepEqual(events(standIn).map((row) => [row.event_type, row.employee_hr_id]), [["link_down", "Q-1"], ["link_back", "Q-1"]], "only whoever was told that it was down");
      assert.deepEqual([linkRow(standIn).down_since, linkRow(standIn).down_why, linkRow(standIn).told], [null, null, []]);
      assert.equal(pushes(seen).length, 2);
      const told = JSON.stringify(events(standIn));
      assert.ok(!told.includes(AEGIS) && !told.includes(TOKEN));
    });
  });

  // ── 7. Down, and back, on a clock of its own ──────────────────────────────────────────────────────
  await check("down: nobody for 15 minutes, then the first, an hour later the others, each once", async () => {
    const seat = step({ read: silent });
    const told: string[][] = [];
    await quietly(async () => {
      for (const minutes of [0, 5, 14, 15, 20, 74, 75, 80, 600]) {
        seat.state.now = NOW + minutes * MINUTE;
        const before = seat.notices.length;
        assert.equal((await runAegisMessages(seat.deps)).status, "down");
        told.push(seat.notices.slice(before).map((n) => String(n.recipientHrId)));
      }
    });
    assert.deepEqual(told, [[], [], [], ["Q-1"], [], [], ["Q-2", "Q-3"], [], []]);
    assert.equal(new Set(seat.notices.map(keyOf)).size, 3);
    assert.equal(seat.state.link?.downSince, new Date(NOW).toISOString(), "since the first silence, never since the last");
    assert.match(seat.notices[0].message, /has not answered/);
    assert.deepEqual([AEGIS_TELL_FIRST_MS, AEGIS_TELL_OTHERS_MS], [15 * MINUTE, 75 * MINUTE]);
  });
  await check("down: when the first cannot be reached, the next is told now", async () => {
    const asleep = step({ activeLogins: async () => new Map([["q-2", "Q-2"], ["q-3", "Q-3"]]), read: silent, startLink: link({ downSince: new Date(NOW - 16 * MINUTE).toISOString() }) });
    await quietly(() => runAegisMessages(asleep.deps));
    assert.deepEqual(asleep.notices.map((n) => n.recipientHrId), ["Q-2"], "the first has no open login");
    const off = step({ read: silent, startLink: link({ downSince: new Date(NOW - 16 * MINUTE).toISOString() }) });
    off.deps.send = async (notice) => {
      off.notices.push(notice);
      return notice.recipientHrId === "Q-1" ? { ...sent(), deliveries: [{ channel: "in_app", idempotencyKey: "k", status: "skipped" }] } : sent();
    };
    await quietly(() => runAegisMessages(off.deps));
    assert.deepEqual([off.notices.map((n) => n.recipientHrId), off.state.link?.told], [["Q-1", "Q-2"], ["Q-2"]], "a notice that reached nobody is not a notice");
  });
  await check("down: since when is kept before anybody is told", async () => {
    const order: string[] = [];
    const seat = step({ read: silent, startLink: link({ downSince: new Date(NOW - 16 * MINUTE).toISOString() }) });
    const { save, send } = seat.deps;
    seat.deps.save = async (next) => (order.push("save"), save(next));
    seat.deps.send = async (notice) => (order.push("send"), send(notice));
    await quietly(() => runAegisMessages(seat.deps));
    assert.deepEqual(order, ["save", "send", "save"], "the notice's key carries that moment, so a run that dies here tells nobody twice");
  });
  await check("down: an AEGIS that answers and looks at nothing is told the same way, in its own words", async () => {
    const seat = step();
    const answering = (lookedAt: string | null) => async () => ({ ...feedOf([message(1)]), at: new Date(seat.state.now).toISOString(), lookedAt });
    seat.deps.read = answering(new Date(NOW - AEGIS_LOOKS_WITHIN_MS).toISOString());
    assert.equal((await runAegisMessages(seat.deps)).status, "ok");
    assert.equal(seat.state.link?.downSince, null, "fifteen minutes is not yet too long");
    seat.state.now = NOW + MINUTE;
    const since = new Date(NOW - AEGIS_LOOKS_WITHIN_MS).toISOString();
    seat.deps.read = answering(since);
    await quietly(() => runAegisMessages(seat.deps));
    assert.equal(seat.state.link?.downSince, since, "HEADLINE: since it last looked, not since Phoenix noticed");
    const notice = seat.notices.find((n) => n.eventType === "link_down")!;
    assert.deepEqual([notice.recipientHrId, notice.title], ["Q-1", "AEGIS tells nobody what waits"]);
    assert.match(notice.message, /answers, but does not look at what waits for people\. Nobody is told anything, harm to a patient included/);
    assert.equal(seat.notices.filter((n) => n.eventType === "message").length, 2, "what it did prepare still goes");
    assert.deepEqual(seat.state.link?.people, [], "whom it is open to is still kept");
    seat.deps.read = answering(new Date(seat.state.now).toISOString());
    await runAegisMessages(seat.deps);
    assert.deepEqual([seat.notices.filter((n) => n.eventType === "link_back").map((n) => n.recipientHrId), seat.state.link?.downSince], [["Q-1"], null]);
    // One that has never looked: a minute after a new version that is ordinary, and fifteen are not.
    const never = step();
    never.deps.read = async () => ({ ...feedOf([]), at: new Date(never.state.now).toISOString(), lookedAt: null });
    await quietly(() => runAegisMessages(never.deps));
    assert.equal(never.notices.length, 0);
    never.state.now = NOW + 15 * MINUTE;
    await quietly(() => runAegisMessages(never.deps));
    assert.deepEqual(never.notices.map((n) => n.recipientHrId), ["Q-1"]);
  });
  await check("down: with nothing known, nothing is said and nothing is written", async () => {
    const seat = step({ read: silent, startLink: null });
    await quietly(() => runAegisMessages(seat.deps));
    assert.deepEqual([seat.notices.length, seat.state.saved], [0, 0]);
    const unanswered = step({ read: silent, startLink: { ...EMPTY_AEGIS_LINK, downSince: new Date(NOW - 90 * MINUTE).toISOString() } });
    await quietly(() => runAegisMessages(unanswered.deps));
    assert.equal(unanswered.notices.length, 0, "an AEGIS that never answered has no administrator Phoenix knows of");
  });
  await check("back: whoever was told is told, and one that fails is told by the next run", async () => {
    const down = link({ downSince: new Date(NOW - 30 * MINUTE).toISOString(), downWhy: "has not answered", told: ["Q-1", "Q-2"] });
    const seat = step({ feed: feedOf([]), startLink: down });
    let broken = true;
    const { send } = seat.deps;
    seat.deps.send = async (notice) => {
      if (broken && notice.recipientHrId === "Q-2") throw new Error("the database is away");
      return send(notice);
    };
    assert.equal((await quietly(() => runAegisMessages(seat.deps))).status, "ok");
    assert.deepEqual([seat.state.link?.downSince, seat.state.link?.told], [down.downSince, ["Q-1", "Q-2"]], "it is not over until everybody knows");
    broken = false;
    await runAegisMessages(seat.deps);
    assert.deepEqual(seat.notices.map((n) => [n.eventType, n.recipientHrId]), [["link_back", "Q-1"], ["link_back", "Q-1"], ["link_back", "Q-2"]]);
    assert.equal(new Set(seat.notices.map(keyOf)).size, 2, "the first one's second notice has the first's key, and the engine never delivers a key twice");
    assert.deepEqual([seat.state.link?.downSince, seat.state.link?.told], [null, []]);
  });

  // ── 8. Where it is plugged in ─────────────────────────────────────────────────────────────────────
  await check("policy: two channels, named to one person, and only the urgent one, or the news that it reached nobody, rings in quiet hours", () => {
    const types = NOTIFICATION_TYPES.filter((entry) => entry.module === "aegis").map((entry) => entry.eventType);
    assert.deepEqual([...types].sort(), ["link_back", "link_down", "message", "message_unreached", "message_urgent"]);
    for (const eventType of types) {
      const policy = resolveNotificationPolicy({ eventType, module: "aegis" });
      assert.deepEqual(policy.channels, ["in_app", "push"], `${eventType} goes by the bell and the phone`);
      assert.equal(Boolean(policy.bypassQuietHours), ["message_unreached", "message_urgent"].includes(eventType), `${eventType} in quiet hours`);
    }
  });
  await check("drain: the last of its sends, and a fault of its own stays its own", () => {
    const drain = stripComments(readFileSync(new URL("../src/lib/notifications/scheduled-processing.ts", import.meta.url), "utf8"));
    const at = (name: string) => drain.search(new RegExp(`runStep(?:<[^>]+>)?\\(\\s*"${name}"`));
    for (const before of ["outbox", "deferred", "telegram", "push"]) assert.ok(at(before) > 0 && at(before) < at("aegis-messages"), `HEADLINE: ${before} runs before AEGIS is asked, so an AEGIS that is down holds nobody else's notice`);
    assert.ok(at("aegis-messages") < at("drain-health"));
    assert.match(drain, /runAegisMessages\(\)\.catch\(/);
  });
  await check("bell: a notice in Arabic reads from the right", () => {
    const panel = stripComments(readFileSync(new URL("../src/components/layout/in-app-notifications-panel.tsx", import.meta.url), "utf8"));
    assert.match(panel, /dir="auto">\{notification\.message\}/);
    assert.match(panel, /dir="auto">\{notification\.title\}/);
  });

  assert.deepEqual(failures, [], `${failures.length} of the checks broke:\n${failures.join("\n")}`);
}
