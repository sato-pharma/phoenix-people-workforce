// Phoenix Support — confirming who is writing by a six-digit code emailed to their own work address.
//
// WHO THIS IS FOR. Somebody who cannot open Phoenix at all (a forgotten password, a new phone) cannot press
// "Confirm in Phoenix", and until Phase 2 the bot could do nothing for them. They type their HR ID or work
// email; the bot emails a code to the WORK ADDRESS ON THAT PERSON'S RECORD; they type the code back.
//
// 🔒 WHAT IS TYPED NEVER DECIDES WHO SOMEBODY IS. The HR ID or email only chooses which mailbox gets a code.
// Holding the code is the proof — the same proof Phoenix's own password reset accepts.
//
// 🔒 THE BOT'S ANSWER IS THE SAME WHETHER OR NOT AN ACCOUNT MATCHED, and it is sent BEFORE the account is
// looked up (desk.ts), so neither the words nor the time they take say whether an HR ID or an address
// belongs to somebody.
//
// 🔒 ONLY A KEYED HASH IS STORED, bound to the chat that asked and the account the code was sent for, under
// the app's own secret (the same one that signs sessions) — so a copy of the table cannot be searched for
// codes, and a code minted for one Telegram proves nothing from another.
//
// 🔒 ASKING AGAIN RETIRES THE CHAT'S EARLIER CODE WHOEVER IS NAMED — a served person, somebody who has
// left, nobody at all. Were it retired only when the new name matched somebody, the chat's own earlier code
// would answer the question the bot refuses to: ask for yourself, ask for another HR ID, type the first
// code — "still working" would mean "nobody by that name is served".
//
// LIMITS: three codes an hour from one Telegram, five a day to one account, ten tries an hour from one
// Telegram, five tries on one code, fifteen minutes, one use. A limit that cannot be checked counts as
// reached. The address is never taken from the message: it is read from the employee record.
// The five a day belong to the ACCOUNT, whoever asked: a colleague who keeps naming somebody can use that
// person's five up for the day (they are sent to that person's own mailbox and open nothing for the
// colleague). It is the price of the mailbox never being flooded; the person still has Confirm in Phoenix.
//
// WHAT IS LOGGED of a failure is `supportLoggable` (loggable.ts): the database's code, never the row it quotes.

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { assertApiRateLimit } from "@/lib/security/api-rate-limit";
import { searchableTerm } from "@/lib/supabase/search-filter";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { supportLoggable } from "@/lib/support-bot/loggable";
import {
  SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY,
  SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR,
  SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS,
  SUPPORT_IDENTITY_CODE_MINUTES,
} from "@/lib/support-bot/rules";
import { loadSupportPerson } from "@/lib/support-bot/store";

type Row = Record<string, unknown>;

const CODES = "support_bot_identity_codes";
const HOUR_MS = 60 * 60 * 1000;
/** Wrong or right, this many codes may be tried from one Telegram in an hour. */
export const SUPPORT_IDENTITY_TRIES_PER_CHAT_HOUR = 10;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

// ── The rules, pure ──

/** Six digits, 000000–999999, drawn without modulo bias. */
export function generateSupportIdentityCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/**
 * HMAC-SHA256 of the code under `secret`, bound to the chat and the account. The same six digits minted for
 * another Telegram, or for another person, hash differently.
 */
export function hashSupportIdentityCode(input: { chatId: string; code: string; hrId: string; secret: string }): string {
  const digits = input.code.replace(/\D+/g, "");
  return createHmac("sha256", input.secret).update(`phoenix-support-identity:${input.chatId}:${canonicalHrIdKey(input.hrId)}:${digits}`).digest("hex");
}

export type SupportIdentityCodeRow = {
  attempts: number;
  codeHash: string;
  expiresAt: string;
  hrId: string;
  id: string;
  loginId: string | null;
  maxAttempts: number;
  usedAt: string | null;
};

export type SupportIdentityCodeVerdict =
  /** No code is waiting, or the one waiting is spent, too old or out of tries. Nothing is written. */
  | { status: "dead" }
  | { status: "ok" }
  /** A wrong code against a live row: the row's tries go up by one. */
  | { nextAttempts: number; status: "wrong" };

