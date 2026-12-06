import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

import {
  SUPPORT_IDENTITY_TRIES_PER_CHAT_HOUR,
  evaluateSupportIdentityCode,
  generateSupportIdentityCode,
  hashSupportIdentityCode,
  liveSupportIdentityCodes,
  type SupportIdentityCodeRow,
  type SupportIdentityCodes,
} from "../src/lib/support-bot/identity-code.ts";
import {
  SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY,
  SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR,
  SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS,
  SUPPORT_IDENTITY_CODE_MINUTES,
  parseSupportIdentityClaim,
} from "../src/lib/support-bot/rules.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { outboundCalls, rpcCalls, withPostgrestStandIn, writesTo, writtenRow, type Failure, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// PHOENIX SUPPORT — THE EMAILED SIX-DIGIT CODE (src/lib/support-bot/identity-code.ts).
//
// Somebody who cannot open Phoenix at all types an HR ID or a work address in the chat, the bot emails
// six digits to the WORK ADDRESS ON THAT PERSON'S RECORD, and the right digits typed back tie that
// Telegram to that person. It is a door into somebody's identity, so every promise it makes is pinned:
//
//   1. The code: six digits, always, drawn by node:crypto, a leading zero kept.
//   2. The hash: only a keyed hash is ever kept, and it changes with the chat, the person, the code
//      and the secret, so a code sent for one chat or one person opens nothing from another.
//   3. The verdict, with no database: no code waiting, right, wrong, too late (the instant it expires
//      is already too late), used, out of tries. After the last try even the RIGHT code is refused.
//   4. The live door on the in-memory PostgREST (tests/support/postgrest-stand-in.ts: the real admin
//      client, every request recorded, no network), with an email door that only records:
//        a. nobody, a login switched off, a test account, somebody who left, no work address:
//           no email, nothing written, and the caller is told exactly what it is told for a real person;
//        b. a person who is served: one email, to the address ON RECORD and never the one typed;
//           the saved row holds the keyed hash and the expiry, and the six digits are in nothing
//           the door wrote or asked;
//        c. asking again retires the code before, WHOEVER is named the second time: a chat's own
//           earlier code never says whether a second name is somebody the bot serves;
//        d. the right code lets the person in ONCE; a wrong one counts a try; another chat's code,
//           a code past its tries and a code past its time open nothing;
//        e. the limits, and that a limit which cannot be read counts as reached;
//        f. a database that fails never throws into the chat and never lets anybody in;
//        g. no log line carries the code, the HR ID, the address or the chat — not even when the
//           database's own answer quotes the row.
//   5. The table, read from its migration: row level security on, the service role alone, a hash
//      column and no column for the code.
//
// The email itself (template, recipient, sealing) is tests/support-bot-identity-email.test.ts.
// ─────────────────────────────────────────────────────────────────────────────

const SOURCE_FILE = "src/lib/support-bot/identity-code.ts";
const MIGRATIONS = "supabase/migrations";
const MIGRATION_FILE = "20261206085605_phoenix_support_bot_phase_2.sql";
const CODES = "support_bot_identity_codes";
const LIMITER = "api_rate_limit_consume";
const SECRET = "test-only-phoenix-support-identity-secret";
const OTHER_SECRET = "test-only-a-second-secret-after-a-rotation";
const HOUR_MS = 60 * 60 * 1000;
const BROKEN: Failure = { body: { code: "57014", details: null, hint: null, message: "canceling statement due to statement timeout" }, status: 500 };

/** Served: an active login of their own, still employed, a work address on record (kept in mixed case on purpose). */
const ONE = { email: "Test.Person.One@Example.Test", hrId: "ZZ-9001", login: "test.person.one", name: "Test Person One" };
/** Served too. This record holds its HR ID in small letters, as some old rows do. */
const TWO = { email: "test.person.two@example.test", hrId: "zz-9002", login: "test.person.two", name: "Test Person Two" };

/** The login of a test account that sits on a served person's HR ID. It must never be the login a code binds. */
const TEST_ACCOUNT_LOGIN = "test.persona.twelve";

/** Everybody who must NOT be sent a code: what is typed, and who that is. */
const NOT_SERVED: ReadonlyArray<readonly [string, string]> = [
  ["ZZ-9099", "an HR ID nobody holds"],
  ["nobody@example.test", "an address nobody holds"],
  ["test.person.one@example.tes", "an address one letter short of a real one"],
  ["ZZ-9003", "a login that is switched off, by HR ID"],
  ["test.person.three@example.test", "a login that is switched off, by address"],
  ["ZZ-9004", "a test account, by HR ID"],
  ["test.person.four@example.test", "a test account, by address"],
  ["ZZ-9005", "somebody who has left, by HR ID"],
  ["test.person.five@example.test", "somebody who has left, by address"],
  ["ZZ-9006", "a person with no work address"],
  ["ZZ-9007", "a person whose work address on record is not an address"],
  ["ZZ-9008", "an employee with no login at all"],
  ["shared.desk@example.test", "an address two records share"],
  ["%@example.test", "a wildcard in place of a name"],
  ["test.person.%@example.test", "a wildcard inside a name"],
  ["*@example.test", "a star in place of a name"],
  ["test.person.on%@example.test", "a wildcard that fits exactly one real address"],
  ["test.person.on*@example.test", "a star that fits exactly one real address"],
  ["%.person.one@example.test", "a wildcard in front of one real address"],
  ["test.person.one@example.tes%", "a wildcard after one real address"],
  ["test_person.one@example.test", "an underscore where one real address has a dot"],
  ["test.person.on_@example.test", "an underscore in place of one real address's last letter"],
  ["", "nothing at all"],
];

function people(): Record<string, Row[]> {
  const login = (hrId: string, number: string, extra: Row = {}): Row => ({ hr_id: hrId, is_active: true, is_test_persona: false, login_id: `test.person.${number}`, name: `Test Person ${number}`, ...extra });
  const employee = (hrId: string, number: string, extra: Row = {}): Row => ({ employment_status: "active", full_name: `Test Person ${number}`, hr_id: hrId, work_email: `test.person.${number}@example.test`, ...extra });
  return {
    app_auth_users: [
      { hr_id: ONE.hrId, is_active: true, is_test_persona: false, login_id: ONE.login, name: ONE.name },
      { hr_id: TWO.hrId, is_active: true, is_test_persona: false, login_id: TWO.login, name: TWO.name },
      login("ZZ-9003", "three", { is_active: false }),
      login("ZZ-9004", "four", { is_test_persona: true }),
      login("ZZ-9005", "five"),
      login("ZZ-9006", "six"),
      login("ZZ-9007", "seven"),
      login("ZZ-9010", "ten"),
      login("ZZ-9011", "eleven"),
      // One person, two logins: a test account listed FIRST, then their own.
      login("ZZ-9012", "twelve", { is_test_persona: true, login_id: TEST_ACCOUNT_LOGIN }),
      login("ZZ-9012", "twelve"),
    ],
    employees: [
      { employment_status: "active", full_name: ONE.name, hr_id: ONE.hrId, work_email: ONE.email },
      { employment_status: "active", full_name: TWO.name, hr_id: TWO.hrId, work_email: TWO.email },
      employee("ZZ-9003", "three"),
      employee("ZZ-9004", "four"),
      employee("ZZ-9005", "five", { employment_status: "resigned" }),
      employee("ZZ-9006", "six", { work_email: null }),
      employee("ZZ-9007", "seven", { work_email: "not an address" }),
      employee("ZZ-9008", "eight"),
      employee("ZZ-9010", "ten", { work_email: "shared.desk@example.test" }),
      employee("ZZ-9011", "eleven", { work_email: "shared.desk@example.test" }),
      employee("ZZ-9012", "twelve"),
    ],
  };
}

type Check = (name: string, body: () => void | Promise<void>) => Promise<void>;
type Sent = { code: string; hrId: string; minutes: number; workEmail: string };
type Outcome = { returned: unknown; threw: string | null };

type World = {
  door: SupportIdentityCodes;
  /** Switches a test turns on to make one kind of request fail. */
  fail: { codesInsert: boolean; codesRead: boolean; codesUpdate: boolean; employeesRead: boolean; insertAnswer: Failure | null; limiter: boolean; limiterTable: boolean; loginRead: boolean };
  hooks: { beforeNextCodesUpdate: (() => void) | null };
  limiter: { counting: boolean; functionMissing: boolean; refuse: Set<string> };
  logged: string[];
  mail: { answer: "accepted" | "refused" | "throws" };
  sent: Sent[];
  standIn: StandIn;
  /** Every code somebody typed here, right or wrong: none of them may be logged or sent to the database. */
  typed: string[];
};

/**
 * One desk: the people above, an email door that only records, and the shared rate limiter modelled as
 * its database function is written (public.api_rate_limit_consume: count the call, allowed while the
 * count is within the limit). With `counting` off it always allows, for the tests that are not about limits.
 */
