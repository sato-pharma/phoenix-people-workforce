import { NextResponse } from "next/server";

import { decideRequestHold } from "@/lib/approvals/fake-location-hold-decision";
import type { HoldAction } from "@/lib/approvals/fake-location-hold-words";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Release or cancel a request on hold for a fake location. The administrator alone: decideRequestHold refuses anyone else. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const { id } = await params;
    const access = await resolveAccessContext(request);
    const body = (await request.json().catch(() => ({}))) as { action?: string | null; note?: string | null };
    const result = await decideRequestHold(access, { action: String(body?.action ?? "") as HoldAction, holdId: id, note: body?.note ?? null });
    return NextResponse.json({ result, success: true });
  } catch (error) {
    const apiError = toApiError(error, "The hold could not be decided.");
    const status = isForbiddenError(error) ? 403 : apiError.status;
    return NextResponse.json({ error: status === 403 ? "forbidden" : apiError.code, message: apiError.message, success: false }, { status });
  }
}
