import { NextResponse, type NextRequest } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { marketingFunctionsErrorResponse, readJsonBody, uuidOrNull } from "@/lib/marketing-functions/http";
import { saveItemReviewerNote } from "@/lib/marketing-functions/service";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A reviewer's note on ONE item of a submitted month (owner, 2026-12-05). The Product Manager reads it
// on the row, and the notes travel in the "reviewed" or "reopened" email. Rings nobody by itself: the
// review or the reopen that follows tells him.
export async function POST(request: NextRequest) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "marketing_functions", "approve");
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: 60,
      scope: "marketing-functions:item-note",
      windowMs: 60_000,
    });

    const body = await readJsonBody(request);
    const itemId = uuidOrNull(body.itemId);
    if (!itemId) return NextResponse.json({ message: "That item does not exist. Refresh the page." }, { status: 404 });
    const saved = await saveItemReviewerNote(access, { itemId, note: body.note });
    return NextResponse.json({ ok: true, itemId: saved.itemId, note: saved.note });
  } catch (error) {
    return marketingFunctionsErrorResponse(error, "Failed to save the note.");
  }
}
