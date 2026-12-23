import { hrIdForStorage } from "@/lib/hr-id";
import { NextResponse } from "next/server";

import { assertPermission, resolveEmployeeIdentityId } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { isDevelopment } from "@/lib/env";
import { ApiError } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import {
  createResignation,
  getResignationsDashboardData,
  isResignationsSchemaMissing,
  resignationErrorMessage,
} from "@/lib/resignations/service";
import type { CreateResignationInput } from "@/lib/resignations/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resignationsApiError(error: unknown) {
  if (isForbiddenError(error)) {
    return { message: resignationErrorMessage(error), status: 403 };
  }
  // A sentence written for HR (this employee already has an open resignation) — never a 500.
  if (error instanceof ApiError) {
    return { message: error.message, status: error.status };
  }
  if (isResignationsSchemaMissing(error)) {
    return {
      message: isDevelopment ? resignationErrorMessage(error) : "Resignations schema is not ready.",
      status: 409,
    };
  }
  return { message: resignationErrorMessage(error), status: 500 };
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "resignations", "read");
    return NextResponse.json(await getResignationsDashboardData(access));
  } catch (error) {
    const { message, status } = resignationsApiError(error);
    return NextResponse.json({ error: "resignations_load_failed", message }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "resignations", "create");

    const payload = (await request.json()) as {
      resignation?: CreateResignationInput;
    };

    if (!payload.resignation) {
      return NextResponse.json(
        { error: "missing_resignation", message: "Resignation payload is required." },
        { status: 400 },
      );
    }

    const actor = hrIdForStorage(access.hrId) ?? resolveEmployeeIdentityId(access) ?? access.loginId ?? access.role;
    await createResignation(payload.resignation, actor, access);
    return NextResponse.json(await getResignationsDashboardData(access));
  } catch (error) {
    const { message, status } = resignationsApiError(error);
    return NextResponse.json({ error: "resignation_create_failed", message }, { status });
  }
}
