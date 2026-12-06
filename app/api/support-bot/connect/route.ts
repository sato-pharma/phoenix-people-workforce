import { NextResponse } from "next/server";

import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { logError } from "@/lib/observability/log";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { trustedOriginForRedirect } from "@/lib/security/origins";
import { supportLoggable } from "@/lib/support-bot/loggable";
import { SUPPORT_BOT_CONNECT_PATH, supportLinkCaller } from "@/lib/support-bot/rules";
import { mintSupportHelpLink } from "@/lib/support-bot/store";
import { buildSupportBotDeepLink } from "@/lib/support-bot/telegram-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function plainPage(message: string, status: number) {
  return new Response(message, { headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" }, status });
}

/**
 * "Confirm in Phoenix": the button the bot shows somebody it does not know. It opens here, in the
 * person's own browser. Signed in, they are sent straight back to the bot with a one-time link that
 * says who they are; signed out, they sign in first and land here again.
 *
 * A GET that writes one row, on purpose: it is opened from Telegram, so it cannot be a form post. What it
 * writes is a link naming the caller THEMSELF, useless to anyone who does not hold both this session and
 * the Telegram that opens it, and it is refused for a test account or a seat view exactly as the help
 * link is. Every redirect is built on the public origin (tests/redirect-public-origin.test.ts).
 */
export async function GET(request: Request) {
  const origin = trustedOriginForRedirect(request);
  try {
    const access = await resolveAccessContext(request);
    if (!access.loginId && !access.hrId) {
      const login = new URL("/login", origin);
      login.searchParams.set("returnUrl", SUPPORT_BOT_CONNECT_PATH);
      return NextResponse.redirect(login);
    }
    if (!(await canAccess(access, "internal_messages", "read"))) return NextResponse.redirect(new URL("/", origin));
    const caller = supportLinkCaller(access);
    if (!caller.ok) return plainPage(caller.refusal, 403);
    await assertApiRateLimit({ identifier: rateLimitIdentity({ actor: caller.hrId, request }), limit: 12, scope: "support_bot_help_link", windowMs: 10 * 60 * 1000 });
    const token = await mintSupportHelpLink({ context: null, hrId: caller.hrId, loginId: caller.loginId });
    const url = await buildSupportBotDeepLink(token);
    if (!url) return plainPage("Phoenix Support is not available just now. Please try again in a moment.", 503);
    return NextResponse.redirect(url);
  } catch (error) {
    if (isApiRateLimitError(error)) return plainPage("You have asked for this several times in a few minutes. Please wait a little and try again.", 429);
    logError("Phoenix Support could not make a confirm link.", { error: supportLoggable(error), labels: { event: "support_bot_connect_failed" } });
    return plainPage("Phoenix Support is not available just now. Please try again in a moment.", 500);
  }
}
