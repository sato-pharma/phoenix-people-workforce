import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { assertNotTestAccount } from "@/lib/auth/test-persona";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { getOrCreateMyTeamLeaveFeedToken, teamLeaveFeedPath } from "@/lib/vacation/team-leave-ics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The signed-in person's own team-leave subscription path (owner, 15 Dec 2026). Get-or-create: one token
// per person, keyed to their OWN hr id, so the link they saved keeps working. Any signed-in person may
// make one; the feed itself only ever carries the leave of people under them in the org tree, so a
// person with no team gets an empty calendar.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    // A GET that WRITES (it mints a lasting link): a test login reads as the real person, so it is refused.
    assertNotTestAccount(access);
    const token = await getOrCreateMyTeamLeaveFeedToken(access.hrId);
    return NextResponse.json({ path: teamLeaveFeedPath(token), success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: "forbidden", message: "Sign in to Phoenix to add your team's leave to your calendar.", success: false }, { status: 403 });
    }
    const message = clientSafeErrorMessage(error, "Could not make your team leave calendar link.");
    return NextResponse.json({ error: "team_leave_feed_failed", message, success: false }, { status: 500 });
  }
}
