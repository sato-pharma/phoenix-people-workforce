// Phoenix Support — the support bot's OWN door to Telegram.
//
// A second bot, deliberately apart from the notification bot (owner, 5 Dec 2026: "I want a separate Telegram
// channel rather than the notification channel. The current channel is for notifying. I want a separate one to
// be the Phoenix support."). Nothing here imports src/lib/notifications/telegram.ts, and that file is not
// edited: the notification bot keeps its token, its webhook and its sender exactly as they were
// (tests/support-bot-webhook.test.ts pins both halves).
//
// What this bot's sender has that the notification one does not: tap-to-answer buttons (callback_data), the
// answer to a tap, and reading a voice note's bytes.
//
// The key: TELEGRAM_SUPPORT_BOT_TOKEN, from BotFather, set in Railway by the owner. The webhook's secret is its
// own value too: TELEGRAM_SUPPORT_WEBHOOK_SECRET when set, otherwise a hash of NOTIFICATION_WEBHOOK_SECRET under
// this bot's own label, so the two bots never share one secret token and the owner adds only the bot key.
// Never log a token, a chat id or a username from here.

import crypto from "crypto";

const TELEGRAM_API = "https://api.telegram.org";
const SUPPORT_WEBHOOK_PATH = "/api/integrations/telegram-support/webhook";
/** Telegram's hard limits. */
export const TELEGRAM_TEXT_LIMIT = 4096;
export const TELEGRAM_CALLBACK_DATA_LIMIT = 64;
const BUTTON_LABEL_LIMIT = 64;
/** A voice note longer than this is not fetched; the person is asked to type or send a shorter one. */
export const SUPPORT_VOICE_MAX_BYTES = 5 * 1024 * 1024;

export type SupportBotButton =
  /** A tap that comes back to the webhook as a callback. `data` is at most 64 bytes. */
  | { data: string; kind: "tap"; label: string }
  /** A link the person's phone opens. */
  | { kind: "link"; label: string; url: string };

export type SupportBotSendInput = {
  /** Rows of buttons, top to bottom. */
  buttons?: SupportBotButton[][] | null;
  chatId: string;
  text: string;
};

export type SupportBotSendResult = { messageId: string | null; ok: true } | { error: string; ok: false };

type FetchLike = typeof fetch;
export type SupportBotApiDeps = { fetchImpl?: FetchLike };

type TelegramApiResult<T> = { ok: true; result: T } | { error: string; ok: false; status?: number };

export function supportBotToken(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.TELEGRAM_SUPPORT_BOT_TOKEN?.trim() || null;
}

/**
 * The secret token Telegram sends back on every update for THIS bot. Its own variable when set; otherwise derived
 * from the notification webhook secret under this bot's label, which is always a different value from the one the
 * notification bot registers. Null when neither exists — and then the webhook refuses everything.
 */
export function supportBotWebhookSecretToken(env: NodeJS.ProcessEnv = process.env): string | null {
  const own = env.TELEGRAM_SUPPORT_WEBHOOK_SECRET?.trim();
  if (own) {
    // Telegram accepts only [A-Za-z0-9_-], 1-256 characters.
    return /^[A-Za-z0-9_-]{1,256}$/.test(own) ? own : crypto.createHash("sha256").update(own).digest("hex");
  }
  const shared = env.NOTIFICATION_WEBHOOK_SECRET?.trim();
  if (!shared) return null;
  return crypto.createHash("sha256").update(`phoenix-support-bot-webhook:${shared}`).digest("hex");
}

function appUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.PHOENIX_APP_URL || env.NOTIFICATION_DASHBOARD_URL || env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/+$/, "");
}

export function supportBotExpectedWebhookUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const base = appUrl(env);
  return base ? `${base}${SUPPORT_WEBHOOK_PATH}` : null;
}

/** An absolute Phoenix address for a link button, or null when the app's own address is not configured. */
export function supportBotPhoenixUrl(path: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const base = appUrl(env);
  if (!base) return null;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function timeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number.parseInt(env.TELEGRAM_SEND_TIMEOUT_MS ?? "8000", 10);
  return Number.isFinite(value) && value > 0 ? value : 8000;
}