function newWorld(options: { counting?: boolean } = {}): World {
  const fail: World["fail"] = { codesInsert: false, codesRead: false, codesUpdate: false, employeesRead: false, insertAnswer: null, limiter: false, limiterTable: false, loginRead: false };
  const hooks: World["hooks"] = { beforeNextCodesUpdate: null };
  const limiter = { counting: options.counting ?? false, functionMissing: false, refuse: new Set<string>() };
  const mail: World["mail"] = { answer: "accepted" };
  const sent: Sent[] = [];
  const counts = new Map<string, number>();
  const standIn: StandIn = {
    failReads: {
      [CODES]: () => (fail.codesRead ? BROKEN : null),
      api_rate_limit_buckets: () => (fail.limiterTable ? BROKEN : null),
      // Only the door's own read of the login a code will bind: it asks for that one column.
      app_auth_users: (seen: Seen) => (fail.loginRead && seen.params.get("select") === "login_id" ? BROKEN : null),
      employees: () => (fail.employeesRead ? BROKEN : null),
    },
    failWrites: {
      [CODES]: (seen: Seen) => {
        if (seen.method === "POST") return fail.codesInsert ? (fail.insertAnswer ?? BROKEN) : null;
        if (fail.codesUpdate) return BROKEN;
        const first = hooks.beforeNextCodesUpdate;
        hooks.beforeNextCodesUpdate = null;
        first?.();
        return null;
      },
    },
    rpc: {
      [LIMITER]: (args) => {
        if (fail.limiter) return { body: BROKEN.body, status: BROKEN.status };
        if (limiter.functionMissing) {
          return { body: { code: "PGRST202", details: null, hint: null, message: `Could not find the function public.${LIMITER}(p_bucket_key, p_limit, p_window_ms) in the schema cache` }, status: 404 };
        }
        const key = String(args.p_bucket_key ?? "");
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        const allowed = !limiter.refuse.has(key.slice(0, key.indexOf(":"))) && (!limiter.counting || count <= Number(args.p_limit));
        return [{ allowed, retry_after_seconds: allowed ? 0 : 60 }];
      },
    },
    tables: people(),
  };
  const door = liveSupportIdentityCodes({
    async sendEmail(input) {
      sent.push({ ...input });
      if (mail.answer === "throws") throw new Error("the test email door is closed");
      return mail.answer === "accepted";
    },
  });
  return { door, fail, hooks, limiter, logged: [], mail, sent, standIn, typed: [] };
}

/** The draws node:crypto is made to give while a desk runs, so every code in a recorded request is known beforehand. */
const LIVE_DRAWS = [4_815, 162_342, 231_608, 73, 550_011, 707_172, 818_283, 929_394, 123_123, 456_456, 789_789, 246_802, 135_791, 112_358, 314_159, 271_828, 161_803, 577_215, 141_421, 173_205];

const cryptoModule = crypto as unknown as { randomInt: (...args: unknown[]) => unknown };

/** Makes node:crypto's randomInt answer `draws` in order while `body` runs, and records what it was asked for. */
async function withPinnedDraws<T>(draws: readonly number[], body: (asked: unknown[][]) => Promise<T>): Promise<T> {
  const real = cryptoModule.randomInt;
  const asked: unknown[][] = [];
  cryptoModule.randomInt = (...args: unknown[]) => {
    asked.push(args);
    return asked.length <= draws.length ? draws[asked.length - 1] : real(...args);
  };
  syncBuiltinESMExports();
  try {
    return await body(asked);
  } finally {
    cryptoModule.randomInt = real;
    syncBuiltinESMExports();
  }
}

/** Runs `body` on the desk's stand-in with the test secret, the draws pinned and the console kept (never printed). */
async function inWorld(world: World, body: (seen: Seen[]) => Promise<void>): Promise<void> {
  const saved = { error: console.error, log: console.log, warn: console.warn };
  const keep = (...parts: unknown[]) => {
    world.logged.push(parts.map((part) => (typeof part === "string" ? part : JSON.stringify(part))).join(" "));
  };
  console.error = keep;
  console.log = keep;
  console.warn = keep;
  try {
    await withPostgrestStandIn(world.standIn, (seen) => withPinnedDraws(LIVE_DRAWS, () => body(seen)), { env: { PHOENIX_AUTH_SECRET: SECRET } });
  } finally {
    console.error = saved.error;
    console.log = saved.log;
    console.warn = saved.warn;
  }
}

/** The app's secret as `value` (null: not set at all) while `body` runs. The stand-in puts the real one back after. */
async function withSecret(value: string | null, body: () => Promise<void>): Promise<void> {
  const env = process.env as Record<string, string | undefined>;
  const saved = env.PHOENIX_AUTH_SECRET;
  if (value === null) delete env.PHOENIX_AUTH_SECRET;
  else env.PHOENIX_AUTH_SECRET = value;
  try {
    await body();
  } finally {
    if (saved === undefined) delete env.PHOENIX_AUTH_SECRET;
    else env.PHOENIX_AUTH_SECRET = saved;
  }
}

const chat = (number: number) => String(900_000 + number);
const wrongOf = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
const lastSent = (world: World): Sent => world.sent[world.sent.length - 1] ?? { code: "", hrId: "", minutes: 0, workEmail: "" };

/** The rows of the code table. The stand-in fills only `id` and `created_at`; the other two are the table's own defaults. */
function codeRows(world: World): Row[] {
  const rows = world.standIn.tables[CODES] ?? [];
  for (const row of rows) {
    if (row.attempts === undefined) row.attempts = 0;
    if (row.used_at === undefined) row.used_at = null;
  }
  return rows;
}
const rowsOfChat = (world: World, chatId: string) => codeRows(world).filter((row) => row.chat_id === chatId);
const liveRowsOfChat = (world: World, chatId: string) => rowsOfChat(world, chatId).filter((row) => row.used_at == null);
const stateOf = (row: Row | undefined) => ({ attempts: row?.attempts, used: row ? row.used_at != null : undefined });

/** A row put in the table by hand: a copied or altered table, never something the door wrote. */
function plant(world: World, row: { chatId: string; codeHash: string; hrId: string; loginId?: string | null }): Row {
  const planted: Row = {
    attempts: 0,
    chat_id: row.chatId,
    code_hash: row.codeHash,
    created_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    hr_id: row.hrId,
    id: `planted-${row.chatId}`,
    login_id: row.loginId ?? null,
    max_attempts: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS,
    used_at: null,
  };
  (world.standIn.tables[CODES] ??= []).push(planted);
  return planted;
}

async function outcomeOf(call: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { returned: await call(), threw: null };
  } catch (error) {
    return { returned: undefined, threw: String(error) };
  }
}

/** Asks for a code as the desk does, and says what the caller got back. */
async function ask(world: World, chatId: string, identifier: string): Promise<Outcome> {
  const outcome = await outcomeOf(() => world.door.request(chatId, identifier));
  codeRows(world);
  return outcome;
}

/** Types a code as the desk does. */
async function tryCode(world: World, chatId: string, code: string): Promise<{ hrId: string; loginId: string | null } | null> {
  world.typed.push(code);
  return world.door.verify(chatId, code);
}

/** Everything one request carried, minus the row id the stand-in itself numbers (a counter of its own, not the door's doing). */
function carried(entry: Seen): string {
  const params = [...entry.params].filter(([key]) => key !== "id").map(([key, value]) => `${key}=${value}`).join("&");
  return `${entry.method} ${entry.target}?${params} ${JSON.stringify(entry.body)}`;
}
/** Every row the code table holds, as a reader of the table would see it (again without the stand-in's own ids). */
const storedText = (world: World) => JSON.stringify(codeRows(world).map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id"))));

type LimiterCall = { key: string; limit: number; windowMs: number };
/** The calls of the shared limiter for one scope: which bucket, what limit, what window. */
function limiterCalls(seen: Seen[], scope: string): LimiterCall[] {
  return rpcCalls(seen, LIMITER)
    .map((entry) => entry.body as { p_bucket_key?: unknown; p_limit?: unknown; p_window_ms?: unknown })
    .filter((body) => String(body.p_bucket_key).startsWith(`${scope}:`))
    .map((body) => ({ key: String(body.p_bucket_key), limit: Number(body.p_limit), windowMs: Number(body.p_window_ms) }));
}

/** The structured ERROR lines the door wrote, as their event names. */
function errorEvents(lines: string[]): string[] {
  const events: string[] = [];
  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as { event?: unknown; severity?: unknown };
      if (entry.severity === "ERROR") events.push(String(entry.event));
    } catch {
      // Not a structured line (the error monitor's plain copy of the same error).
    }
  }
  return events;
}

/** A logged line as words: the deploy revision and the stack's file frames are dropped, since neither is written by the door. */
function loggedWords(line: string): string {
  try {
    const entry = JSON.parse(line) as { error?: { stack?: unknown }; revision?: unknown };
    if (entry && typeof entry === "object") {
      delete entry.revision;
      if (entry.error && typeof entry.error.stack === "string") entry.error.stack = entry.error.stack.split("\n")[0];
      return JSON.stringify(entry);
    }
  } catch {
    // Not a structured line: fall through to the plain one.
  }
  return line
    .split("\n")
    .filter((part) => !/^\s+at /.test(part))
    .join("\n");
}

/** Every chat, HR ID, address and login this file makes up, in any letter case. */
const MADE_UP_IDENTITIES = [/9000\d\d/, /zz-?90\d\d/i, /@example\.test/i, /test\.person\./i, /shared\.desk/i];

/** The logged lines of one desk that carry a code, a chat, an HR ID, an address or a login. */
function linesThatNameSomebody(world: World): string[] {
  const codes = [...world.sent.map((mail) => mail.code), ...world.typed].filter(Boolean);
  return world.logged.map(loggedWords).filter((line) => MADE_UP_IDENTITIES.some((pattern) => pattern.test(line)) || codes.some((code) => line.includes(code)));
}

// ── 1. The code ─────────────────────────────────────────────────────────────────────────────────

function functionSource(source: string, name: string): string {
  const start = source.indexOf(`export function ${name}(`);
  assert.notEqual(start, -1, `${SOURCE_FILE} still exports ${name}`);
  const end = source.indexOf("\n}\n", start);
  assert.notEqual(end, -1, `${name} ends where a function ends`);
  return source.slice(start, end);
}

