import crypto from "crypto";

import { oneTapButtonRow, type InlineButton, type OneTapSendTarget } from "@/lib/notifications/telegram-one-tap/token";

export type TelegramSendInput = {
  actionUrl?: string | null;
  buttons?: Array<{ label: string; url: string }> | null;
  chatId: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  /** Keep the message's paragraph breaks instead of running it into one block. */
  keepParagraphs?: boolean;
  message: string;
  /**
   * Telegram one-tap approvals (14 Dec 2026): the request this recipient decides. Adds an Approve /
   * Reject row signed for him above the link buttons. Only the DECIDER's copy carries it — never a
   * generic or payroll notice (the engine drops it there).
   */
  oneTap?: OneTapSendTarget | null;
  title: string;
};

export type TelegramSendResult =
  | { providerMessageId?: string; skipped?: false }
  | { reason: string; skipped: true };

export type TelegramEnvironmentStatus = {
  notificationWebhookSecret: boolean;
  phoenixAppUrl: boolean;
  telegramBotToken: boolean;
  telegramBotUsername: boolean;
};

export type TelegramWebhookStatus = {
  checked: boolean;
  configuredUrl: string | null;
  error: string | null;
  expectedUrl: string | null;
  /** The status Telegram answered a failed read with. A dead key and Telegram's own fault are not the same news. */
  httpStatus?: number;
  lastErrorAt: string | null;
  lastErrorMessage: string | null;
  pendingUpdateCount: number | null;
  urlMatchesExpected: boolean | null;
};

export function telegramBotToken() {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

function telegramTimeoutMs() {
  const value = Number.parseInt(process.env.TELEGRAM_SEND_TIMEOUT_MS ?? "8000", 10);
  return Number.isFinite(value) && value > 0 ? value : 8000;
}

export function telegramBotUsername() {
  return process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "") || null;
}

function telegramWebhookSecret() {
  return process.env.NOTIFICATION_WEBHOOK_SECRET?.trim() || null;
}

