import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { parseSupportHelpContext, supportLinkCaller } from "@/lib/support-bot/rules";
import { mintSupportHelpLink } from "@/lib/support-bot/store";
import { buildSupportBotDeepLink } from "@/lib/support-bot/telegram-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function problem(message: string, status: number) {
  return NextResponse.json({ error: message, message, success: false }, { status });
}

/**
 * "Get help": the signed-in person asks for a one-time link that opens the Phoenix Support bot already
 * knowing who they are and which screen they came from. The link is theirs alone, works once and lasts
 * fifteen minutes; only its hash is stored.
 *
 * WHO THE LINK NAMES IS THE WHOLE POINT, so a session that is not a real person signing in as themself is
 * refused before anything is written: a test account reads as the real employee it mirrors, and a seat
 * view reads as the seat — either would tie somebody's Telegram to another person's name.
 *
 * What the screen sends is sanitised by shape only (parseSupportHelpContext): the bot reads no customer
 * data of its own, it only repeats back what the person's own screen already showed them.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "internal_messages", "read");
    const caller = supportLinkCaller(access);
    if (!caller.ok) return problem(caller.refusal, 403);
    await assertApiRateLimit({ identifier: rateLimitIdentity({ actor: caller.hrId, request }), limit: 12, scope: "support_bot_help_link", windowMs: 10 * 60 * 1000 });
    const body = await request.json().catch(() => null);
    const token = await mintSupportHelpLink({ context: parseSupportHelpContext(body), hrId: caller.hrId, loginId: caller.loginId });
    const url = await buildSupportBotDeepLink(token);
    // No key yet, or Telegram did not answer with the bot's name: say so plainly rather than hand back a dead link.
    if (!url) return problem("Phoenix Support is not available just now. Please try again in a moment.", 503);
    return NextResponse.json({ success: true, url });
  } catch (error) {
    if (isApiRateLimitError(error)) return problem("You have asked for help several times in a few minutes. Please wait a little and try again.", 429);
    if (isForbiddenError(error)) return problem("Sign in to Phoenix to ask for help.", 403);
    // Logged once, as `supportLoggable` allows; the house filter is asked for the words only.
    logError("Phoenix Support could not make a Get help link.", { error: supportLoggable(error), labels: { event: "support_bot_help_link_failed" } });
    return problem(clientSafeErrorMessage(error, "Phoenix Support is not available just now. Please try again in a moment.", { report: false }), 500);
  }
}