/** Telegram's own error text with any bot token cut out of it. */
export function cleanSupportBotError(value: unknown): string | null {
  return (
    String(value ?? "")
      .replace(/[<>]/g, "")
      .replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot[redacted]")
      .trim()
      .slice(0, 160) || null
  );
}

async function callSupportBot<T = unknown>(method: string, body?: Record<string, unknown>, deps: SupportBotApiDeps = {}): Promise<TelegramApiResult<T>> {
  const token = supportBotToken();
  if (!token) return { error: "The Phoenix Support bot key is not set on this server.", ok: false };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs());
  try {
    const response = await fetchImpl(`${TELEGRAM_API}/bot${token}/${method}`, {
      body: body ? JSON.stringify(body) : undefined,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      method: "POST",
      signal: controller.signal,
    });
    // The body is read inside the timer's scope: a stalled body must not outlive the deadline.
    const payload = (await response.json().catch(() => null)) as { description?: string; ok?: boolean; result?: T } | null;
    if (!response.ok || payload?.ok === false) {
      return { error: cleanSupportBotError(payload?.description) ?? `Telegram ${method} failed with ${response.status}.`, ok: false, status: response.status };
    }
    return { ok: true, result: payload?.result as T };
  } catch (error) {
    const timedOut = controller.signal.aborted || (error instanceof Error && error.name === "AbortError");
    return { error: timedOut ? `Telegram ${method} timed out.` : `Telegram ${method} is unavailable.`, ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function cleanLabel(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, BUTTON_LABEL_LIMIT);
}

/** Byte length, because Telegram counts callback_data in bytes and an Arabic letter is two. */
function byteLength(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

/**
 * The inline keyboard Telegram is sent. A tap whose data is over 64 bytes, and a link that is not https, are
 * dropped rather than sent broken; an empty row is dropped with them.
 */
export function supportBotKeyboard(buttons: SupportBotButton[][] | null | undefined): Array<Array<Record<string, string>>> | null {
  const rows = (buttons ?? [])
    .map((row) =>
      row.flatMap((button): Array<Record<string, string>> => {
        const text = cleanLabel(button.label);
        if (!text) return [];
        if (button.kind === "tap") {
          return button.data && byteLength(button.data) <= TELEGRAM_CALLBACK_DATA_LIMIT ? [{ callback_data: button.data, text }] : [];
        }
        return /^https:\/\//i.test(button.url) ? [{ text, url: button.url }] : [];
      }),
    )
    .filter((row) => row.length > 0);
  return rows.length > 0 ? rows : null;
}

/** Plain text only — no parse mode — so nothing a person typed can turn into markup in a reply that quotes it. */
export function supportBotText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim().slice(0, TELEGRAM_TEXT_LIMIT);
}

export async function sendSupportBotMessage(input: SupportBotSendInput, deps: SupportBotApiDeps = {}): Promise<SupportBotSendResult> {
  const text = supportBotText(input.text);
  if (!input.chatId.trim()) return { error: "No chat to send to.", ok: false };
  if (!text) return { error: "Nothing to send.", ok: false };
  const keyboard = supportBotKeyboard(input.buttons);
  const result = await callSupportBot<{ message_id?: number | string }>(
    "sendMessage",
    {
      chat_id: input.chatId,
      disable_web_page_preview: true,
      ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
      text,
    },
    deps,
  );
  if (!result.ok) return { error: result.error, ok: false };
  const id = result.result?.message_id;
  return { messageId: id === undefined || id === null ? null : String(id), ok: true };
}

/** Stops the spinner on a tapped button. Best effort: a tap is already recorded before this is called. */
export async function answerSupportBotTap(callbackQueryId: string, deps: SupportBotApiDeps = {}): Promise<void> {
  if (!callbackQueryId) return;
  await callSupportBot("answerCallbackQuery", { callback_query_id: callbackQueryId }, deps);
}

/** "typing" under the bot's name while an answer is being worked out, so the chat is never silent. */
export async function sendSupportBotTyping(chatId: string, deps: SupportBotApiDeps = {}): Promise<void> {
  if (!chatId) return;
  await callSupportBot("sendChatAction", { action: "typing", chat_id: chatId }, deps);
}

export type SupportBotFile = { bytes: Buffer; ok: true } | { ok: false; reason: "too_large" | "unavailable" };

/**
 * A voice note's or a picture's bytes. Telegram names the file first (getFile), then serves it from its file
 * address. `maxBytes` is the caller's own ceiling; a file past it is never fetched.
 */
export async function downloadSupportBotFile(fileId: string, deps: SupportBotApiDeps = {}, maxBytes: number = SUPPORT_VOICE_MAX_BYTES): Promise<SupportBotFile> {
  const token = supportBotToken();
  if (!token || !fileId) return { ok: false, reason: "unavailable" };
  const named = await callSupportBot<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId }, deps);
  if (!named.ok || !named.result?.file_path) return { ok: false, reason: "unavailable" };
  if (typeof named.result.file_size === "number" && named.result.file_size > maxBytes) return { ok: false, reason: "too_large" };
  const fetchImpl = deps.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs(), 15_000));
  try {
    const response = await fetchImpl(`${TELEGRAM_API}/file/bot${token}/${named.result.file_path}`, { signal: controller.signal });
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) return { ok: false, reason: "too_large" };
    return { bytes, ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

// ── The bot's own name, and the one-tap link ──

let cachedUsername: { at: number; value: string } | null = null;
const USERNAME_CACHE_MS = 5 * 60 * 1000;

/** For tests: forget the cached bot name. */
export function resetSupportBotUsernameCache(): void {
  cachedUsername = null;
}

/**
 * The bot's live @username, asked from Telegram with the key itself (cached five minutes). Null when Telegram
 * cannot be reached: a help link is a credential, and pointing it at a guessed bot is worse than saying
 * "try again in a moment".
 */
export async function resolveSupportBotUsername(deps: SupportBotApiDeps = {}): Promise<string | null> {
  const now = Date.now();
  if (cachedUsername && now - cachedUsername.at < USERNAME_CACHE_MS) return cachedUsername.value;
  const me = await callSupportBot<{ username?: string }>("getMe", undefined, deps);
  const username = me.ok ? me.result?.username?.replace(/^@/, "") ?? null : null;
  if (username) cachedUsername = { at: now, value: username };
  return username;
}

/** `https://t.me/<bot>?start=<token>` — Telegram allows up to 64 of [A-Za-z0-9_-] after start=. */
export async function buildSupportBotDeepLink(token: string, deps: SupportBotApiDeps = {}): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(token)) return null;
  const username = await resolveSupportBotUsername(deps);
  return username ? `https://t.me/${encodeURIComponent(username)}?start=${token}` : null;
}

