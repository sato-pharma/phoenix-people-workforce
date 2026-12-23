import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { resubmitVacationRequest } from "@/lib/vacation/service";
import { assertVacationRouteRateLimit } from "@/lib/vacation/route-guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const { id } = await params;
    const access = await resolveAccessContext(request);
    await assertVacationRouteRateLimit({
      actor: access.loginId ?? access.hrId,
      limit: 20,
      request,
      scope: "vacation:resubmit",
      windowMs: 60_000,
    });

    // An empty body is "resubmit without changes"; a body carries the employee's edits. A body that
    // is not JSON is treated as empty rather than refused — the plain button sends none.
    const body = await request.json().catch(() => null);
    const edits = body && typeof body === "object" && !Array.isArray(body) && "edits" in body && body.edits && typeof body.edits === "object"
      ? (body.edits as Record<string, unknown>)
      : null;

    const result = await resubmitVacationRequest(access, {
      edits: edits
        ? {
            dayPart: edits.dayPart,
            employeeNote: edits.employeeNote,
            endDate: edits.endDate,
            otherReason: edits.otherReason,
            startDate: edits.startDate,
          }
        : null,
      requestId: id,
    });
    return NextResponse.json({ request: result, success: true });
  } catch (error) {
    const message = clientSafeErrorMessage(error, "Unable to resubmit vacation request.");
    if (isForbiddenError(error) || message.toLowerCase().startsWith("forbidden:")) {
      return NextResponse.json({ error: "forbidden", message, success: false }, { status: 403 });
    }
    return NextResponse.json({ error: "resubmit_failed", message, success: false }, { status: 400 });
  }
}