async function testTheCode(check: Check, source: string): Promise<void> {
  await check("code: drawn by node:crypto, written as six digits", async () => {
    await withPinnedDraws([7, 0, 999_999, 123_456, 4_815], async (asked) => {
      const drawn = [generateSupportIdentityCode(), generateSupportIdentityCode(), generateSupportIdentityCode(), generateSupportIdentityCode(), generateSupportIdentityCode()];
      assert.deepEqual(
        drawn,
        ["000007", "000000", "999999", "123456", "004815"],
        "the code is what node:crypto's randomInt drew, written as six digits: a draw of 7 is 000007, never 7",
      );
      assert.deepEqual(asked, [[0, 1_000_000], [0, 1_000_000], [0, 1_000_000], [0, 1_000_000], [0, 1_000_000]], "each code is one draw from 0 up to, and not including, a million: every six-digit code and nothing else");
    });
  });
  await check("code: five thousand real draws", () => {
    const draws = Array.from({ length: 5_000 }, () => generateSupportIdentityCode());
    assert.deepEqual(draws.filter((code) => !/^\d{6}$/.test(code)).slice(0, 5), [], "every one of 5,000 codes is exactly six digits");
    assert.ok(draws.some((code) => code.startsWith("0")), "a code that begins with a zero is drawn and kept whole (one code in ten begins with one)");
    const different = new Set(draws).size;
    assert.ok(different >= 4_900, `5,000 draws are spread over the whole range, never a handful of values (${different} different)`);
  });
  await check("code: the source names its generator", () => {
    assert.match(source, /import \{[^}]*\brandomInt\b[^}]*\} from "node:crypto";/, "the generator is randomInt, imported from node:crypto");
    assert.match(functionSource(source, "generateSupportIdentityCode"), /\brandomInt\(/, "the code is drawn by randomInt and nothing else");
    assert.doesNotMatch(source, /Math\.random/, "Math.random is never used in this file: it is not a cryptographic source, and its next value can be worked out from earlier ones");
  });
}

// ── 2. The hash ─────────────────────────────────────────────────────────────────────────────────

async function testTheHash(check: Check, source: string): Promise<void> {
  const base = { chatId: chat(1), code: "004815", hrId: ONE.hrId, secret: SECRET };
  const hash = hashSupportIdentityCode(base);

  await check("hash: its shape", () => {
    assert.match(hash, /^[0-9a-f]{64}$/, "the hash is 64 hexadecimal characters, the shape the table's own check accepts");
    assert.equal(hashSupportIdentityCode({ ...base }), hash, "the same chat, person, code and secret always give the same hash, or no typed code could ever be matched");
  });
  await check("hash: bound to the chat", () => {
    assert.notEqual(hashSupportIdentityCode({ ...base, chatId: chat(2) }), hash, "🔴 the same six digits for the same person hash differently for another chat: a code emailed for one Telegram proves nothing from another");
  });
  await check("hash: bound to the person", () => {
    assert.notEqual(hashSupportIdentityCode({ ...base, hrId: TWO.hrId }), hash, "🔴 the same six digits in the same chat hash differently for another person: a code emailed for one account opens no other");
  });
  await check("hash: bound to the code", () => {
    assert.notEqual(hashSupportIdentityCode({ ...base, code: "004816" }), hash, "🔴 another code gives another hash");
    assert.notEqual(hashSupportIdentityCode({ ...base, code: "4815" }), hash, "a code is hashed as its six characters, zeros included: 004815 is not 4815");
  });
  await check("hash: keyed with the secret", () => {
    assert.notEqual(hashSupportIdentityCode({ ...base, secret: OTHER_SECRET }), hash, "🔴 the hash is keyed: under another secret the same chat, person and code hash differently, so a copy of the table cannot be searched for codes");
    assert.match(functionSource(source, "hashSupportIdentityCode"), /createHmac\("sha256", input\.secret\)/, "the keyed hash is an HMAC-SHA256 under the secret handed in");
  });
  await check("hash: the same person in any letter case", () => {
    assert.equal(hashSupportIdentityCode({ ...base, hrId: ONE.hrId.toLowerCase() }), hash, "an HR ID is one person however its letters are written: the row keeps it in capitals, the record may not");
  });
}

// ── 3. The verdict, with no database ────────────────────────────────────────────────────────────

async function testTheVerdict(check: Check): Promise<void> {
  const now = new Date("2026-12-06T10:00:00.000Z");
  const right = hashSupportIdentityCode({ chatId: chat(1), code: "004815", hrId: ONE.hrId, secret: SECRET });
  const wrong = hashSupportIdentityCode({ chatId: chat(1), code: "004816", hrId: ONE.hrId, secret: SECRET });
  const max = SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS;
  const waiting = (over: Partial<SupportIdentityCodeRow> = {}): SupportIdentityCodeRow => ({
    attempts: 0,
    codeHash: right,
    expiresAt: new Date(now.getTime() + 60_000).toISOString(),
    hrId: ONE.hrId,
    id: "a-row",
    loginId: ONE.login,
    maxAttempts: max,
    usedAt: null,
    ...over,
  });
  const verdict = (candidateHash: string, row: SupportIdentityCodeRow | null) => evaluateSupportIdentityCode({ candidateHash, now, row });
  const dead = { status: "dead" };

  await check("verdict: no code is waiting", () => {
    assert.deepEqual(verdict(right, null), dead, "with no code waiting, every code is refused");
  });
  await check("verdict: the right code in time", () => {
    assert.deepEqual(verdict(right, waiting()), { status: "ok" }, "the right code, in time, unused and within its tries, is accepted");
  });
  await check("verdict: a wrong code", () => {
    assert.deepEqual(verdict(wrong, waiting()), { nextAttempts: 1, status: "wrong" }, "a wrong code against a live row is a counted try");
    assert.deepEqual(verdict(wrong, waiting({ attempts: 3 })), { nextAttempts: 4, status: "wrong" }, "and each wrong code counts one more");
    assert.doesNotThrow(() => verdict("", waiting()), "a candidate of another length is a wrong code, never an error thrown into the chat");
    assert.deepEqual(verdict("", waiting()), { nextAttempts: 1, status: "wrong" }, "an empty candidate is a wrong code like any other");
  });
  await check("verdict: the moment it expires", () => {
    assert.deepEqual(verdict(right, waiting({ expiresAt: now.toISOString() })), dead, "at the very instant it expires the code is already too late");
    assert.deepEqual(verdict(right, waiting({ expiresAt: new Date(now.getTime() + 1).toISOString() })), { status: "ok" }, "one millisecond before, it still works");
    assert.deepEqual(verdict(right, waiting({ expiresAt: new Date(now.getTime() - 1).toISOString() })), dead, "one millisecond after, it does not");
    for (const unreadable of ["", "not a time"]) {
      assert.deepEqual(verdict(right, waiting({ expiresAt: unreadable })), dead, `an expiry that cannot be read ("${unreadable}") is an expired code, never one that lasts for ever`);
    }
  });
  await check("verdict: already used", () => {
    assert.deepEqual(verdict(right, waiting({ usedAt: "2026-12-06T09:59:00.000Z" })), dead, "a code that was used is dead, even typed right and in time");
  });
  await check("verdict: out of tries", () => {
    assert.deepEqual(verdict(right, waiting({ attempts: max })), dead, `🔴 after ${max} wrong tries even the RIGHT code is refused`);
    assert.deepEqual(verdict(right, waiting({ attempts: max + 3 })), dead, "and it stays refused past the cap");
    assert.deepEqual(verdict(right, waiting({ attempts: max - 1 })), { status: "ok" }, `the last of the ${max} tries may still be the right one`);
    assert.deepEqual(verdict(wrong, waiting({ attempts: max - 1 })), { nextAttempts: max, status: "wrong" }, "and when it is wrong, it is the try that closes the code");
  });
  await check("verdict: a dead code counts nothing more", () => {
    for (const [why, row] of [
      ["used", waiting({ usedAt: "2026-12-06T09:59:00.000Z" })],
      ["out of tries", waiting({ attempts: max })],
      ["expired", waiting({ expiresAt: now.toISOString() })],
    ] as const) {
      assert.deepEqual(verdict(wrong, row), dead, `a wrong code against a code that is ${why} is the same plain refusal: nothing is counted, and nothing tells the three apart`);
    }
  });
}

// ── 4a. Nobody, a login switched off, a test account, somebody who left, no work address ────────

async function testNobodyIsSentACode(check: Check, outcomes: Array<Outcome & { who: string }>): Promise<void> {
  const world = newWorld({ counting: true });
  const emailed: string[] = [];
  const wrote: string[] = [];
  const retired: number[] = [];
  let reached = 0;
  await inWorld(world, async (seen) => {
    for (const [identifier, who] of NOT_SERVED) {
      const before = { requests: seen.length, sent: world.sent.length };
      outcomes.push({ ...(await ask(world, chat(1), identifier)), who });
      if (world.sent.length !== before.sent) emailed.push(who);
      const writes = seen.slice(before.requests).filter((entry) => entry.kind === "write");
      const retiring = writes.filter((entry) => entry.table === CODES && entry.method === "PATCH" && Object.keys((entry.body ?? {}) as Row).join() === "used_at");
      retired.push(retiring.length);
      if (writes.length !== retiring.length) wrote.push(who);
      reached += seen.length - before.requests;
    }
    await check("not served: nothing leaves the machine", () => {
      assert.equal(outboundCalls(seen).length, 0, "nothing tried to leave the machine");
    });
  });
  await check("not served: the people file was really asked", () => {
    assert.ok(reached >= NOT_SERVED.length - 3, `control: these identifiers reached the people file (${reached} reads), so "no email" below is a decision and not a door that never opened`);
  });
  await check("not served: no email", () => {
    assert.deepEqual(emailed, [], "🔴 nobody, a login that is switched off, a test account, somebody who left and a person with no work address are sent NO email");
  });
  await check("not served: nothing is saved", () => {
    assert.deepEqual(wrote, [], "🔴 nothing is saved for any of them: no row holds a code that could be used. The one thing each ask writes is the update that retires the chat's earlier code");
  });
  await check("not served: the chat's earlier code is retired all the same", () => {
    assert.deepEqual(
      [...new Set(retired)],
      [1],
      "🔴 every one of these asks retires the chat's earlier code, exactly as an ask for a served person does: one update of the code table that sets only the time it was used",
    );
  });
  await check("not served: the code table stays empty", () => {
    assert.deepEqual(codeRows(world), [], "🔴 after every one of these asks the code table holds no row at all");
  });
  await check("not served: no log line names who was typed", () => {
    assert.deepEqual(linesThatNameSomebody(world), [], "no log line carries what was typed");
  });
}