// ── Connecting the bot to Phoenix (the owner's one button) ──

export type SupportBotWebhookStatus = {
  checked: boolean;
  configuredUrl: string | null;
  error: string | null;
  expectedUrl: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  pendingUpdateCount: number | null;
  urlMatchesExpected: boolean | null;
};

export async function getSupportBotWebhookStatus(deps: SupportBotApiDeps = {}): Promise<SupportBotWebhookStatus> {
  const expectedUrl = supportBotExpectedWebhookUrl();
  const blank = { configuredUrl: null, expectedUrl, lastErrorAt: null, lastErrorMessage: null, pendingUpdateCount: null, urlMatchesExpected: null };
  if (!supportBotToken()) return { ...blank, checked: false, error: "The Phoenix Support bot key is not set on this server." };
  const info = await callSupportBot<{ last_error_date?: number; last_error_message?: string; pending_update_count?: number; url?: string }>(
    "getWebhookInfo",
    undefined,
    deps,
  );
  if (!info.ok) return { ...blank, checked: info.status !== undefined, error: info.error };
  const configuredUrl = String(info.result?.url ?? "").trim() || null;
  const lastErrorDate = info.result?.last_error_date;
  return {
    checked: true,
    configuredUrl,
    error: null,
    expectedUrl,
    lastErrorAt: typeof lastErrorDate === "number" ? new Date(lastErrorDate * 1000).toISOString() : null,
    lastErrorMessage: cleanSupportBotError(info.result?.last_error_message),
    pendingUpdateCount: typeof info.result?.pending_update_count === "number" ? info.result.pending_update_count : null,
    urlMatchesExpected: configuredUrl && expectedUrl ? configuredUrl === expectedUrl : null,
  };
}

