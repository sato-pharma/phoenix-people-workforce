import { NextResponse } from "next/server";

import { logError, logInfo } from "@/lib/observability/log";
import { receiveSupportBotUpdate } from "@/lib/support-bot/live";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { SUPPORT_WEBHOOK_SECRET_HEADER, supportWebhookVerdict } from "@/lib/support-bot/webhook-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A voice note is downloaded and written out before the answer goes: the longest thing this route does.
export const maxDuration = 60;

/**
 * Telegram delivers every message sent to the Phoenix Support bot here. This is a SEPARATE bot from the
 * notification bot, with its own key, its own address and its own secret: nothing here reads or changes
 * the notification bot (owner, 5 Dec 2026).
 *
 * Fail closed, development included — a local server reads the production database. No key or no secret
 * answers 500, a missing or wrong secret header answers 403, and nothing is read from the body before
 * that. An authenticated update is always answered 200 once it has been claimed, because Telegram
 * re-delivers anything else for hours; only a failure to CLAIM it answers 500, since nothing was done.
 */
export async function POST(request: Request) {
  const verdict = supportWebhookVerdict(request.headers.get(SUPPORT_WEBHOOK_SECRET_HEADER));
  if (verdict === "not_configured") return NextResponse.json({ error: "support_bot_not_configured" }, { status: 500 });
  if (verdict === "refused") return NextResponse.json({ error: "support_bot_forbidden" }, { status: 403 });

  const body = await request.json().catch(() => null);
  try {
    const outcome = await receiveSupportBotUpdate(body);
    // One line per update, so "did the message ever reach us?" has an answer. The outcome only — never
    // the chat, the person or a word of what was written.
    logInfo("Phoenix Support update handled.", { labels: { event: "support_bot_update", outcome } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError("Phoenix Support could not take an update in.", { error: supportLoggable(error), labels: { event: "support_bot_update_not_claimed" } });
    return NextResponse.json({ error: "support_bot_update_not_claimed" }, { status: 500 });
  }
}
