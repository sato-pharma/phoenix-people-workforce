import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { parseTrainingPass } from "@/lib/badges/training-pass-rules";
import { loadTrainingPassesView, recordTrainingPasses, TrainingPassError } from "@/lib/badges/training-passes";
import { todayInCairo } from "@/lib/date-only";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Training passes HR records — each one earns its employee the Open Badge "Training passed" (owner,
 * 15 Dec 2026). GET reads the passes and the active people to choose from (employees:read); POST records
 * one training for the people who passed it (employees:update, the grant that keeps the employee record), or one
 * finished project for the people on it, which the Super Admin alone may award (owner, 26 Dec 2026: "Badges for
 * projects").
 * It sends nothing to anyone.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "employees", "read");
    return NextResponse.json(await loadTrainingPassesView(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = isForbiddenError(error) ? 403 : 500;
    return NextResponse.json({ message: clientSafeErrorMessage(error, "The badges could not be read.") }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "employees", "update");

    const body = (await request.json().catch(() => null)) as { kind?: unknown; trainingTitle?: unknown; passedOn?: unknown; hrIds?: unknown } | null;
    const parsed = parseTrainingPass(body ?? {}, todayInCairo());
    if (!parsed.ok) return NextResponse.json({ message: parsed.error }, { status: 400 });

    if (parsed.value.kind === "project" && access.role !== "Super Admin") throw new Error("Forbidden: only the Super Admin awards a project badge.");

    const result = await recordTrainingPasses(parsed.value, access.hrId ?? null);
    return NextResponse.json({ result, view: await loadTrainingPassesView() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof TrainingPassError) return NextResponse.json({ message: error.message }, { status: 400 });
    const status = isForbiddenError(error) ? 403 : 500;
    return NextResponse.json({ message: clientSafeErrorMessage(error, "The badges could not be saved.") }, { status });
  }
}