// Telegram's setWebhook `secret_token` accepts ONLY [A-Za-z0-9_-], 1-256 chars. A raw
// NOTIFICATION_WEBHOOK_SECRET that contains other characters (e.g. base64 "+/=") makes
// setWebhook fail ("secret token contains unallowed characters"), so the webhook never
// registers and every inbound update fails signature validation (HTTP 403). Derive a
// stable, always-compliant token: pass the secret through untouched when it already
// complies (backward compatible), else use its SHA-256 hex (64 chars, guaranteed valid).
// Both setWebhook and the inbound validator MUST use this same helper so the registered
// token and the expected token match.
export function telegramWebhookSecretToken() {
  const raw = telegramWebhookSecret();
  if (!raw) return null;
  if (/^[A-Za-z0-9_-]{1,256}$/.test(raw)) return raw;
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/**
 * How long a Telegram connect link stays usable, for BOTH ways of issuing one.
 *
 * ONE WINDOW, DELIBERATELY. The two paths used to disagree: the emailed invitation lasted 48 hours,
 * and the link the employee generates for himself in the portal lasted 15 MINUTES. The short one
 * was measured against reality on 2026-09-09 and it fails: every pending row in production — eight
 * of them, going back to June, against two people ever connected — expired UNUSED, and every one
 * carried the 15-minute stamp. Nobody abandoned the flow; the credential died while they were
 * looking for it.
 *
 * Fifteen minutes assumes the link is used where it is shown. It is not: the employee sees it on a
 * desktop and has to reach Telegram on his phone, which means installing the app, signing up, or
 * simply finding the message he sent himself. The email path's own comment already says people
 * "may open the invitation hours later" — that is just as true of the portal link.
 *
 * The exposure is no worse than the email path's, and is arguably smaller: this link never leaves
 * the authenticated session it was created in, it is single-use, the webhook nulls the hash on
 * first use, and a post-link security alert makes a hijack detectable.
 */
export const TELEGRAM_CONNECT_TOKEN_TTL_MINUTES = 48 * 60;

export function hashTelegramToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function appUrl() {
  return (
    process.env.PHOENIX_APP_URL ||
    process.env.NOTIFICATION_DASHBOARD_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ""
  ).trim().replace(/\/+$/, "");
}

export function telegramEnvironmentStatus(): TelegramEnvironmentStatus {
  return {
    notificationWebhookSecret: Boolean(telegramWebhookSecret()),
    phoenixAppUrl: Boolean(appUrl()),
    telegramBotToken: Boolean(telegramBotToken()),
    telegramBotUsername: Boolean(telegramBotUsername()),
  };
}

function expectedTelegramWebhookUrl() {
  const base = appUrl();
  return base ? `${base}/api/integrations/telegram/webhook` : null;
}

function cleanWebhookError(value: unknown) {
  return String(value ?? "")
    .replace(/[<>]/g, "")
    .replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot[redacted]")
    .trim()
    .slice(0, 160) || null;
}

export async function getTelegramWebhookStatus(): Promise<TelegramWebhookStatus> {
  const expectedUrl = expectedTelegramWebhookUrl();
  const token = telegramBotToken();
  if (!token) {
    return {
      checked: false,
      configuredUrl: null,
      error: "TELEGRAM_BOT_TOKEN is missing.",
      expectedUrl,
      lastErrorAt: null,
      lastErrorMessage: null,
      pendingUpdateCount: null,
      urlMatchesExpected: null,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), telegramTimeoutMs());
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      method: "POST",
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => null) as {
      description?: string;
      ok?: boolean;
      result?: {
        last_error_date?: number;
        last_error_message?: string;
        pending_update_count?: number;
        url?: string;
      };
    } | null;
    if (!response.ok || payload?.ok === false) {
      return {
        checked: true,
        configuredUrl: null,
        error: cleanWebhookError(payload?.description) ?? `Telegram webhook status failed with ${response.status}.`,
        expectedUrl,
        httpStatus: response.status,
        lastErrorAt: null,
        lastErrorMessage: null,
        pendingUpdateCount: null,
        urlMatchesExpected: null,
      };
    }

    const configuredUrl = String(payload?.result?.url ?? "").trim() || null;
    const lastErrorDate = payload?.result?.last_error_date;
    return {
      checked: true,
      configuredUrl,
      error: null,
      expectedUrl,
      lastErrorAt: typeof lastErrorDate === "number" ? new Date(lastErrorDate * 1000).toISOString() : null,
      lastErrorMessage: cleanWebhookError(payload?.result?.last_error_message),
      pendingUpdateCount: typeof payload?.result?.pending_update_count === "number" ? payload.result.pending_update_count : null,
      urlMatchesExpected: configuredUrl && expectedUrl ? configuredUrl === expectedUrl : null,
    };
  } catch (error) {
    return {
      checked: false,
      configuredUrl: null,
      error: error instanceof Error && error.name === "AbortError" ? "Telegram webhook status timed out." : "Telegram webhook status unavailable.",
      expectedUrl,
      lastErrorAt: null,
      lastErrorMessage: null,
      pendingUpdateCount: null,
      urlMatchesExpected: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function phoenixActionUrl(path: string | null | undefined) {
  const value = String(path ?? "").trim();
  if (!value) return appUrl() || "";
  if (/^https?:\/\//i.test(value)) return value;
  const base = appUrl();
  return base ? `${base}${value.startsWith("/") ? value : `/${value}`}` : value;
}

function appOrigin() {
  const base = appUrl();
  if (!base) return null;
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

function isPhoenixTelegramButtonUrl(value: string | null | undefined) {
  const url = String(value ?? "").trim();
  if (!url) return false;
  // Relative Phoenix paths are only safe to accept if we have an app URL to build an
  // absolute link from — otherwise phoenixActionUrl() would emit a bare broken relative
  // link in the Telegram button. Disallow the relative path when the app URL is unset.
  if (url.startsWith("/") && !url.startsWith("//")) return Boolean(appUrl());
  if (!/^https?:\/\//i.test(url)) return false;
  const origin = appOrigin();
  if (!origin) return false;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

/**
 * Telegram takes 4,096 characters in one message, sent here as plain text (no parse_mode). The title
 * and the message together stay under that. Until 23 Dec 2026 both were cut at 900 and every `<` and
 * `>` was deleted, so "achievement < 80%" arrived as "achievement  80%" and a long notice stopped in
 * the middle of a word; plain text needs neither.
 */
const TELEGRAM_TITLE_MAX = 900;
export const TELEGRAM_MESSAGE_MAX = 3000;

function cleanTelegramText(value: string, max: number) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Each paragraph cleaned as one line, the blank line between paragraphs kept. */
function cleanTelegramParagraphs(value: string, max: number) {
  return value
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n")
    .slice(0, max);
}

/**
 * The text a Telegram notification sends: the title, a blank line, then the message. The message is
 * one block, unless `keepParagraphs` asks for its paragraph breaks to stay.
 */
export function telegramNotificationText(input: Pick<TelegramSendInput, "keepParagraphs" | "message" | "title">): string {
  return [
    cleanTelegramText(input.title, TELEGRAM_TITLE_MAX),
    input.keepParagraphs ? cleanTelegramParagraphs(input.message, TELEGRAM_MESSAGE_MAX) : cleanTelegramText(input.message, TELEGRAM_MESSAGE_MAX),
  ]
    .filter(Boolean)
    .join("\n\n");
}

function cleanButtonLabel(value: string | null | undefined) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, 64);
}

function buildTelegramButtons(input: TelegramSendInput) {
  const rawButtons = (input.buttons ?? [])
    .map((button) => ({
      label: cleanButtonLabel(button.label),
      url: String(button.url ?? "").trim(),
    }))
    .filter((button) => button.label || button.url);

  const buttons = rawButtons.length > 0
    ? rawButtons
    : [{
        label: cleanButtonLabel(input.ctaLabel) || "Open in Phoenix",
        url: String(input.ctaUrl ?? input.actionUrl ?? "").trim(),
      }];

  const safeButtons = buttons
    .filter((button) => isPhoenixTelegramButtonUrl(button.url))
    .slice(0, 3)
    .map((button) => ({
      text: button.label || "Open in Phoenix",
      url: phoenixActionUrl(button.url),
    }));

  if (rawButtons.length > 0 && safeButtons.length === 0) return { error: "Telegram action button URL is missing." };
  if (input.ctaLabel && safeButtons.length === 0) return { error: "Telegram CTA URL is missing." };
  return { buttons: safeButtons };
}

type TelegramApiResult<T> = { ok: true; result: T } | { error: string; ok: false };

// Generic Telegram Bot API caller used by the provisioning helpers. Send/webhook
// status keep their own bespoke logic above; this one centralises the boilerplate
// for the one-time setup calls (getMe, setWebhook, setMyCommands, …).
async function callTelegram<T = unknown>(method: string, body?: Record<string, unknown>): Promise<TelegramApiResult<T>> {
  const token = telegramBotToken();
  if (!token) return { error: "TELEGRAM_BOT_TOKEN is missing.", ok: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), telegramTimeoutMs());
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      body: body ? JSON.stringify(body) : undefined,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      method: "POST",
      signal: controller.signal,
    });
    const payload = (await response.json().catch(() => null)) as { description?: string; ok?: boolean; result?: T } | null;
    if (!response.ok || payload?.ok === false) {
      return { error: cleanWebhookError(payload?.description) ?? `Telegram ${method} failed with ${response.status}.`, ok: false };
    }
    return { ok: true, result: payload?.result as T };
  } catch (error) {
    return {
      error: error instanceof Error && error.name === "AbortError" ? `Telegram ${method} timed out.` : `Telegram ${method} unavailable.`,
      ok: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}

type TelegramBotIdentity = {
  canJoinGroups: boolean | null;
  firstName: string | null;
  id: number | null;
  username: string | null;
};

async function getTelegramBotIdentity(): Promise<{ error: string | null; identity: TelegramBotIdentity | null; ok: boolean }> {
  const result = await callTelegram<{ can_join_groups?: boolean; first_name?: string; id?: number; username?: string }>("getMe");
  if (!result.ok) return { error: result.error, identity: null, ok: false };
  return {
    error: null,
    identity: {
      canJoinGroups: result.result?.can_join_groups ?? null,
      firstName: result.result?.first_name ?? null,
      id: result.result?.id ?? null,
      username: result.result?.username ?? null,
    },
    ok: true,
  };
}

let cachedBotUsername: { at: number; value: string } | null = null;
const BOT_USERNAME_CACHE_MS = 5 * 60 * 1000;

// The connect link's bot is defined by the TOKEN, not the env username. We resolve
// the live username from getMe (cached ~5 min) so connect deep links always point at
// the bot that actually owns the token and the configured webhook — they can never
// drift to a stale/old bot if TELEGRAM_BOT_USERNAME is wrong.
//
// IMPORTANT: when getMe is unavailable we return null rather than falling back to the
// env username. A connect link is a credential; pointing it at a possibly-stale env
// bot is worse than failing loudly ("bot temporarily unreachable, try again"). The env
// value is only a labelled *display* fallback elsewhere (provisioning report, pilot
// health), never a source of truth for generated connect links.
export async function resolveTelegramBotUsername(): Promise<string | null> {
  const now = Date.now();
  if (cachedBotUsername && now - cachedBotUsername.at < BOT_USERNAME_CACHE_MS) {
    return cachedBotUsername.value;
  }
  const identity = await getTelegramBotIdentity();
  const liveUsername = identity.ok ? identity.identity?.username?.replace(/^@/, "") ?? null : null;
  if (liveUsername) {
    cachedBotUsername = { at: now, value: liveUsername };
    return liveUsername;
  }
  return null;
}

export async function buildTelegramDeepLinkFromToken(token: string): Promise<string | null> {
  const username = await resolveTelegramBotUsername();
  if (!username) return null;
  return `https://t.me/${encodeURIComponent(username)}?start=${encodeURIComponent(token)}`;
}

type TelegramProvisionStep = { detail: string; ok: boolean; step: string };

export type TelegramProvisionReport = {
  botUsername: string | null;
  ok: boolean;
  secretConfigured: boolean;
  steps: TelegramProvisionStep[];
  webhook: TelegramWebhookStatus;
};

// One-shot provisioning of the Telegram bot as Phoenix's notification channel:
// validate the token, point the webhook at this deployment (secret-protected),
// register the /start command, and publish a polished bot profile. Everything is
// idempotent and safe to re-run; BotFather bot *creation* is the only step that
// cannot be automated through the API.
export async function provisionTelegramBot(input?: { dropPendingUpdates?: boolean }): Promise<TelegramProvisionReport> {
  const steps: TelegramProvisionStep[] = [];
  const secret = telegramWebhookSecret();
  const expectedUrl = expectedTelegramWebhookUrl();

  const identity = await getTelegramBotIdentity();
  steps.push({
    detail: identity.ok ? `Bot @${identity.identity?.username ?? "unknown"} is reachable.` : identity.error ?? "Bot token is invalid.",
    ok: identity.ok,
    step: "Validate bot token",
  });
  if (!identity.ok) {
    return { botUsername: telegramBotUsername(), ok: false, secretConfigured: Boolean(secret), steps, webhook: await getTelegramWebhookStatus() };
  }
  const botUsername = identity.identity?.username ?? telegramBotUsername();

  if (!expectedUrl) {
    steps.push({ detail: "PHOENIX_APP_URL / NEXT_PUBLIC_APP_URL is missing; cannot set the webhook.", ok: false, step: "Resolve webhook URL" });
    return { botUsername, ok: false, secretConfigured: Boolean(secret), steps, webhook: await getTelegramWebhookStatus() };
  }
  steps.push({ detail: expectedUrl, ok: true, step: "Resolve webhook URL" });

  const setWebhook = await callTelegram("setWebhook", {
    // Match the webhook handler: message + edited_message for connect links and reason replies,
    // callback_query for the one-tap Approve / Reject buttons.
    allowed_updates: TELEGRAM_ALLOWED_UPDATES,
    drop_pending_updates: input?.dropPendingUpdates ?? true,
    max_connections: 40,
    // Empty string explicitly CLEARS a previously-set secret on Telegram's side when
    // NOTIFICATION_WEBHOOK_SECRET is removed (passing undefined would leave it stale).
    // Use the sanitized token (telegramWebhookSecretToken) so a secret containing
    // Telegram-disallowed characters still registers instead of failing setWebhook.
    secret_token: telegramWebhookSecretToken() ?? "",
    url: expectedUrl,
  });
  steps.push({
    detail: setWebhook.ok
      ? `Webhook set to ${expectedUrl}${secret ? " (secret-protected)." : " — add NOTIFICATION_WEBHOOK_SECRET to protect it."}`
      : setWebhook.error,
    ok: setWebhook.ok,
    step: "Set webhook",
  });

  const setCommands = await callTelegram("setMyCommands", {
    commands: TELEGRAM_BOT_COMMANDS,
  });
  steps.push({ detail: setCommands.ok ? "/leave, /excuse and /start registered." : setCommands.error, ok: setCommands.ok, step: "Register the bot's commands" });

  // Bot profile copy — best effort (does not block provisioning ok), but reported honestly.
  const setShort = await callTelegram("setMyShortDescription", { short_description: "Phoenix Workforce notifications center." });
  const setDesc = await callTelegram("setMyDescription", {
    description:
      "Receive your Phoenix Workforce HR notifications — approvals, payroll alerts, contracts, leave, and reminders — directly in Telegram. Send /start with your personal Phoenix connect link to link your account.",
  });
  const profileOk = setShort.ok && setDesc.ok;
  steps.push({
    detail: profileOk
      ? "Bot description and short description published."
      : `Profile partially updated: ${[setShort.ok ? null : setShort.error, setDesc.ok ? null : setDesc.error].filter(Boolean).join("; ")}`,
    ok: profileOk,
    step: "Publish bot profile",
  });

  const webhook = await getTelegramWebhookStatus();
  const ok = identity.ok && setWebhook.ok && webhook.urlMatchesExpected === true;
  return { botUsername, ok, secretConfigured: Boolean(secret), steps, webhook };
}

export async function sendTelegramNotification(input: TelegramSendInput): Promise<TelegramSendResult> {
  const token = telegramBotToken();
  if (!token) return { reason: "TELEGRAM_BOT_TOKEN is missing.", skipped: true };
  if (!input.chatId.trim()) return { reason: "Telegram chat id is missing.", skipped: true };

  const text = telegramNotificationText(input);
  if (!text) return { reason: "Telegram message is empty.", skipped: true };

  const actionButtons = buildTelegramButtons(input);
  if (actionButtons.error) return { reason: actionButtons.error, skipped: true };
  const oneTapRow = input.oneTap ? oneTapButtonRow(input.oneTap, telegramOneTapSecret(), new Date()) : null;
  if (oneTapRow) {
    void ensureTelegramCallbackUpdates();
    void ensureTelegramMiniAppMenuButton();
  }
  const keyboard: InlineButton[][] = [
    ...(oneTapRow ? [oneTapRow] : []),
    ...(actionButtons.buttons ?? []).map((button) => [button]),
  ];
  const replyMarkup = keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), telegramTimeoutMs());
  let response: Response;
  let payload: {
    description?: string;
    ok?: boolean;
    result?: { message_id?: number | string };
  } | null;
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      body: JSON.stringify({
        chat_id: input.chatId,
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
        text,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
      signal: controller.signal,
    });
    // Read the body INSIDE the timer's scope. It used to sit after the `finally`, so the deadline
    // ended once headers arrived and a stalled body could hang this send with no bound at all —
    // and this is the outbox drain's delivery path, where one hung send is a head-of-line block.
    // The sibling telegramApi() below already had it right; only this call site did not.
    payload = (await response.json().catch(() => null)) as {
      description?: string;
      ok?: boolean;
      result?: { message_id?: number | string };
    } | null;
    if (controller.signal.aborted) throw new Error("Telegram request timed out.");
  } catch (error) {
    if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw new Error("Telegram request timed out.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok || payload?.ok === false) {
    // Redact any bot token the API might echo back, matching every other Telegram call path.
    throw new Error(cleanWebhookError(payload?.description) ?? `Telegram request failed with ${response.status}.`);
  }

  return { providerMessageId: String(payload?.result?.message_id ?? ""), skipped: false };
}

