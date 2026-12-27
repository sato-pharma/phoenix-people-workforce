import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { afterResponse } from "@/lib/http/after-response";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { tellVideoCompleted } from "@/lib/training-courses/run";
import { parseWatchBeat, recordWatchBeat, TrainingCourseError } from "@/lib/training-courses/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What the signed-in person has just watched of their own training video, every few seconds while it plays. The rules are
 * src/lib/training-courses/watching.ts: only seconds played at normal speed count, and never more than have passed.
 */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    // The portal's own gate, before the request is even read: somebody signed out is refused, never answered.
    await assertPermission(access, "employee_profile", "read");
    const beat = parseWatchBeat(await request.json().catch(() => null));
    const { enrolment, justFinished, result } = await recordWatchBeat(access, beat);
    if (justFinished) await afterResponse("training.video_completed", () => tellVideoCompleted(enrolment.hr_id));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof TrainingCourseError) return NextResponse.json({ message: error.message }, { status: error.status });
    const status = isForbiddenError(error) ? 403 : 500;
    return NextResponse.json({ message: clientSafeErrorMessage(error, "What you watched could not be saved.") }, { status });
  }
}