// ── 4b. A person who is served ──────────────────────────────────────────────────────────────────

async function testAServedPersonIsSentOneCode(check: Check, outcomes: Array<Outcome & { who: string }>): Promise<void> {
  await check("served: what is typed, as the desk reads it", () => {
    for (const typed of ["ZZ-9001", "zz-9001", "Zz9001", "zz 9001", "ZZ - 9001", " zz9001 "]) {
      assert.deepEqual(parseSupportIdentityClaim(typed), { identifier: ONE.hrId, kind: "identifier" }, `"${typed}" is read as the HR ID ${ONE.hrId}: any letter case, with or without the dash`);
    }
    for (const typed of [ONE.email, ONE.email.toUpperCase(), ` ${ONE.email.toLowerCase()} `]) {
      assert.deepEqual(parseSupportIdentityClaim(typed), { identifier: ONE.email.toLowerCase(), kind: "identifier" }, `"${typed}" is read as a work address`);
    }
  });

  const world = newWorld();
  // What reaches the door: the desk's own reading first, then spellings handed over as they are.
  const typedHrIds = [ONE.hrId, ONE.hrId.toLowerCase(), "Zz-9001"];
  const typedAddresses = [ONE.email.toLowerCase(), ONE.email.toUpperCase(), "test.person.one@EXAMPLE.test"];
  const typed = [...typedHrIds, ...typedAddresses];
  let first: { after: number; before: number; insert: Row | null } = { after: 0, before: 0, insert: null };
  let requests: Seen[] = [];

  await inWorld(world, async (seen) => {
    requests = seen;
    for (const [index, identifier] of typed.entries()) {
      const before = Date.now();
      outcomes.push({ ...(await ask(world, chat(11 + index), identifier)), who: `a served person, typed as ${identifier}` });
      if (index === 0) {
        const insert = writesTo(seen, CODES).find((entry) => entry.method === "POST");
        first = { after: Date.now(), before, insert: insert ? writtenRow(insert) : null };
      }
    }
    // A stranger's address, and the second served person, in the same desk.
    outcomes.push({ ...(await ask(world, chat(19), "a.stranger@example.test")), who: "an address nobody holds, after real ones" });
    await ask(world, chat(20), "ZZ-9002");
    await check("served: nothing leaves the machine", () => {
      assert.equal(outboundCalls(seen).length, 0, "the only email door is the one handed in");
    });
  });

  const forOne = world.sent.slice(0, typed.length);
  await check("served: one email each time", () => {
    assert.equal(forOne.length, typed.length, `each of the ${typed.length} asks for a served person sent exactly one email`);
    assert.deepEqual([...new Set(forOne.map((mail) => mail.hrId))], [ONE.hrId], "every one of them for the person the HR ID or the address names");
    assert.deepEqual([...new Set(forOne.map((mail) => mail.minutes))], [SUPPORT_IDENTITY_CODE_MINUTES], "and the email is told the lifetime the bot gave in the chat");
  });
  await check("served: to the address on record", () => {
    assert.deepEqual(
      forOne.map((mail) => mail.workEmail),
      typed.map(() => ONE.email),
      "🔴 the code goes to the address ON RECORD for that person, letter for letter, whether an HR ID or an address was typed",
    );
  });
  await check("served: never to the address that was typed", () => {
    assert.deepEqual(
      world.sent.map((mail) => mail.workEmail).filter((address) => [...typedAddresses, "a.stranger@example.test"].includes(address)),
      [],
      "🔴 no email is ever addressed to what was typed: an address that differs only in letter case is not used, and an address nobody holds gets nothing",
    );
    assert.equal(world.sent.length, typed.length + 1, "the stranger's address sent no email at all; the one extra email is the second served person's");
  });
  await check("served: the code that is emailed", () => {
    assert.deepEqual(
      world.sent.map((mail) => mail.code),
      LIVE_DRAWS.slice(0, world.sent.length).map((draw) => String(draw).padStart(6, "0")),
      "the emailed code is the six digits that were drawn, zeros kept (004815, 000073), and a new one each time",
    );
  });
  await check("served: the row that is saved", () => {
    const saved = first.insert;
    assert.ok(saved, "a row was saved for the first ask");
    assert.deepEqual(
      Object.keys(saved).sort(),
      ["chat_id", "code_hash", "expires_at", "hr_id", "login_id", "max_attempts"],
      "the saved row holds the chat, the person, the keyed hash, the expiry and the tries allowed, and nothing else: a new column is looked at here first, because it could hold the code",
    );
    assert.equal(
      saved.code_hash,
      hashSupportIdentityCode({ chatId: chat(11), code: world.sent[0].code, hrId: ONE.hrId, secret: SECRET }),
      "🔴 what is saved is the keyed hash of the emailed code, for this chat and this person, under the app's secret",
    );
    assert.deepEqual(
      { chat: saved.chat_id, login: saved.login_id, person: saved.hr_id, tries: saved.max_attempts },
      { chat: chat(11), login: ONE.login, person: ONE.hrId, tries: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS },
      `the row names the chat that asked, the person and their login, and allows ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS} tries`,
    );
    const expires = Date.parse(String(saved.expires_at));
    const life = SUPPORT_IDENTITY_CODE_MINUTES * 60_000;
    assert.ok(expires >= first.before + life && expires <= first.after + life, `the code expires ${SUPPORT_IDENTITY_CODE_MINUTES} minutes after it was asked for (${Math.round((expires - first.before) / 1000)} s)`);
  });
  await check("served: the HR ID is saved in its stored form", () => {
    const row = rowsOfChat(world, chat(20))[0];
    assert.equal(row?.hr_id, "ZZ-9002", "a record that holds its HR ID in small letters is still written to the code table in capitals, as every support_bot row is");
    assert.equal(lastSent(world).workEmail, TWO.email, "and its code goes to that person's own address");
  });
  await check("served: the six digits are in nothing the door wrote or asked", () => {
    const everything = requests.map(carried).join("\n");
    assert.ok(first.insert && everything.includes(String(first.insert.code_hash)), "control: the recorded requests are readable here, the saved hash is in them");
    assert.deepEqual(
      world.sent.map((mail) => mail.code).filter((code) => everything.includes(code)),
      [],
      "🔴 the six digits are in NO request the door made: not in a saved row, not in an update, not in a query, not in the limiter's key. Only the keyed hash is ever stored",
    );
  });
  await check("served: no stored row holds the six digits", () => {
    assert.ok(first.insert && storedText(world).includes(String(first.insert.code_hash)), "control: the stored rows are readable here, the saved hash is in them");
    assert.deepEqual(world.sent.map((mail) => mail.code).filter((code) => storedText(world).includes(code)), [], "🔴 no row of the code table holds the six digits of any code that was emailed");
  });
  await check("served: no log line names anybody", () => {
    assert.deepEqual(world.logged, [], "a code that was saved and handed to the email door is not an error: nothing is logged");
  });
}

// ── 4b'. The login a code binds ─────────────────────────────────────────────────────────────────

async function testTheLoginACodeBinds(check: Check, outcomes: Array<Outcome & { who: string }>): Promise<void> {
  const world = newWorld();
  await inWorld(world, async () => {
    await check("login: never a test account's", async () => {
      outcomes.push({ ...(await ask(world, chat(91), "ZZ-9012")), who: "a served person whose HR ID also carries a test account" });
      const row = rowsOfChat(world, chat(91))[0];
      assert.equal(world.sent.length, 1, "control: the person is served by their own login, so a code was emailed");
      assert.equal(
        row?.login_id,
        "test.person.twelve",
        `🔴 the login saved beside a code is the person's own. A test account on the same HR ID (${TEST_ACCOUNT_LOGIN}, listed first) is never the login a typed code ties a Telegram to`,
      );
      assert.deepEqual(await tryCode(world, chat(91), lastSent(world).code), { hrId: "ZZ-9012", loginId: "test.person.twelve" }, "and the right code hands back that login");
    });
    await check("login: a read that fails saves nothing", async () => {
      world.fail.loginRead = true;
      const before = { logged: world.logged.length, sent: world.sent.length };
      try {
        const outcome = await ask(world, chat(92), ONE.hrId);
        outcomes.push({ ...outcome, who: "a served person while their login cannot be read" });
        assert.deepEqual(outcome, { returned: undefined, threw: null }, "a login that cannot be read never throws into the chat");
        assert.deepEqual(
          [world.sent.length - before.sent, rowsOfChat(world, chat(92)).length],
          [0, 0],
          "🔴 when the login cannot be read NO code is saved and none is emailed: a code is never bound to a guess",
        );
        assert.deepEqual(errorEvents(world.logged.slice(before.logged)).map((event) => event.startsWith("support_bot_identity_code")), [true], "it is logged once, as an error of the identity code");
      } finally {
        world.fail.loginRead = false;
      }
      await ask(world, chat(92), ONE.hrId);
      assert.equal(rowsOfChat(world, chat(92)).filter((row) => row.login_id === ONE.login).length, 1, "control: once the login can be read again the same ask saves a code beside it");
    });
  });
}