// ── Telegram one-tap approvals (14 Dec 2026) ─────────────────────────────────────────────────────

/** Every update the webhook handles. The one-tap buttons arrive as callback_query. */
export const TELEGRAM_ALLOWED_UPDATES = ["message", "edited_message", "callback_query"];

/** The key the one-tap buttons are signed with: the app's own signing secret. Null = no buttons. */
export function telegramOneTapSecret(): string | null {
  const secret = process.env.PHOENIX_AUTH_SECRET?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

let callbackUpdatesCheck: { at: number; done: Promise<boolean> } | null = null;
const CALLBACK_CHECK_RETRY_MS = 10 * 60 * 1000;

/**
 * Makes sure Telegram sends this server the button presses. The webhook was registered before the
 * buttons existed, with message + edited_message only, so a press would never arrive. Checked once per
 * process (again after 10 minutes if the check failed), and fixed ONLY when the registered webhook is
 * THIS server's own address — a server never moves or re-keys a webhook that belongs to another one.
 */
export function ensureTelegramCallbackUpdates(): Promise<boolean> {
  const now = Date.now();
  if (callbackUpdatesCheck && (now - callbackUpdatesCheck.at < CALLBACK_CHECK_RETRY_MS)) return callbackUpdatesCheck.done;
  const done = (async () => {
    const info = await callTelegram<{ allowed_updates?: string[]; url?: string }>("getWebhookInfo");
    if (!info.ok) return false;
    const expectedUrl = expectedTelegramWebhookUrl();
    const configuredUrl = String(info.result?.url ?? "").trim();
    if (!expectedUrl || configuredUrl !== expectedUrl) return false;
    const allowed = info.result?.allowed_updates ?? [];
    // An empty list is Telegram's default: every ordinary update, callback_query included.
    if (allowed.length === 0 || allowed.includes("callback_query")) return true;
    const set = await callTelegram("setWebhook", {
      allowed_updates: TELEGRAM_ALLOWED_UPDATES,
      drop_pending_updates: false,
      max_connections: 40,
      secret_token: telegramWebhookSecretToken() ?? "",
      url: expectedUrl,
    });
    return set.ok;
  })().catch(() => false);
  callbackUpdatesCheck = { at: now, done };
  void done.then((ok) => {
    if (ok && callbackUpdatesCheck) callbackUpdatesCheck.at = Number.POSITIVE_INFINITY;
  });
  return done;
}

/** The Phoenix path the bot's menu button opens: the Requests Mini App (telegram-mini-app/). */
export const TELEGRAM_MINI_APP_PATH = "/telegram-app";
/**
 * The menu button's words in the chat. "Approvals" until 24 Dec 2026, when the same screen began to take
 * the person's own leave and excuse requests: a rep decides nothing and would never have pressed it.
 */
export const TELEGRAM_MINI_APP_BUTTON_TEXT = "Requests";

/** What a person can type to the bot. /leave and /excuse answer with a button that opens the form. */
export const TELEGRAM_BOT_COMMANDS = [
  { command: "leave", description: "Ask for leave" },
  { command: "excuse", description: "Ask for an excuse" },
  { command: "start", description: "Connect & receive Phoenix Workforce notifications" },
];

let miniAppMenuCheck: { at: number; done: Promise<boolean> } | null = null;

/**
 * Puts the Requests Mini App on the bot's menu button (15 Dec 2026), the same way the callback check
 * above repairs the webhook: once per process (again after 10 minutes if it failed), and ONLY on the
 * server whose own address the webhook is registered to — staging and a laptop never move the button
 * of the production bot. Leaves a button that already opens this address under these words alone, and
 * puts the bot's typed commands right in the same visit.
 */
export function ensureTelegramMiniAppMenuButton(): Promise<boolean> {
  const now = Date.now();
  if (miniAppMenuCheck && (now - miniAppMenuCheck.at < CALLBACK_CHECK_RETRY_MS)) return miniAppMenuCheck.done;
  const done = (async () => {
    const info = await callTelegram<{ url?: string }>("getWebhookInfo");
    if (!info.ok) return false;
    const expectedUrl = expectedTelegramWebhookUrl();
    if (!expectedUrl || String(info.result?.url ?? "").trim() !== expectedUrl) return false;
    const appUrl = phoenixActionUrl(TELEGRAM_MINI_APP_PATH);
    if (!appUrl || !appUrl.startsWith("https://")) return false;
    const current = await callTelegram<{ text?: string; type?: string; web_app?: { url?: string } }>("getChatMenuButton", {});
    const buttonIsRight =
      current.ok &&
      current.result?.type === "web_app" &&
      current.result.web_app?.url === appUrl &&
      current.result.text === TELEGRAM_MINI_APP_BUTTON_TEXT;
    const button = buttonIsRight
      ? { ok: true }
      : await callTelegram("setChatMenuButton", {
          menu_button: { text: TELEGRAM_MINI_APP_BUTTON_TEXT, type: "web_app", web_app: { url: appUrl } },
        });
    const listed = await callTelegram<Array<{ command?: string; description?: string }>>("getMyCommands", {});
    const wanted = JSON.stringify(TELEGRAM_BOT_COMMANDS.map((entry) => [entry.command, entry.description]));
    const commandsAreRight =
      listed.ok &&
      Array.isArray(listed.result) &&
      JSON.stringify(listed.result.map((entry) => [entry.command, entry.description])) === wanted;
    const commands = commandsAreRight ? { ok: true } : await callTelegram("setMyCommands", { commands: TELEGRAM_BOT_COMMANDS });
    return button.ok && commands.ok;
  })().catch(() => false);
  miniAppMenuCheck = { at: now, done };
  void done.then((ok) => {
    if (ok && miniAppMenuCheck) miniAppMenuCheck.at = Number.POSITIVE_INFINITY;
  });
  return done;
}

/** The check above runs once per process; a test that watches it run starts from an unchecked one. */
export function forgetMiniAppMenuCheckForTests(): void {
  miniAppMenuCheck = null;
}

/** Answers a button press (the little toast, or an alert the person must close). Never throws. */
export async function answerTelegramCallback(callbackQueryId: string, text: string, showAlert = false): Promise<void> {
  await callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    show_alert: showAlert,
    text: text.slice(0, 200),
  }).catch(() => undefined);
}

