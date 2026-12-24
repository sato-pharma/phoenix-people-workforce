import { NextResponse } from "next/server";

import { linkTelegramConnection } from "@/lib/notifications/settings";
import { handleOneTapPress, handleOneTapReason, type OneTapOutcome } from "@/lib/notifications/telegram-one-tap/handle";
import { liveOneTapDeps } from "@/lib/notifications/telegram-one-tap/server";
import {
  answerTelegramCallback,
  ensureTelegramMiniAppMenuButton,
  sendTelegramAskButton,
  sendTelegramNotification,
  telegramWebhookSecretToken,
} from "@/lib/notifications/telegram";
import { askFormFromText } from "@/lib/notifications/telegram-mini-app/ask-words";
import {
  classifyTelegramInbound,
  classifyTelegramLinkError,
  isPermanentTelegramLinkOutcome,
  telegramLinkReply,
  telegramWebhookLogLabels,
  type TelegramReply,
} from "@/lib/notifications/telegram-webhook-outcome";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError, logInfo } from "@/lib/observability/log";
import { secretMatches } from "@/lib/security/constant-time";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractStartToken(text: string | null | undefined) {
  const match = String(text ?? "").trim().match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]+)$/);
  return match?.[1] ?? null;
}

// Best-effort: a reply failure must never turn into a webhook error, or Telegram will retry the
// same update indefinitely for something that isn't fixable by retrying.
async function replyInChat(chatId: unknown, reply: TelegramReply | null) {
  if (!reply || !chatId) return;
  await sendTelegramNotification({ chatId: String(chatId), message: reply.message, title: reply.title }).catch(() => {});
}

function logOneTap(event: "press" | "reason", outcome: OneTapOutcome) {
  // Kind of event and outcome only — never the token, the request, the chat or the person.
  logInfo("Telegram one-tap update.", { labels: { event: `telegram_one_tap_${event}`, outcome } });
}

/**
 * The one-tap Approve / Reject buttons (14 Dec 2026). Always answered 200: Telegram re-sends an update
 * it was refused, and a decision must never be made twice by a retry. A failure is told to the person
 * in the chat and logged, and the request stays as it was.
 */
async function handleOneTapUpdate(body: Record<string, unknown> | null): Promise<NextResponse | null> {
  const query = body?.callback_query as Parameters<typeof handleOneTapPress>[0] | undefined;
  if (query && typeof query === "object") {
    try {
      const outcome = await handleOneTapPress(query, liveOneTapDeps());
      logOneTap("press", outcome);
    } catch (error) {
      logError("Telegram one-tap press failed.", { error, labels: { event: "telegram_one_tap_press_failed" } });
      if (typeof query.id === "string") await answerTelegramCallback(query.id, "This could not be decided here. Open it in Phoenix to decide.", true);
    }
    return NextResponse.json({ ok: true });
  }
  const message = body?.message as Parameters<typeof handleOneTapReason>[0] | undefined;
  if (message && typeof message === "object" && message.reply_to_message) {
    try {
      const outcome = await handleOneTapReason(message, liveOneTapDeps());
      if (outcome === "not_one_tap") return null;
      logOneTap("reason", outcome);
    } catch (error) {
      logError("Telegram one-tap reason failed.", { error, labels: { event: "telegram_one_tap_reason_failed" } });
      await replyInChat(message.chat?.id, { message: "This could not be decided here. Open it in Phoenix to decide.", title: "Not decided" });
    }
    return NextResponse.json({ ok: true });
  }
  return null;
}

const NOT_CONNECTED: TelegramReply = {
  message: "To connect your account, use the personal link sent to your work email. If you can't find it, ask HR to resend your Telegram connect invite.",
  title: "👋 Welcome to Phoenix Workforce",
};

/**
 * "/leave", "اجازة", "excuse": answered with the button that opens that form inside Telegram (24 Dec 2026).
 * Only in the person's own private chat, and only once it is connected; otherwise they are told how to
 * connect. A new message only: an edited one was answered when it was first sent. Always answered 200.
 */
