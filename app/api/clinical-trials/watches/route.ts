import { NextResponse, type NextRequest } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { readWatchInput } from "@/lib/clinical-trials/rules";
import { confirmTrialWatch, saveTrialWatch } from "@/lib/clinical-trials/service";
import { ClinicalTrialsError, NOT_ON_THE_LIST } from "@/lib/clinical-trials/types";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

// The words Phoenix looks up for one product (Clinical Trials). A save reads the registry for that product
// before it answers, so the person sees the trials those words found. { confirm: true, id } says they are right as they are.
export async function POST(request: NextRequest) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "marketing_functions", "approve");
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: 20,
      scope: "clinical-trials:watches",
      windowMs: 60_000,
    });

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body?.confirm === true) {
      if (typeof body.id !== "string" || !isUuid(body.id)) return NextResponse.json({ message: NOT_ON_THE_LIST }, { status: 404 });
      await confirmTrialWatch(access, body.id);
      return NextResponse.json({ ok: true });
    }
    const read = readWatchInput(body && typeof body === "object" ? body : {});
    if (!read.ok) return NextResponse.json({ message: read.message }, { status: 400 });
    if (read.input.id && !isUuid(read.input.id)) return NextResponse.json({ message: NOT_ON_THE_LIST }, { status: 404 });
    return NextResponse.json({ ok: true, ...(await saveTrialWatch(access, read.input)) });
  } catch (error) {
    if (isApiRateLimitError(error)) {
      return NextResponse.json({ message: "You are going a little fast. Wait a moment and try again." }, { status: 429 });
    }
    if (error instanceof ClinicalTrialsError) return NextResponse.json({ message: error.message }, { status: error.status });
    if (isForbiddenError(error)) return NextResponse.json({ message: "You cannot change this list." }, { status: 403 });
    return NextResponse.json({ message: clientSafeErrorMessage(error, "Not saved. Try again.") }, { status: 500 });
  }
}
