import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { afterResponse } from "@/lib/http/after-response";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { tellQuizResult } from "@/lib/training-courses/run";
import { submitQuiz, TrainingCourseError } from "@/lib/training-courses/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One attempt at the quiz of the signed-in person's own training, marked here: the right answers never reach the browser. */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    // The portal's own gate, before the request is even read: somebody signed out is refused, never answered.
    await assertPermission(access, "employee_profile", "read");
    const body = (await request.json().catch(() => null)) as { answers?: unknown } | null;
    const { enrolment, result } = await submitQuiz(access, body?.answers);
    await afterResponse("training.quiz_result", () => tellQuizResult(enrolment.hr_id, result.attempt));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof TrainingCourseError) return NextResponse.json({ message: error.message }, { status: error.status });
    const status = isForbiddenError(error) ? 403 : 500;
    return NextResponse.json({ message: clientSafeErrorMessage(error, "The assessment could not be sent.") }, { status });
  }
}