async function handleAskWords(body: Record<string, unknown> | null): Promise<NextResponse | null> {
  const message = body?.message as { chat?: { id?: unknown; type?: unknown }; from?: { id?: unknown }; text?: unknown } | undefined;
  const form = askFormFromText(typeof message?.text === "string" ? message.text : null);
  const chatId = message?.chat?.id;
  if (!form || !chatId) return null;
  if (message?.chat?.type !== "private" || String(message.from?.id ?? "") !== String(chatId)) return null;
  try {
    const connected = (await liveOneTapDeps().chatHrIds(String(chatId))).length > 0;
    logInfo("Telegram webhook update answered.", { labels: telegramWebhookLogLabels("ask", "answered") });
    if (!connected) {
      await replyInChat(chatId, NOT_CONNECTED);
    } else if (await sendTelegramAskButton({ chatId: String(chatId), form })) {
      void ensureTelegramMiniAppMenuButton();
    } else {
      await replyInChat(chatId, { message: "Press Requests beside the message box, then choose what to ask for.", title: "Ask from Phoenix" });
    }
  } catch (error) {
    logError("Telegram leave question could not be answered.", { error, labels: { event: "telegram_ask_words_failed" } });
    await replyInChat(chatId, { message: "Phoenix could not answer just now. Try again in a minute.", title: "Not sent" });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  // Must match the token registered with Telegram in provisionTelegramBot's setWebhook —
  // both derive from NOTIFICATION_WEBHOOK_SECRET via telegramWebhookSecretToken().
  const expectedSecret = telegramWebhookSecretToken();
  // Fail-closed everywhere: no secret configured ⇒ refuse to accept webhooks, development included,
  // because a local server reads the production database (S01, F-COM-014). Telegram only ever
  // calls the address registered by setWebhook, so a local server needs no unsigned path.
  if (!expectedSecret) {
    return NextResponse.json({ error: "telegram_webhook_secret_missing" }, { status: 500 });
  }
  const received = request.headers.get("x-telegram-bot-api-secret-token");
  if (!secretMatches(received, expectedSecret)) {
    return NextResponse.json({ error: "telegram_webhook_forbidden" }, { status: 403 });
  }

  // Held outside the try so a refusal can still answer in the chat the update came from.
  let chatId: unknown = null;
  try {
    const body = await request.json();
    const oneTap = await handleOneTapUpdate(body && typeof body === "object" ? body : null);
    if (oneTap) return oneTap;
    const asked = await handleAskWords(body && typeof body === "object" ? body : null);
    if (asked) return asked;
    const message = body?.message ?? body?.edited_message ?? null;
    const kind = classifyTelegramInbound(message?.text);
    const token = extractStartToken(message?.text);
    const incomingChatId = message?.chat?.id;
    chatId = incomingChatId;
    if (!token || !incomingChatId) {
      // One line per update, so "did START ever reach us?" has an answer. Kind and outcome only —
      // never the token, the chat id or the username.
      logInfo("Telegram webhook update ignored.", { labels: telegramWebhookLogLabels(kind, "ignored") });
      // A bare /start (no personal token) means someone found the bot without the emailed
      // connect link -- distinct from any other un-handled text, which stays silently ignored.
      if (incomingChatId && kind === "bare_start") {
        await replyInChat(incomingChatId, NOT_CONNECTED);
      }
      return NextResponse.json({ ok: true, ignored: true });
    }

    // A connect link counts only in the sender's own private chat with the bot, as a one-tap press does.
    // Opened in a group ("/start@Bot <link>") it would save the GROUP as that person's Telegram, and
    // every later notice of theirs, with its request details, would be posted to the group.
    if (message?.chat?.type !== "private" || String(message?.from?.id ?? "") !== String(incomingChatId)) {
      logInfo("Telegram connect link refused.", { labels: telegramWebhookLogLabels(kind, "ignored") });
      await replyInChat(chatId, {
        message: "Open your connect link in your own private chat with the Phoenix bot. It does not work in a group.",
        title: "Not connected",
      });
      return NextResponse.json({ ok: true, ignored: true });
    }

    await linkTelegramConnection({
      chatId: incomingChatId,
      telegramUsername: message?.from?.username ?? null,
      token,
    });
    logInfo("Telegram connect link used.", { labels: telegramWebhookLogLabels(kind, "linked") });
    await replyInChat(chatId, telegramLinkReply("linked"));
    return NextResponse.json({ ok: true });
  } catch (error) {
    const outcome = classifyTelegramLinkError(error);
    const message = clientSafeErrorMessage(error, "Telegram webhook failed.");
    if (isPermanentTelegramLinkOutcome(outcome)) {
      logInfo("Telegram connect link refused.", { labels: telegramWebhookLogLabels("start_with_token", outcome) });
      // Tell the person why, then ack so Telegram does not retry a permanently-failing update.
      await replyInChat(chatId, telegramLinkReply(outcome));
      return NextResponse.json({ ok: true, ignored: true, reason: message });
    }
    logError("Telegram webhook failed.", { error, labels: telegramWebhookLogLabels("start_with_token", outcome) });
    return NextResponse.json({ error: "telegram_webhook_failed", message }, { status: 400 });
  }
}