// ── 4c + 4d. Asking again, and typing the code ──────────────────────────────────────────────────

async function testTypingTheCode(check: Check): Promise<void> {
  const world = newWorld();
  await inWorld(world, async (seen) => {
    // Asking again retires the code before.
    await ask(world, chat(21), ONE.hrId);
    const earlier = lastSent(world).code;
    await ask(world, chat(21), ONE.hrId);
    const newer = lastSent(world).code;
    await check("again: only the newest code is live", () => {
      assert.notEqual(earlier, newer, "control: the two asks sent two different codes");
      assert.deepEqual(rowsOfChat(world, chat(21)).map((row) => row.used_at != null), [true, false], "asking again retires the code before: of a chat's codes only the newest is live");
    });
    await check("again: the earlier code opens nothing", async () => {
      assert.equal(await tryCode(world, chat(21), earlier), null, "the earlier code is refused once a newer one was sent");
      assert.deepEqual(await tryCode(world, chat(21), newer), { hrId: ONE.hrId, loginId: ONE.login }, "and the newest one works");
    });
    // The chat's one live code is for whoever was named last.
    await ask(world, chat(22), ONE.hrId);
    const forOne = lastSent(world).code;
    await ask(world, chat(22), "ZZ-9002");
    const forTwo = lastSent(world).code;
    await check("again: naming another person replaces the code too", async () => {
      assert.equal(await tryCode(world, chat(22), forOne), null, "the first person's code died when a second person was named from the same chat");
      assert.deepEqual(await tryCode(world, chat(22), forTwo), { hrId: "ZZ-9002", loginId: TWO.login }, "the code now waiting is the second person's, and it names that person");
    });

    // 🔒 A chat's own earlier code says nothing about a second name. Somebody who holds a live code of
    // their own names somebody else, then types their first code: it must be dead whoever was named,
    // or "still working" would mean "nobody by that name is served".
    await check("again: an earlier code says nothing about the second name", async () => {
      const secondNames: ReadonlyArray<readonly [string, string]> = [
        ["ZZ-9099", "an HR ID nobody holds"],
        ["nobody@example.test", "an address nobody holds"],
        ["ZZ-9003", "a login that is switched off"],
        ["ZZ-9004", "a test account"],
        ["ZZ-9005", "somebody who has left"],
        ["ZZ-9006", "a person with no work address"],
        ["ZZ-9002", "a second person who is served"],
      ];
      const stillWorks: string[] = [];
      for (const [index, [identifier, who]] of secondNames.entries()) {
        const asking = chat(101 + index);
        await ask(world, asking, ONE.hrId);
        const own = lastSent(world).code;
        assert.equal(liveRowsOfChat(world, asking).length, 1, "control: the chat holds one live code of its own before it names somebody else");
        await ask(world, asking, identifier);
        if ((await tryCode(world, asking, own)) !== null) stillWorks.push(who);
      }
      assert.deepEqual(
        stillWorks,
        [],
        "🔴 after a chat names a second person its own earlier code is dead WHOEVER that was — nobody, somebody who left, a test account, a served person. A code that kept working for some of them would tell the chat which names the bot serves",
      );
    });

    // The right code, once.
    await ask(world, chat(31), ONE.hrId);
    const code = lastSent(world).code;
    await check("verify: another chat", async () => {
      const writesBefore = writesTo(seen, CODES).length;
      assert.equal(await tryCode(world, chat(32), code), null, "🔴 the right code typed from ANOTHER chat opens nothing");
      assert.deepEqual(stateOf(liveRowsOfChat(world, chat(31))[0]), { attempts: 0, used: false }, "🔴 and it costs the real chat nothing: no try is counted against its code, and the code is not spent");
      assert.equal(writesTo(seen, CODES).length, writesBefore, "a chat with no code waiting writes nothing");
    });
    await check("verify: a wrong code counts a try", async () => {
      assert.equal(await tryCode(world, chat(31), wrongOf(code)), null, "a wrong code lets nobody in");
      assert.deepEqual(stateOf(liveRowsOfChat(world, chat(31))[0]), { attempts: 1, used: false }, "and it is counted against the code, which stays live");
    });
    await check("verify: the right code lets the person in", async () => {
      assert.deepEqual(await tryCode(world, chat(31), code), { hrId: ONE.hrId, loginId: ONE.login }, "the right code, typed from the chat that asked, returns the person it was emailed for");
    });
    await check("verify: never twice", async () => {
      const again = [await tryCode(world, chat(31), code), await tryCode(world, chat(31), code)];
      assert.deepEqual(again, [null, null], "🔴 the same code typed a second and a third time opens nothing: a code works ONCE");
    });
    await check("verify: a used code is marked used", () => {
      assert.equal(rowsOfChat(world, chat(31))[0]?.used_at != null, true, "the row of a code that let somebody in carries the time it was used");
    });

    // Out of tries.
    await ask(world, chat(33), "ZZ-9002");
    const capped = lastSent(world).code;
    await check("verify: out of tries", async () => {
      const answers: unknown[] = [];
      for (let attempt = 0; attempt < SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS; attempt += 1) answers.push(await tryCode(world, chat(33), wrongOf(capped)));
      assert.deepEqual(answers, Array.from({ length: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS }, () => null), "a wrong code lets nobody in, every time it is typed");
      assert.deepEqual(stateOf(rowsOfChat(world, chat(33))[0]), { attempts: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS, used: false }, `control: ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS} wrong codes were counted`);
      const writesBefore = writesTo(seen, CODES).length;
      assert.equal(await tryCode(world, chat(33), capped), null, `🔴 after ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS} wrong tries even the RIGHT code lets nobody in`);
      assert.equal(writesTo(seen, CODES).length, writesBefore, "and a dead code is not written to again");
    });
    await ask(world, chat(34), "ZZ-9002");
    const lastTry = lastSent(world).code;
    await check("verify: the last try may be the right one", async () => {
      for (let attempt = 0; attempt < SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS - 1; attempt += 1) await tryCode(world, chat(34), wrongOf(lastTry));
      assert.deepEqual(await tryCode(world, chat(34), lastTry), { hrId: "ZZ-9002", loginId: TWO.login }, `control: after ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS - 1} wrong tries the right code still works, so the refusal above is the cap and nothing else`);
    });

    // Past its time.
    await ask(world, chat(35), ONE.hrId);
    const late = lastSent(world).code;
    await check("verify: past its time", async () => {
      const row = rowsOfChat(world, chat(35))[0];
      assert.ok(row, "a row was saved");
      row.expires_at = new Date(Date.now() - 1_000).toISOString();
      assert.equal(await tryCode(world, chat(35), late), null, "the right code after its time lets nobody in");
      assert.deepEqual(stateOf(row), { attempts: 0, used: false }, "and nothing is written for it");
      row.expires_at = new Date(Date.now() + 60_000).toISOString();
      assert.deepEqual(await tryCode(world, chat(35), late), { hrId: ONE.hrId, loginId: ONE.login }, "control: put back inside its time the same code works, so the refusal above is the clock and nothing else");
    });

    // Two deliveries of the same message arriving together: one wins.
    await ask(world, chat(36), ONE.hrId);
    const raced = lastSent(world).code;
    await check("verify: two arriving together", async () => {
      const row = rowsOfChat(world, chat(36))[0];
      assert.ok(row, "a row was saved");
      // Between this delivery's read and its own update, the other delivery spends the code.
      world.hooks.beforeNextCodesUpdate = () => {
        row.used_at = new Date().toISOString();
      };
      assert.equal(await tryCode(world, chat(36), raced), null, "🔴 of two deliveries carrying the same right code, the one that did not spend it lets nobody in: the code is spent by ONE statement, never read and then written");
      assert.equal(world.hooks.beforeNextCodesUpdate, null, "control: the update was reached, and the other delivery got there first");
    });

    // A table that was copied or altered.
    const sameDigits = "246810";
    plant(world, { chatId: chat(37), codeHash: hashSupportIdentityCode({ chatId: chat(38), code: sameDigits, hrId: ONE.hrId, secret: SECRET }), hrId: ONE.hrId });
    plant(world, { chatId: chat(39), codeHash: hashSupportIdentityCode({ chatId: chat(39), code: sameDigits, hrId: ONE.hrId, secret: SECRET }), hrId: "ZZ-9002" });
    plant(world, { chatId: chat(40), codeHash: hashSupportIdentityCode({ chatId: chat(40), code: sameDigits, hrId: ONE.hrId, secret: SECRET }), hrId: ONE.hrId, loginId: ONE.login });
    await check("verify: a hash moved to another chat or another person", async () => {
      assert.equal(await tryCode(world, chat(37), sameDigits), null, "🔴 a hash made for one chat, put under another chat, opens nothing even with the right digits");
      assert.equal(await tryCode(world, chat(39), sameDigits), null, "🔴 a hash made for one person, on a row that names another, opens nothing: the digits prove only the account they were emailed for");
      assert.deepEqual(await tryCode(world, chat(40), sameDigits), { hrId: ONE.hrId, loginId: ONE.login }, "control: the same hand-made row with its own chat and its own person does open");
    });

    await check("verify: a typed code never reaches the database", () => {
      const everything = seen.map(carried).join("\n");
      assert.ok(world.typed.length >= 20, `control: codes were typed here, right and wrong (${world.typed.length})`);
      assert.deepEqual([...new Set(world.typed)].filter((typedCode) => everything.includes(typedCode)), [], "🔴 a typed code, right or wrong, is compared in memory: it is in no query and no update");
    });
    await check("verify: no stored row holds a code after all of it", () => {
      assert.deepEqual(
        [...new Set([...world.sent.map((mail) => mail.code), ...world.typed])].filter((code) => storedText(world).includes(code)),
        [],
        "🔴 after codes were sent, retired, tried wrong, used and left to expire, no row of the code table holds the six digits of any of them",
      );
    });
    await check("verify: nothing leaves the machine", () => {
      assert.equal(outboundCalls(seen).length, 0, "typing a code calls nothing outside the database");
    });
  });
  await check("verify: nothing is logged for a refused code", () => {
    assert.deepEqual(world.logged, [], "a wrong, old, used or late code is an ordinary refusal: no log line, so nothing about who typed what");
  });
}