/**
 * Rewrites the words of a notification already in the chat, in the same title-then-message layout
 * sendTelegramNotification uses. Never throws. Its one caller is the admin's email copy, which folds
 * the same email sent again within minutes into the message he already has (admin-telegram-mirror.ts).
 */
export async function editTelegramNotification(input: {
  chatId: string;
  messageId: string;
  message: string;
  title: string;
}): Promise<{ ok: true } | { error: string; ok: false }> {
  const messageId = Number(input.messageId);
  if (!input.chatId.trim()) return { error: "Telegram chat id is missing.", ok: false };
  if (!Number.isInteger(messageId) || messageId <= 0) return { error: "Telegram message id is missing.", ok: false };
  const text = telegramNotificationText(input);
  if (!text) return { error: "Telegram message is empty.", ok: false };
  const result = await callTelegram("editMessageText", {
    chat_id: input.chatId,
    disable_web_page_preview: true,
    message_id: messageId,
    text,
  });
  return result.ok ? { ok: true } : { error: result.error, ok: false };
}

/** Replaces a sent message's buttons. Never throws: the decision is already made when this runs. */
export async function editTelegramButtons(chatId: string, messageId: number, rows: InlineButton[][]): Promise<void> {
  await callTelegram("editMessageReplyMarkup", {
    chat_id: chatId,
    message_id: messageId,
    reply_markup: { inline_keyboard: rows },
  }).catch(() => undefined);
}

