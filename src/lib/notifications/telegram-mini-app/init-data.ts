/**
 * Telegram Mini App — who opened it (15 Dec 2026).
 *
 * When Telegram opens a Mini App it hands the page `initData`: a query string carrying the Telegram user
 * and an `auth_date`, signed with a key only Telegram and this bot's token can make. This file checks that
 * signature the way Telegram documents it ("Validating data received via the Mini App"):
 *
 *   secret_key = HMAC_SHA256(key = "WebAppData", message = <bot token>)
 *   hash       = hex(HMAC_SHA256(key = secret_key, message = data_check_string))
 *
 * where data_check_string is every field but `hash`, as `key=value`, sorted by key and joined with "\n".
 *
 * THE RULES.
 * 1. The signature is compared in constant time, and a string without one is refused, never trusted.
 * 2. It is fresh for MINI_APP_MAX_AGE_SECONDS. Telegram signs `auth_date` once, when the person opens the
 *    app, so an older one means the app was left open (or the string was copied): close and reopen.
 *    An `auth_date` in the future beyond a minute of clock drift is refused as well.
 * 3. The answer is the Telegram USER id only. Who that is in Phoenix is decided elsewhere, from the
 *    connected private chat (a private chat's id IS the user's id), never from a name in the string.
 *
 * Pure: no database, no environment. The bot token is passed in.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** An hour: long enough to read and decide a handful of requests, short enough that a copied string dies. */
export const MINI_APP_MAX_AGE_SECONDS = 60 * 60;
/** Clock drift allowed between Telegram and this server. */
const FUTURE_SKEW_SECONDS = 60;
/** Telegram's initData is a few hundred bytes; anything this large is not one. */
const MAX_INIT_DATA_LENGTH = 4096;

export type MiniAppInitDataResult =
  | { ok: true; telegramUserId: string; authDate: number }
  | { ok: false; reason: "missing" | "malformed" | "bad_signature" | "expired" | "no_user" | "no_bot" };

/** The signature Telegram would put on these fields. Exported for the tests, which sign their own fixtures. */
export function signMiniAppFields(fields: ReadonlyArray<[string, string]>, botToken: string): string {
  const dataCheckString = fields
    .filter(([key]) => key !== "hash")
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  return createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
}

function sameHex(left: string, right: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(left) || !/^[0-9a-f]{64}$/.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

/** Checks Telegram's signature and age; answers the Telegram user id, or why it was refused. */
export function verifyMiniAppInitData(
  initData: unknown,
  botToken: string | null | undefined,
  nowMs: number,
): MiniAppInitDataResult {
  const token = String(botToken ?? "").trim();
  if (!token) return { ok: false, reason: "no_bot" };
  const raw = typeof initData === "string" ? initData.trim() : "";
  if (!raw) return { ok: false, reason: "missing" };
  if (raw.length > MAX_INIT_DATA_LENGTH) return { ok: false, reason: "malformed" };

  let fields: Array<[string, string]>;
  try {
    fields = [...new URLSearchParams(raw).entries()];
  } catch {
    return { ok: false, reason: "malformed" };
  }
  // A repeated key would let two values stand behind one signature; Telegram never repeats one.
  const keys = fields.map(([key]) => key);
  if (new Set(keys).size !== keys.length) return { ok: false, reason: "malformed" };
  const hash = fields.find(([key]) => key === "hash")?.[1] ?? "";
  if (!hash) return { ok: false, reason: "malformed" };
  if (!sameHex(hash.toLowerCase(), signMiniAppFields(fields, token))) return { ok: false, reason: "bad_signature" };

  const authDate = Number(fields.find(([key]) => key === "auth_date")?.[1]);
  const nowSeconds = Math.floor(nowMs / 1000);
  if (!Number.isInteger(authDate) || authDate <= 0) return { ok: false, reason: "malformed" };
  if (authDate > nowSeconds + FUTURE_SKEW_SECONDS || nowSeconds - authDate > MINI_APP_MAX_AGE_SECONDS) {
    return { ok: false, reason: "expired" };
  }

  let userId = "";
  try {
    const user = JSON.parse(fields.find(([key]) => key === "user")?.[1] ?? "null") as { id?: unknown } | null;
    const id = user?.id;
    if ((typeof id === "number" && Number.isSafeInteger(id) && id > 0) || (typeof id === "string" && /^[1-9]\d{0,19}$/.test(id))) {
      userId = String(id);
    }
  } catch {
    userId = "";
  }
  if (!userId) return { ok: false, reason: "no_user" };
  return { authDate, ok: true, telegramUserId: userId };
}

/** What the person reads for each refusal. Never says which check failed beyond what helps them. */
export function miniAppRefusalMessage(reason: Exclude<MiniAppInitDataResult, { ok: true }>["reason"]): string {
  switch (reason) {
    case "expired":
      return "This window has been open too long. Close it and press Requests again in your chat with the Phoenix bot.";
    case "no_bot":
      return "Phoenix's Telegram bot is not set up on this server.";
    default:
      return "Open this from the Requests button in your chat with the Phoenix bot.";
  }
}