// ── 4e. The limits ──────────────────────────────────────────────────────────────────────────────

async function testTheLimits(check: Check, outcomes: Array<Outcome & { who: string }>): Promise<void> {
  await check("limits: the numbers the door promises", () => {
    assert.deepEqual(
      {
        codesADayToOneAccount: SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY,
        codesAnHourFromOneTelegram: SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR,
        minutes: SUPPORT_IDENTITY_CODE_MINUTES,
        triesAnHourFromOneTelegram: SUPPORT_IDENTITY_TRIES_PER_CHAT_HOUR,
        triesOnOneCode: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS,
      },
      { codesADayToOneAccount: 5, codesAnHourFromOneTelegram: 3, minutes: 15, triesAnHourFromOneTelegram: 10, triesOnOneCode: 5 },
      "three codes an hour from one Telegram, five a day to one account, ten tries an hour from one Telegram, five tries on one code, fifteen minutes",
    );
  });

  const world = newWorld({ counting: true });
  await inWorld(world, async (seen) => {
    await check("limits: one Telegram's asks", async () => {
      const asks: boolean[] = [];
      for (let index = 0; index <= SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR; index += 1) asks.push(await world.door.mayAsk(chat(41)));
      assert.deepEqual(asks, [...Array.from({ length: SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR }, () => true), false], `one Telegram may ask for ${SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR} codes an hour: the next ask is refused`);
      assert.equal(await world.door.mayAsk(chat(42)), true, "another Telegram has its own allowance");
      const calls = limiterCalls(seen, "support_bot_identity_code_chat");
      assert.deepEqual([...new Set(calls.map((call) => `${call.limit} in ${call.windowMs} ms`))], [`${SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR} in ${HOUR_MS} ms`], "the asks are counted by the shared limiter, by the hour");
      assert.equal(new Set(calls.map((call) => call.key)).size, 2, "one bucket for each Telegram");
    });

    await check("limits: one account's codes in a day", async () => {
      // Whoever asks, and however the account is named: the HR ID in two letter cases, the address in two.
      const named = [ONE.hrId, ONE.hrId.toLowerCase(), ONE.email.toLowerCase(), ONE.hrId, ONE.email.toUpperCase(), ONE.hrId];
      assert.equal(named.length, SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY + 1, "control: one ask more than a day allows");
      const emailsAfterEach: number[] = [];
      for (const [index, identifier] of named.entries()) {
        const outcome = await ask(world, chat(51 + index), identifier);
        if (index === named.length - 1) outcomes.push({ ...outcome, who: "a served person past the day's limit" });
        emailsAfterEach.push(world.sent.length);
      }
      assert.deepEqual(emailsAfterEach, [1, 2, 3, 4, 5, 5], `one account is sent ${SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY} codes a day, whoever asks and from whichever Telegram: past that NO email is sent`);
      assert.deepEqual(rowsOfChat(world, chat(51 + SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY)), [], "and no row is saved for the ask that was refused");
      const calls = limiterCalls(seen, "support_bot_identity_code_account");
      assert.deepEqual([...new Set(calls.map((call) => `${call.limit} in ${call.windowMs} ms`))], [`${SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY} in ${24 * HOUR_MS} ms`], "the codes are counted by the shared limiter, by the day");
      assert.equal(new Set(calls.map((call) => call.key)).size, 1, "one bucket for the account, whether its HR ID or its address was typed and in whatever letter case: another spelling is not another allowance");
      await ask(world, chat(58), "ZZ-9002");
      assert.equal(world.sent.length, SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY + 1, "the limit is that one account's: another person is still sent a code");
    });

    await check("limits: the tries from one Telegram", async () => {
      await ask(world, chat(61), "ZZ-9002");
      const code = lastSent(world).code;
      world.limiter.refuse.add("support_bot_identity_code_tries");
      const readsBefore = seen.filter((entry) => entry.kind === "read" && entry.table === CODES).length;
      assert.equal(await tryCode(world, chat(61), code), null, "a Telegram past its tries for the hour is refused even the right code");
      assert.equal(seen.filter((entry) => entry.kind === "read" && entry.table === CODES).length, readsBefore, "and the code table is not even read for it");
      world.limiter.refuse.clear();
      assert.deepEqual(await tryCode(world, chat(61), code), { hrId: "ZZ-9002", loginId: TWO.login }, "control: once the limiter allows again the same code works, so the refused try neither spent the code nor counted against it");
      const calls = limiterCalls(seen, "support_bot_identity_code_tries");
      assert.deepEqual([...new Set(calls.map((call) => `${call.limit} in ${call.windowMs} ms`))], [`${SUPPORT_IDENTITY_TRIES_PER_CHAT_HOUR} in ${HOUR_MS} ms`], "every typed code is counted by the shared limiter, by the hour");
    });

    // A limiter that cannot be read.
    await ask(world, chat(71), "ZZ-9002");
    const waiting = lastSent(world).code;
    const sentBefore = world.sent.length;
    world.fail.limiter = true;
    const unreadable = {
      mayAsk: await outcomeOf(() => world.door.mayAsk(chat(72))),
      request: await ask(world, chat(72), "ZZ-9002"),
      verify: await outcomeOf(() => tryCode(world, chat(71), waiting)),
    };
    world.fail.limiter = false;
    const unreadableLeft = { emails: world.sent.length - sentBefore, rows: rowsOfChat(world, chat(72)).length };
    outcomes.push({ ...unreadable.request, who: "a served person while the limiter cannot be read" });
    await check("limits: unreadable, may this Telegram ask", () => {
      assert.deepEqual(unreadable.mayAsk, { returned: false, threw: null }, "🔴 when the limiter cannot be read, a Telegram may NOT ask for a code: the door fails closed, and it does not throw");
    });
    await check("limits: unreadable, is a code sent", () => {
      assert.deepEqual(unreadableLeft, { emails: 0, rows: 0 }, "🔴 a served person is sent NO code, and no row is saved, while the account's limit cannot be read");
    });
    await check("limits: unreadable, is a typed code accepted", async () => {
      assert.deepEqual(unreadable.verify, { returned: null, threw: null }, "🔴 a typed code, even the right one, lets nobody in while the tries cannot be counted");
      assert.deepEqual(await tryCode(world, chat(71), waiting), { hrId: "ZZ-9002", loginId: TWO.login }, "control: the code was right and still live, so the refusal above was the unreadable limiter");
    });
    world.limiter.functionMissing = true;
    world.fail.limiterTable = true;
    const gone = await outcomeOf(() => world.door.mayAsk(chat(73)));
    world.limiter.functionMissing = false;
    world.fail.limiterTable = false;
    await check("limits: the limiter's function and its table both gone", () => {
      assert.deepEqual(gone, { returned: false, threw: null }, "🔴 when the limiter's function is missing and its table cannot be read either, a Telegram may NOT ask for a code");
    });
  });
  await check("limits: no log line names anybody", () => {
    assert.deepEqual(linesThatNameSomebody(world), [], "a limit that was reached, or could not be read, logs nothing about who asked");
  });
}

// ── 4f. A database that fails ───────────────────────────────────────────────────────────────────

