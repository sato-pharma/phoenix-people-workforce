import { NextResponse } from "next/server";

import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { confirmCodeSuggestion, leaveCodeAsTyped, listCodeSuggestions } from "@/lib/marketing-requests/code-suggestions";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Typed pharmacy codes no distributor's list holds, each with the pharmacy it was probably meant for. Super Admin only, in the service. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    return NextResponse.json(await listCodeSuggestions(access));
  } catch (error) {
    const apiError = toApiError(error, "Could not read the typed codes and their suggestions.");
    const status = isForbiddenError(error) ? 403 : apiError.status;
    return NextResponse.json({ error: status === 403 ? "forbidden" : apiError.code, message: apiError.message }, { status });
  }
}

/** One pharmacy's code: corrected to a shop Phoenix suggests, or left as typed. One press, one code, one audit entry. */
export async function PATCH(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    assertSignedIn(access); // REC-080: the caller is judged before the body.
    const body = (await request.json().catch(() => ({}))) as { action?: unknown; book?: unknown; codeId?: unknown; shopCode?: unknown };
    if (body.action === "confirm") {
      return NextResponse.json({ ...(await confirmCodeSuggestion(access, body as { book: unknown; codeId: unknown; shopCode: unknown })), success: true });
    }
    if (body.action === "leave") {
      return NextResponse.json({ done: null, page: await leaveCodeAsTyped(access, { codeId: body.codeId }), success: true });
    }
    return NextResponse.json({ error: "invalid_request", message: "Say whether to correct the code or leave it as typed.", success: false }, { status: 400 });
  } catch (error) {
    const apiError = toApiError(error, "Could not change the code.");
    const status = isForbiddenError(error) ? 403 : apiError.status;
    return NextResponse.json({ error: status === 403 ? "forbidden" : apiError.code, message: apiError.message, success: false }, { status });
  }
}