function sameHash(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The whole decision for one typed code, with no I/O. The person is told the same thing for every miss. */
export function evaluateSupportIdentityCode(input: { candidateHash: string; now: Date; row: SupportIdentityCodeRow | null }): SupportIdentityCodeVerdict {
  const { row } = input;
  if (!row || row.usedAt) return { status: "dead" };
  if (row.attempts >= row.maxAttempts) return { status: "dead" };
  const expires = Date.parse(row.expiresAt);
  if (!Number.isFinite(expires) || expires <= input.now.getTime()) return { status: "dead" };
  return sameHash(input.candidateHash, row.codeHash) ? { status: "ok" } : { nextAttempts: row.attempts + 1, status: "wrong" };
}

// ── The live side ──

function secret(): string {
  const value = process.env.PHOENIX_AUTH_SECRET?.trim();
  if (!value) throw new Error("PHOENIX_AUTH_SECRET is required to hash Phoenix Support identity codes.");
  return value;
}

/** True while `identifier` is under `limit` in the window. A limit that cannot be checked is a limit reached. */
async function under(scope: string, identifier: string, limit: number, windowMs: number): Promise<boolean> {
  try {
    await assertApiRateLimit({ identifier, limit, scope, windowMs });
    return true;
  } catch {
    return false;
  }
}

/** The HR ID of the one active employee record a typed HR ID or work address names, or null. */
async function resolveHrId(identifier: string): Promise<string | null> {
  const db = getSupabaseAdmin();
  if (identifier.includes("@")) {
    // An exact match on the WORK address only, whatever its casing. A personal address finds nobody.
    // The house rule for a typed term (search-filter.ts): wildcards are blanked, so the pattern is the address.
    const address = searchableTerm(identifier);
    if (!address || address.includes(" ")) return null;
    const { data, error } = await db.from("employees").select("hr_id,work_email").ilike("work_email", address).limit(20);
    if (error) throw error;
    // The database's pattern still reads "_" as "any one letter", and an underscore is an ordinary
    // letter of an address. So the rows are asked again here, letter for letter: only the address typed.
    const typed = address.toLowerCase();
    const rows = ((data ?? []) as Row[]).filter((row) => text(row.work_email)?.toLowerCase() === typed);
    return rows.length === 1 ? text(rows[0]!.hr_id) : null;
  }
  const keys = hrIdLookupKeys(identifier);
  if (keys.length === 0) return null;
  const { data, error } = await db.from("employees").select("hr_id").in("hr_id", keys).limit(2);
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  return rows.length === 1 ? text(rows[0]!.hr_id) : null;
}

async function workEmailOf(hrId: string): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin().from("employees").select("work_email").in("hr_id", hrIdLookupKeys(hrId)).limit(1);
  if (error) throw error;
  const address = text(((data ?? []) as Row[])[0]?.work_email);
  return address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ? address : null;
}

export type SupportIdentityCodeDeps = {
  /** Sends the code to the person's work address. True when the email was handed over. */
  sendEmail(input: { code: string; hrId: string; minutes: number; workEmail: string }): Promise<boolean>;
};

export type SupportIdentityCodes = {
  /** False when this Telegram has asked for as many codes as it may this hour. Never throws. */
  mayAsk(chatId: string): Promise<boolean>;
  /**
   * Emails a code when `identifier` names a person who may be served and has a work address. It returns
   * nothing on purpose: the caller has already answered, in the same words, whatever happens here.
   * The caller asks `mayAsk` first (desk.ts): this does not count the chat's asks itself.
   */
  request(chatId: string, identifier: string): Promise<void>;
  /** The person a live code was emailed for when `code` is that code; null for everything else. Never throws. */
  verify(chatId: string, code: string): Promise<{ hrId: string; loginId: string | null } | null>;
};