export type SupportBotProvisionStep = { detail: string; ok: boolean; step: string };
export type SupportBotProvisionReport = { botUsername: string | null; ok: boolean; steps: SupportBotProvisionStep[]; webhook: SupportBotWebhookStatus };

/** The menu a person sees beside the message box. The words after each command are the owner's to reword later. */
export const SUPPORT_BOT_COMMANDS = [
  { command: "new", description: "New issue" },
  { command: "tickets", description: "My tickets" },
  { command: "omar", description: "Talk to Omar" },
  { command: "privacy", description: "Privacy" },
] as const;

/**
 * Points the bot at this deployment, secret-protected, and publishes its menu and description. Safe to run again.
 * Creating the bot and its photo are BotFather's and the owner's; no API does either.
 */
export async function provisionSupportBot(deps: SupportBotApiDeps = {}): Promise<SupportBotProvisionReport> {
  const steps: SupportBotProvisionStep[] = [];
  resetSupportBotUsernameCache();
  const username = await resolveSupportBotUsername(deps);
  steps.push({ detail: username ? `The bot @${username} answers.` : "Telegram did not accept the bot key.", ok: Boolean(username), step: "Check the bot key" });
  if (!username) return { botUsername: null, ok: false, steps, webhook: await getSupportBotWebhookStatus(deps) };

  const expectedUrl = supportBotExpectedWebhookUrl();
  const secret = supportBotWebhookSecretToken();
  if (!expectedUrl || !secret) {
    steps.push({
      detail: !expectedUrl ? "Phoenix's own address is not set on this server, so the bot cannot be pointed at it." : "No webhook secret is set on this server, so the bot is not connected: an unprotected webhook is never registered.",
      ok: false,
      step: "Point the bot at Phoenix",
    });
    return { botUsername: username, ok: false, steps, webhook: await getSupportBotWebhookStatus(deps) };
  }

  const setWebhook = await callSupportBot(
    "setWebhook",
    {
      // A typed or spoken message, and a tapped button. Nothing else is asked for.
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
      max_connections: 20,
      secret_token: secret,
      url: expectedUrl,
    },
    deps,
  );
  steps.push({ detail: setWebhook.ok ? "The bot now sends every message to Phoenix, protected by its secret." : setWebhook.error, ok: setWebhook.ok, step: "Point the bot at Phoenix" });

  const setCommands = await callSupportBot("setMyCommands", { commands: SUPPORT_BOT_COMMANDS }, deps);
  steps.push({ detail: setCommands.ok ? "The menu is published." : setCommands.error, ok: setCommands.ok, step: "Publish the menu" });

  const setShort = await callSupportBot("setMyShortDescription", { short_description: "Sato Pharma's official Phoenix support desk." }, deps);
  const setDescription = await callSupportBot(
    "setMyDescription",
    {
      description:
        "Phoenix Support is Sato Pharma's official help desk for Phoenix Workforce. Write your problem in Arabic or English, or send a voice note, and you will be helped step by step. Press START to begin.",
    },
    deps,
  );
  const profileOk = setShort.ok && setDescription.ok;
  steps.push({
    detail: profileOk ? "The description is published." : [setShort.ok ? null : setShort.error, setDescription.ok ? null : setDescription.error].filter(Boolean).join(" "),
    ok: profileOk,
    step: "Publish the description",
  });

  const webhook = await getSupportBotWebhookStatus(deps);
  return { botUsername: username, ok: setWebhook.ok && webhook.urlMatchesExpected === true, steps, webhook };
}
