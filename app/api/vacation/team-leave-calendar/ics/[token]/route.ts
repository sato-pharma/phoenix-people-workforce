import { ApiRateLimitError, assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { buildTeamLeaveFeedForToken } from "@/lib/vacation/team-leave-ics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ token: string }> };

const HOUR = 60 * 60 * 1000;

// A manager's TEAM LEAVE subscription feed (owner, 15 Dec 2026). Reached by a bearer token, not a
// sign-in, because a calendar app cannot sign in. The token resolves to one hr id, and the feed carries
// the APPROVED leave of the active people under that person: names and dates only, never the leave type
// (src/lib/vacation/team-leave-ics.ts). An unknown token, or a holder who has left or lost their login,
// gets a valid EMPTY calendar; a read that FAILS answers 503, so the calendar app keeps its copy.
// Rate-limited per address and per link BEFORE the token is looked up, as the interview feed is.
export async function GET(request: Request, { params }: Context) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Disposition": 'inline; filename="phoenix-team-leave.ics"',
    "Content-Type": "text/calendar; charset=utf-8",
  };
  try {
    const { token } = await params;
    await assertApiRateLimit({ identifier: rateLimitIdentity({ request }), limit: 600, scope: "team_leave_feed_ip", windowMs: HOUR });
    await assertApiRateLimit({ identifier: rateLimitIdentity({ request, token }), limit: 60, scope: "team_leave_feed_link", windowMs: HOUR });
    return new Response(await buildTeamLeaveFeedForToken(token), { headers });
  } catch (error) {
    if (error instanceof ApiRateLimitError) {
      return new Response("Too many requests. Please try again later.", {
        headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", "Retry-After": String(error.retryAfterSeconds) },
        status: 429,
      });
    }
    return new Response("The team leave calendar is temporarily unavailable. Please try again later.", {
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8", "Retry-After": "300" },
      status: 503,
    });
  }
}
