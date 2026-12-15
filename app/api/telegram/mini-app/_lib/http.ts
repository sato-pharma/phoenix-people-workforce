import { NextResponse } from "next/server";

import { logWarning } from "@/lib/observability/log";
import { resolveMiniAppViewer, type MiniAppDeps, type MiniAppViewer } from "@/lib/notifications/telegram-mini-app/service";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";

/** No answer from the Mini App routes is ever cached: each is one person's own list. */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" } as const;

export function miniAppJson(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { headers: NO_STORE, status });
}

/**
 * Shared by both Mini App routes: the body, the rate limit (per address, before any read) and the person
 * behind Telegram's signature. Answers the person, or the response to send instead.
 */
export async function miniAppViewerFor(
  request: Request,
  scope: string,
  deps: MiniAppDeps,
): Promise<{ viewer: MiniAppViewer; body: Record<string, unknown> } | { response: NextResponse }> {
  try {
    await assertApiRateLimit({ identifier: rateLimitIdentity({ request }), limit: 30, scope, windowMs: 60_000 });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return {
        response: NextResponse.json(
          { message: "Too many tries. Wait a minute and try again.", ok: false },
          { headers: { ...NO_STORE, "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
        ),
      };
    }
    logWarning("Telegram Mini App rate-limit check failed; refused", { labels: { event: "telegram_mini_app_rate_limit_unreadable", scope } });
    return { response: miniAppJson({ message: "Phoenix could not check this request. Try again in a minute.", ok: false }, 503) };
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { response: miniAppJson({ message: "Open this from the Approvals button in your chat with the Phoenix bot.", ok: false }, 400) };
  }
  const resolved = await resolveMiniAppViewer(body.initData, deps);
  if (!resolved.ok) return { response: miniAppJson({ message: resolved.message, ok: false }, resolved.status) };
  return { body, viewer: resolved.viewer };
}