/**
 * Asks for the reason in a reply. `linkText` is shown as a link (to the request's page) whose address
 * carries the signed reason token, so the reply brings it back with no state kept on this side.
 */
export async function sendTelegramReasonPrompt(input: {
  chatId: string;
  replyToMessageId: number | null;
  text: string;
  linkText: string;
  linkUrl: string;
}): Promise<boolean> {
  const offset = input.text.indexOf(input.linkText);
  if (offset < 0) return false;
  const result = await callTelegram("sendMessage", {
    chat_id: input.chatId,
    disable_web_page_preview: true,
    entities: [{ length: input.linkText.length, offset, type: "text_link", url: input.linkUrl }],
    reply_markup: { force_reply: true, input_field_placeholder: "Write the reason" },
    ...(input.replyToMessageId ? { reply_parameters: { allow_sending_without_reply: true, message_id: input.replyToMessageId } } : {}),
    text: input.text,
  });
  return result.ok;
}

/** A plain line in the chat. Never throws. */
export async function sendTelegramLine(chatId: string, text: string): Promise<void> {
  await callTelegram("sendMessage", { chat_id: chatId, disable_web_page_preview: true, text: text.slice(0, 900) }).catch(() => undefined);
}

/** What the button in the chat opens the Mini App on. */
export type TelegramAskForm = "leave" | "excuse";

/**
 * Answers "/leave" or "/excuse" with one button that opens that form inside Telegram. Telegram lets such a
 * button sit only in a private chat, and hands the page the same signed identity the menu button does.
 * Never throws; false when Telegram refused it.
 */
export async function sendTelegramAskButton(input: { chatId: string; form: TelegramAskForm }): Promise<boolean> {
  const url = phoenixActionUrl(`${TELEGRAM_MINI_APP_PATH}?ask=${input.form}`);
  if (!url.startsWith("https://")) return false;
  const words =
    input.form === "leave"
      ? { button: "Ask for leave", text: "Choose the days and send. Your manager gets it at once." }
      : { button: "Ask for an excuse", text: "Choose the day and send. Your manager gets it at once." };
  const sent = await callTelegram("sendMessage", {
    chat_id: input.chatId,
    reply_markup: { inline_keyboard: [[{ text: words.button, web_app: { url } }]] },
    text: words.text,
  });
  return sent.ok;
}

/** The absolute address of a Phoenix path, for a button made after the fact. Null when it is not Phoenix's. */
export function phoenixTelegramUrl(path: string | null | undefined): string | null {
  return isPhoenixTelegramButtonUrl(path) ? phoenixActionUrl(path) : null;
}
