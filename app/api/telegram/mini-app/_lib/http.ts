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
 * Calls a minute from one address, counted before the signature is even read. A whole office shares one address,
 * and so does a mobile network's, so it only stops a flood; what one PERSON may send is miniAppPersonLimit.
 */
const ADDRESS_LIMIT = 120;

/** One count against a limit: null when it passes, else the refusal to send. A limit that cannot be read refuses. */
async function limitRefusal(identifier: string, scope: string, limit: number): Promise<NextResponse | null> {
  try {
    await assertApiRateLimit({ identifier, limit, scope, windowMs: 60_000 });
    return null;
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { message: "Too many tries. Wait a minute and try again.", ok: false },
        { headers: { ...NO_STORE, "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    logWarning("Telegram Mini App rate-limit check failed; refused", { labels: { event: "telegram_mini_app_rate_limit_unreadable", scope } });
    return miniAppJson({ message: "Phoenix could not check this request. Try again in a minute.", ok: false }, 503);
  }
}

/** A second limit counted on the PERSON, for the routes that write: a whole office can share one address. */
export function miniAppPersonLimit(request: Request, scope: string, viewer: MiniAppViewer, limit: number): Promise<NextResponse | null> {
  return limitRefusal(rateLimitIdentity({ actor: viewer.hrId, request }), scope, limit);
}

/**
 * Shared by every Mini App route: the body, the rate limit (per address, before any read) and the person
 * behind Telegram's signature. Answers the person, or the response to send instead.
 */
export async function miniAppViewerFor(
  request: Request,
  scope: string,
  deps: MiniAppDeps,
): Promise<{ viewer: MiniAppViewer; body: Record<string, unknown> } | { response: NextResponse }> {
  const limited = await limitRefusal(rateLimitIdentity({ request }), scope, ADDRESS_LIMIT);
  if (limited) return { response: limited };
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { response: miniAppJson({ message: "Open this from the Requests button in your chat with the Phoenix bot.", ok: false }, 400) };
  }
  const resolved = await resolveMiniAppViewer(body.initData, deps);
  if (!resolved.ok) return { response: miniAppJson({ message: resolved.message, ok: false }, resolved.status) };
  return { body, viewer: resolved.viewer };
}