async function testFailuresLetNobodyIn(check: Check, outcomes: Array<Outcome & { who: string }>): Promise<void> {
  const world = newWorld();
  const NOTHING: Outcome = { returned: undefined, threw: null };
  await inWorld(world, async () => {
    await check("failure: the people file cannot be read", async () => {
      world.fail.employeesRead = true;
      const logged = world.logged.length;
      try {
        const outcome = await ask(world, chat(81), ONE.hrId);
        outcomes.push({ ...outcome, who: "a served person while the people file cannot be read" });
        assert.deepEqual(outcome, NOTHING, "a people file that cannot be read never throws into the chat");
        assert.equal(world.sent.length, 0, "and no email is sent");
        assert.deepEqual(errorEvents(world.logged.slice(logged)).map((event) => event.startsWith("support_bot_identity_code")), [true], "it is logged once, as an error of the identity code");
      } finally {
        world.fail.employeesRead = false;
      }
    });
    await check("failure: the row cannot be saved", async () => {
      world.fail.codesInsert = true;
      try {
        assert.deepEqual(await ask(world, chat(82), ONE.hrId), NOTHING, "a row that cannot be saved never throws into the chat");
        assert.equal(world.sent.length, 0, "a code that could not be saved is NOT emailed: nobody is sent digits that can never be checked");
      } finally {
        world.fail.codesInsert = false;
      }
      world.fail.codesUpdate = true;
      try {
        assert.deepEqual(await ask(world, chat(82), ONE.hrId), NOTHING, "an earlier code that cannot be retired never throws into the chat");
        assert.deepEqual([world.sent.length, codeRows(world).length], [0, 0], "when the earlier code cannot be retired, no new code is saved or emailed beside it");
      } finally {
        world.fail.codesUpdate = false;
      }
    });
    await check("failure: the email door", async () => {
      world.mail.answer = "refused";
      const logged = world.logged.length;
      assert.deepEqual(await ask(world, chat(83), ONE.hrId), NOTHING, "an email that was not handed over is not told to the caller: the chat was already answered");
      assert.deepEqual(errorEvents(world.logged.slice(logged)).map((event) => event.startsWith("support_bot_identity_code")), [true], "it is logged once");
      world.mail.answer = "throws";
      assert.deepEqual(await ask(world, chat(84), ONE.hrId), NOTHING, "an email door that throws never throws into the chat");
      world.mail.answer = "accepted";
    });

    await check("failure: a database answer that quotes the row", async () => {
      // Postgres quotes the data in what it answers: the failing row in `details`, a value that does
      // not fit after a colon in the message, a suggestion in `hint`. None of it may reach the log.
      const quoting: Failure[] = [
        { body: { code: "23514", details: `Failing row contains (41, ${chat(88)}, ${ONE.hrId}, ${ONE.login}, 0, 5).`, hint: null, message: `new row for relation "${CODES}" violates check constraint "a_made_up_check"` }, status: 400 },
        { body: { code: "22P02", details: null, hint: `Perhaps ${ONE.email} was meant.`, message: `invalid input syntax for type bigint: "${chat(88)}"` }, status: 400 },
        { body: { code: "23505", details: `Key (chat_id)=(${chat(88)}) already exists.`, hint: null, message: `duplicate key value violates unique constraint "a_made_up_key"` }, status: 409 },
      ];
      for (const answer of quoting) {
        const code = String(answer.body.code);
        const logged = world.logged.length;
        world.fail.codesInsert = true;
        world.fail.insertAnswer = answer;
        try {
          assert.deepEqual(await ask(world, chat(88), ONE.hrId), NOTHING, `a database answer ${code} never throws into the chat`);
        } finally {
          world.fail.codesInsert = false;
          world.fail.insertAnswer = null;
        }
        const lines = world.logged.slice(logged).map(loggedWords);
        assert.ok(lines.some((line) => line.includes(code)), `control: the failure was logged, with the database's own code ${code}`);
        assert.deepEqual(
          lines.filter((line) => MADE_UP_IDENTITIES.some((pattern) => pattern.test(line)) || /Failing row|already exists|Perhaps/.test(line)),
          [],
          `🔴 a database answer ${code} that quotes the row is logged as its code and the first clause of its message: the chat, the HR ID, the login and the address it quotes are in NO log line`,
        );
      }
    });

    await ask(world, chat(85), ONE.hrId);
    const code = lastSent(world).code;
    await check("failure: the code table while a code is typed", async () => {
      world.fail.codesRead = true;
      const logged = world.logged.length;
      try {
        assert.deepEqual(await outcomeOf(() => tryCode(world, chat(85), code)), { returned: null, threw: null }, "a code table that cannot be read lets nobody in and never throws into the chat");
        assert.deepEqual(errorEvents(world.logged.slice(logged)).map((event) => event.startsWith("support_bot_identity_code")), [true], "it is logged once");
      } finally {
        world.fail.codesRead = false;
      }
      world.fail.codesUpdate = true;
      try {
        const uncounted = world.logged.length;
        assert.deepEqual(await outcomeOf(() => tryCode(world, chat(85), wrongOf(code))), { returned: null, threw: null }, "a wrong try that cannot be counted still lets nobody in");
        assert.deepEqual(
          errorEvents(world.logged.slice(uncounted)).map((event) => event.startsWith("support_bot_identity_code")),
          [true],
          "and a try that could not be counted is logged once, never swallowed: a counter that silently stops is a code with no cap",
        );
        assert.deepEqual(await outcomeOf(() => tryCode(world, chat(85), code)), { returned: null, threw: null }, "the right code lets nobody in when the code cannot be marked used: nobody is let in on a code that stays live");
      } finally {
        world.fail.codesUpdate = false;
      }
      assert.deepEqual(await tryCode(world, chat(85), code), { hrId: ONE.hrId, loginId: ONE.login }, "control: once the table answers again the same code works, so each refusal above was the failed database");
    });

    // The app's secret.
    const planted = "135790";
    plant(world, { chatId: chat(87), codeHash: hashSupportIdentityCode({ chatId: chat(87), code: planted, hrId: ONE.hrId, secret: SECRET }), hrId: ONE.hrId, loginId: ONE.login });
    await check("failure: no secret to key the hash with", async () => {
      const sentBefore = world.sent.length;
      for (const missing of [null, "", "   "]) {
        await withSecret(missing, async () => {
          assert.deepEqual(await ask(world, chat(86), ONE.hrId), NOTHING, "with no secret the door does not throw into the chat");
          assert.equal(await tryCode(world, chat(87), planted), null, "with no secret a typed code lets nobody in, even the right one");
        });
      }
      assert.equal(world.sent.length, sentBefore, "with no secret NO code is emailed: nothing is ever saved under an empty key");
      assert.deepEqual(liveRowsOfChat(world, chat(86)), [], "and no live row is saved");
      await withSecret(OTHER_SECRET, async () => {
        assert.equal(await tryCode(world, chat(87), planted), null, "under another secret a code saved before opens nothing");
      });
      assert.deepEqual(await tryCode(world, chat(87), planted), { hrId: ONE.hrId, loginId: ONE.login }, "control: under the secret it was saved with, the same code works");
    });
  });
  await check("failure: no log line names anybody", () => {
    assert.ok(errorEvents(world.logged).length >= 5, `control: the failures above were logged (${errorEvents(world.logged).length} error lines), so there is something to read here`);
    assert.deepEqual(
      linesThatNameSomebody(world),
      [],
      "🔴 no log line carries a code (emailed or typed), a chat, an HR ID, an address or a login: a failure is logged as a fixed sentence, an event name and the database's own error",
    );
  });
}

// ── 4g. What the door hands to the logger, read from its source ─────────────────────────────────

/** The text of a call from its name to its closing bracket, strings respected. */
function callAt(source: string, start: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let index = source.indexOf("(", start); index >= 0 && index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'" || character === "`") quote = character;
    else if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  return source.slice(start);
}

/** A call with every double-quoted string emptied and every space removed: what is left is what it passes besides fixed words. */
const shapeOf = (call: string) => call.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\s+/g, "");

