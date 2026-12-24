import { NextResponse, type NextRequest } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { readNames } from "@/lib/market-watch/names";
import { saveProductNames } from "@/lib/market-watch/service";
import { MarketWatchError } from "@/lib/market-watch/types";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The names Market Watch looks for around one product: other spellings of our own, and the competitors'.
export async function POST(request: NextRequest) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "marketing_functions", "approve");
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: 30,
      scope: "market-watch:names",
      windowMs: 60_000,
    });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (typeof body?.watchId !== "string" || !isUuid(body.watchId)) return NextResponse.json({ message: "That product is no longer on the list. Refresh the page." }, { status: 404 });
    const own = readNames(body.ownNames);
    const competitors = readNames(body.competitorNames);
    if (!own.ok) return NextResponse.json({ message: own.message }, { status: 400 });
    if (!competitors.ok) return NextResponse.json({ message: competitors.message }, { status: 400 });
    await saveProductNames(access, { competitorNames: competitors.names, ownNames: own.names, watchId: body.watchId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json({ message: "You are going a little fast. Wait a moment and try again." }, { status: 429 });
    }
    if (error instanceof MarketWatchError) return NextResponse.json({ message: error.message }, { status: error.status });
    if (isForbiddenError(error)) return NextResponse.json({ message: "You cannot change this list." }, { status: 403 });
    return NextResponse.json({ message: clientSafeErrorMessage(error, "Not saved. Try again.") }, { status: 500 });
  }
}