export function liveSupportIdentityCodes(deps: SupportIdentityCodeDeps): SupportIdentityCodes {
  return {
    mayAsk: (chatId) => under("support_bot_identity_code_chat", chatId, SUPPORT_IDENTITY_CODES_PER_CHAT_HOUR, HOUR_MS),

    async request(chatId, identifier) {
      try {
        // The key first: with no secret nothing is retired, read or saved.
        const key = secret();
        const db = getSupabaseAdmin();
        const now = new Date();
        // 🔒 The chat's earlier code dies FIRST and for EVERY ask, before anybody is looked up (the header
        // says why). Only the newest code of a chat can ever be used.
        const retired = await db.from(CODES).update({ used_at: now.toISOString() }).eq("chat_id", chatId).is("used_at", null);
        if (retired.error) throw retired.error;

        const hrId = await resolveHrId(identifier);
        // Active login, not a test account, employment not ended: the same test every served message passes.
        const person = hrId ? await loadSupportPerson(hrId) : null;
        if (!person) return;
        const workEmail = await workEmailOf(person.hrId);
        if (!workEmail) return;
        const accountKey = canonicalHrIdKey(person.hrId);
        if (!accountKey) return;
        if (!(await under("support_bot_identity_code_account", accountKey, SUPPORT_IDENTITY_CODES_PER_ACCOUNT_DAY, 24 * HOUR_MS))) return;

        // The login the code will bind is the one that made this person servable: active, and never a
        // test account's. A read that fails stops here — a code is never saved beside a guess.
        const account = await db.from("app_auth_users").select("login_id").in("hr_id", hrIdLookupKeys(person.hrId)).eq("is_active", true).eq("is_test_persona", false).limit(1);
        if (account.error) throw account.error;
        const code = generateSupportIdentityCode();
        const inserted = await db.from(CODES).insert({
          chat_id: chatId,
          code_hash: hashSupportIdentityCode({ chatId, code, hrId: person.hrId, secret: key }),
          expires_at: new Date(now.getTime() + SUPPORT_IDENTITY_CODE_MINUTES * 60_000).toISOString(),
          hr_id: hrIdForStorage(person.hrId) || person.hrId,
          login_id: text(((account.data ?? []) as Row[])[0]?.login_id),
          max_attempts: SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS,
        });
        if (inserted.error) throw inserted.error;
        const sent = await deps.sendEmail({ code, hrId: person.hrId, minutes: SUPPORT_IDENTITY_CODE_MINUTES, workEmail });
        if (!sent) logError("A Phoenix Support identity code was saved but its email was not handed over.", { labels: { event: "support_bot_identity_code_email_failed" } });
      } catch (error) {
        logError("A Phoenix Support identity code could not be prepared.", { error: supportLoggable(error), labels: { event: "support_bot_identity_code_failed" } });
      }
    },

    async verify(chatId, code) {
      try {
        if (!(await under("support_bot_identity_code_tries", chatId, SUPPORT_IDENTITY_TRIES_PER_CHAT_HOUR, HOUR_MS))) return null;
        const db = getSupabaseAdmin();
        const { data, error } = await db
          .from(CODES)
          .select("id,hr_id,login_id,code_hash,attempts,max_attempts,expires_at,used_at")
          .eq("chat_id", chatId)
          .is("used_at", null)
          .order("created_at", { ascending: false })
          .limit(1);
        if (error) throw error;
        const raw = ((data ?? []) as Row[])[0];
        const hrId = text(raw?.hr_id);
        const row: SupportIdentityCodeRow | null =
          raw && hrId
            ? {
                attempts: Number(raw.attempts ?? 0),
                codeHash: String(raw.code_hash ?? ""),
                expiresAt: String(raw.expires_at ?? ""),
                hrId,
                id: String(raw.id ?? ""),
                loginId: text(raw.login_id),
                maxAttempts: Number(raw.max_attempts ?? SUPPORT_IDENTITY_CODE_MAX_ATTEMPTS),
                usedAt: text(raw.used_at),
              }
            : null;
        const now = new Date();
        const candidateHash = row ? hashSupportIdentityCode({ chatId, code, hrId: row.hrId, secret: secret() }) : "";
        const verdict = evaluateSupportIdentityCode({ candidateHash, now, row });
        if (!row || verdict.status === "dead") return null;
        if (verdict.status === "wrong") {
          // Read, then written: two wrong tries landing in the same instant can count as one. The ten
          // tries an hour above are counted in one statement by the database, so a code is still capped.
          const bumped = await db.from(CODES).update({ attempts: verdict.nextAttempts }).eq("id", row.id);
          if (bumped.error) throw bumped.error;
          return null;
        }
        // ONE STATEMENT spends the code: of two Telegram retries carrying the same digits, one wins.
        const spent = await db.from(CODES).update({ used_at: now.toISOString() }).eq("id", row.id).is("used_at", null).select("id");
        if (spent.error) throw spent.error;
        if (((spent.data ?? []) as Row[]).length !== 1) return null;
        return { hrId: row.hrId, loginId: row.loginId };
      } catch (error) {
        logError("A Phoenix Support identity code could not be checked.", { error: supportLoggable(error), labels: { event: "support_bot_identity_code_check_failed" } });
        return null;
      }
    },
  };
}