/** The log calls of a source that pass anything but a fixed sentence, a fixed event and the caught error. */
function logCallsThatPassMore(source: string): string[] {
  // The caught error is handed over only through `supportLoggable` (loggable.ts): a database answer
  // quotes the row it refused, so the error as it stands is never logged.
  const allowed = new Set(['logError("",{labels:{event:""}})', 'logError("",{error:supportLoggable(error),labels:{event:""}})']);
  const calls = [...source.matchAll(/\blog(?:Error|Warning|Info|Structured)\(/g)].map((match) => callAt(source, match.index ?? 0));
  return calls.filter((call) => !allowed.has(shapeOf(call)));
}

async function testWhatIsLogged(check: Check, source: string): Promise<void> {
  await check("log: every call is a fixed sentence, a fixed event and the caught error", () => {
    const found = [...source.matchAll(/\blog(?:Error|Warning|Info|Structured)\(/g)].length;
    assert.ok(found >= 3, `control: the door's log calls were found (${found})`);
    assert.equal(found, source.split("logError(").length - 1, "control: every one of them is a logError call this test read");
    assert.deepEqual(
      logCallsThatPassMore(source),
      [],
      "🔴 no log call of the door is handed a chat, an HR ID, an address, a login or a code: each passes a fixed sentence, a fixed event name and at most the caught error THROUGH supportLoggable, never as it stands",
    );
    assert.doesNotMatch(source, /\bconsole\./, "and the door never prints to the console itself");
  });
  await check("log: the reader refuses a call that names somebody", () => {
    const naming = 'logError("An identity code could not be prepared.", { error, labels: { event: "some_event", hr_id: person.hrId } });';
    const spliced = 'logError(`No code for ${identifier}.`, { labels: { event: "some_event" } });';
    const asItStands = 'logError("An identity code could not be prepared.", { error, labels: { event: "some_event" } });';
    assert.deepEqual(
      [logCallsThatPassMore(naming).length, logCallsThatPassMore(spliced).length, logCallsThatPassMore(asItStands).length],
      [1, 1, 1],
      "control: a label that carries the HR ID, a sentence with the typed words spliced in, and the caught error handed over as it stands are all refused by the reader above",
    );
  });
  await check("log: what the door throws", () => {
    const thrown = [...source.matchAll(/\bthrow\s+([^;]+);/g)].map((match) => match[1].trim());
    assert.ok(thrown.length >= 5, `control: the door's throw statements were found (${thrown.length})`);
    assert.deepEqual(
      thrown.filter((what) => !/^new Error\("(?:[^"\\]|\\.)*"\)$/.test(what) && !/^[A-Za-z]+(?:\.error)?$/.test(what)),
      [],
      "the door throws only a fixed sentence of its own or the database's own error: never a message with a chat, a person or a code spliced in",
    );
  });
}

// ── 5. The table, read from its migration ───────────────────────────────────────────────────────

const TABLE = `public.${CODES}`;
const TABLE_PATTERN = TABLE.replace(".", "\\.");
const COLUMNS = ["id", "chat_id", "hr_id", "login_id", "code_hash", "attempts", "max_attempts", "expires_at", "used_at", "created_at"];
const BROWSER_ROLES = ["public", "anon", "authenticated"];
const names = (list: string) => list.split(",").map((name) => name.trim()).filter(Boolean);

/** What a migration does to the code table that it must not: a browser role granted or named in a policy, row level security taken off. */
function tableOpenings(rawSql: string): string[] {
  const findings: string[] = [];
  const statements = stripSqlComments(rawSql).toLowerCase().split(";").map((statement) => statement.replace(/\s+/g, " ").trim());
  for (const statement of statements) {
    const grant = /^grant (.+?) on (?:table )?(.+?) to (.+)$/.exec(statement);
    if (grant && (names(grant[2]).includes(TABLE) || grant[2].startsWith("all tables in schema public"))) {
      const others = names(grant[3]).filter((role) => role !== "service_role");
      if (others.length > 0) findings.push(`grant: ${grant[1]} is granted to ${others.join(", ")}`);
    }
    const policy = new RegExp(`^create policy (\\S+) on ${TABLE_PATTERN}\\b(.*)$`).exec(statement);
    if (policy) {
      const roles = / to (.+?) (?:using|with check)\b/.exec(policy[2])?.[1];
      if (!roles) findings.push(`policy: ${policy[1]} names no role, so it applies to everybody`);
      else if (names(roles).join(",") !== "service_role") findings.push(`policy: ${policy[1]} is for ${roles}`);
    }
    if (new RegExp(`^alter table ${TABLE_PATTERN} (?:disable|no force) row level security`).test(statement)) findings.push("row level security: taken off the table");
  }
  return findings;
}

/** Everything wrong with the migration that creates the code table. An empty list is a table only the service role can touch. */
function identityCodeTableFindings(rawSql: string): string[] {
  const sql = stripSqlComments(rawSql).toLowerCase();
  const statements = sql.split(";").map((statement) => statement.replace(/\s+/g, " ").trim());
  const findings = tableOpenings(rawSql);

  const created = new RegExp(`create table if not exists ${TABLE_PATTERN} \\(([\\s\\S]*?)\\n\\);`).exec(sql);
  if (!created) {
    findings.push("table: it is not created here");
  } else {
    const lines = created[1].split("\n").map((line) => line.trim()).filter(Boolean);
    const columns = lines.map((line) => line.split(/\s+/)[0]).filter((name) => !["constraint", "primary", "unique", "check", "foreign"].includes(name));
    if (columns.join(",") !== COLUMNS.join(",")) findings.push(`columns: the table holds ${columns.join(", ")}`);
    const hashColumn = lines.find((line) => line.startsWith("code_hash ")) ?? "";
    if (!hashColumn.includes("text not null") || !hashColumn.includes("check (code_hash ~ '^[0-9a-f]{64}$')")) findings.push("hash: code_hash is not a required 64-character hexadecimal hash");
    const tries = lines.find((line) => line.startsWith("max_attempts ")) ?? "";
    if (!tries.includes(`default ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS} `)) findings.push(`tries: the table's default is not the ${SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS} the door writes`);
  }
  if (!statements.includes(`alter table ${TABLE} enable row level security`)) findings.push("row level security: not switched on");
  const policies = statements.filter((statement) => new RegExp(`^create policy \\S+ on ${TABLE_PATTERN}\\b`).test(statement));
  if (policies.length !== 1) findings.push(`policy: ${policies.length} policies, where one for the service role is expected`);
  const revoked = statements.map((statement) => new RegExp(`^revoke all on table ${TABLE_PATTERN} from (.+)$`).exec(statement)?.[1]).find(Boolean);
  if (!revoked || !BROWSER_ROLES.every((role) => names(revoked).includes(role))) findings.push("revoke: public, anon and authenticated are not all revoked");
  const granted = statements.some((statement) => statement === `grant all on table ${TABLE} to service_role`);
  if (!granted) findings.push("grant: the service role is not granted the table");
  return findings;
}

async function testTheTable(check: Check): Promise<void> {
  const raw = readFileSync(`${MIGRATIONS}/${MIGRATION_FILE}`, "utf8");

  await check("table: the service role alone, and no column for the code", () => {
    assert.deepEqual(
      identityCodeTableFindings(raw),
      [],
      `🔴 ${CODES} has row level security on, one policy for the service role, no grant to anon or authenticated, a hash column and no column that could hold the code`,
    );
  });
  await check("table: the hash the door makes is the hash the table accepts", () => {
    assert.ok(raw.includes("check (code_hash ~ '^[0-9a-f]{64}$')"), "the table checks the hash's shape");
    assert.match(hashSupportIdentityCode({ chatId: chat(1), code: "004815", hrId: ONE.hrId, secret: SECRET }), /^[0-9a-f]{64}$/, "and the door's hash is that shape, so six plain digits could never be saved in its place");
    assert.ok(raw.includes("check (chat_id ~ '^[0-9]{1,20}$')"), "a chat is a number, as Telegram gives it");
  });

  // Each rule above, broken in a copy of the text: the reader must notice every one.
  const controls: ReadonlyArray<readonly [string, (sql: string) => string, RegExp]> = [
    ["row level security is not switched on", (sql) => sql.replace(`alter table ${TABLE} enable row level security;`, ""), /^row level security: not switched on$/],
    ["row level security is switched on only inside a comment", (sql) => sql.replace(`alter table ${TABLE} enable row level security;`, `-- alter table ${TABLE} enable row level security;`), /^row level security: not switched on$/],
    ["row level security is taken off again", (sql) => `${sql}\nalter table ${TABLE} disable row level security;`, /^row level security: taken off/],
    ["a browser role is granted the table", (sql) => `${sql}\ngrant select on table ${TABLE} to authenticated;`, /^grant: select is granted to authenticated$/],
    ["anon is granted beside the service role", (sql) => sql.replace(`grant all on table ${TABLE} to service_role;`, `grant all on table ${TABLE} to service_role, anon;`), /^grant: all is granted to anon$/],
    ["the policy is for a browser role", (sql) => sql.replace(`on ${TABLE}\n  for all to service_role`, `on ${TABLE}\n  for all to authenticated`), /^policy: .* is for authenticated$/],
    ["the policy names no role", (sql) => sql.replace(`on ${TABLE}\n  for all to service_role using`, `on ${TABLE}\n  for all using`), /^policy: .* names no role/],
    ["the browser roles are not revoked", (sql) => sql.replace(`revoke all on table ${TABLE} from public, anon, authenticated;`, ""), /^revoke:/],
    ["a column holds the code itself", (sql) => sql.replace("  code_hash text not null", "  code text not null,\n  code_hash text not null"), /^columns: /],
    ["the hash column accepts anything", (sql) => sql.replace(" check (code_hash ~ '^[0-9a-f]{64}$')", ""), /^hash: /],
  ];
  await check("table: the reader notices each rule broken", () => {
    for (const [what, breakIt, finding] of controls) {
      const broken = breakIt(raw);
      assert.notEqual(broken, raw, `control: the migration still holds the line this control changes (${what})`);
      assert.ok(identityCodeTableFindings(broken).some((found) => finding.test(found)), `control: when ${what}, the reader says so (it said: ${identityCodeTableFindings(broken).join(" | ") || "nothing"})`);
    }
  });
  await check("table: no later migration opens it", () => {
    const later = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql") && file > MIGRATION_FILE).sort();
    const openings = later.flatMap((file) => tableOpenings(readFileSync(`${MIGRATIONS}/${file}`, "utf8")).map((finding) => `${file}: ${finding}`));
    assert.deepEqual(openings, [], `no migration after the one that creates ${CODES} grants it to a browser role, gives a browser role a policy on it, or takes row level security off`);
  });
}

// ─────────────────────────────────────────────────────────────────────────────

export async function runSupportBotIdentityCodeTests(): Promise<void> {
  const source = stripComments(readFileSync(SOURCE_FILE, "utf8"));

  // Every check runs, and the failure names each one that broke: one break in the door then shows
  // every promise it trips, instead of only the first.
  const failures: string[] = [];
  const check: Check = async (name, body) => {
    try {
      await body();
    } catch (error) {
      failures.push(`[${name}] ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  // The error log's own writer is loaded on the first error line. Loading it here keeps that first
  // line inside the desk it belongs to, where this file reads it, and off the suite's output.
  await import("../src/lib/error-monitor/service.ts");

  await testTheCode(check, source);
  await testTheHash(check, source);
  await testTheVerdict(check);

  // What the CALLER (the desk) gets back from every ask in this file, served or not.
  const outcomes: Array<Outcome & { who: string }> = [];
  await testNobodyIsSentACode(check, outcomes);
  await testAServedPersonIsSentOneCode(check, outcomes);
  await testTheLoginACodeBinds(check, outcomes);
  await testTypingTheCode(check);
  await testTheLimits(check, outcomes);
  await testFailuresLetNobodyIn(check, outcomes);
  await check("caller: every ask looks the same", () => {
    assert.ok(outcomes.length >= NOT_SERVED.length + 8, `control: every kind of ask was gathered (${outcomes.length})`);
    assert.deepEqual(
      outcomes.filter((outcome) => outcome.returned !== undefined || outcome.threw !== null).map((outcome) => `${outcome.who}: ${outcome.threw ?? JSON.stringify(outcome.returned)}`),
      [],
      "🔴 asking for a code returns nothing and throws nothing, whoever was named: nobody, a person who is not served, a person who is, a person past the limit, a database that fails. The caller cannot tell them apart",
    );
  });

  await testWhatIsLogged(check, source);
  await testTheTable(check);

  assert.equal(failures.length, 0, `${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
}
