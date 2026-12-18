import { hrIdForStorage } from "@/lib/hr-id";
import { NextResponse } from "next/server";

import { assertPermission, resolveEmployeeIdentityId } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { isEmployeeDirectorySchemaMissing } from "@/lib/employees/employee-directory";
import { isDevelopment } from "@/lib/env";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import {
  isResignationsSchemaMissing,
  resignationErrorMessage,
  resignEmployeeAndOpenVacancy,
} from "@/lib/resignations/service";
import type { EmployeeResignationInput } from "@/lib/resignations/types";
import { ApiError, clientSafeErrorMessage } from "@/lib/http/api-errors";
import { afterResponse } from "@/lib/http/after-response";
import { stampRecord } from "@/lib/documents/trusted-timestamp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function apiError(error: unknown) {
  const message = clientSafeErrorMessage(error, "The resignation could not be recorded.");
  if (isForbiddenError(error)) {
    return { message: resignationErrorMessage(error), status: 403 };
  }
  if (error instanceof ApiError) {
    return { message: error.message, status: error.status };
  }
  if (isResignationsSchemaMissing(error) || isEmployeeDirectorySchemaMissing(error)) {
    return {
      message: isDevelopment
        ? resignationErrorMessage(error)
        : "Resignations or employee schema is not ready.",
      status: 409,
    };
  }
  if (message.toLowerCase().includes("not found")) {
    return {
      message,
      status: 404,
    };
  }
  if (
    message.toLowerCase().includes("required") ||
    message.toLowerCase().includes("cannot be before") ||
    message.toLowerCase().includes("must be")
  ) {
    return {
      message,
      status: 400,
    };
  }
  return {
    message,
    status: 500,
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ hrId: string }> },
) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const { hrId } = await params;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "employees", "update");
    await assertPermission(access, "resignations", "create");
    await assertPermission(access, "vacancies", "create");

    const payload = (await request.json()) as {
      resignation?: EmployeeResignationInput;
    };

    if (!payload.resignation) {
      return NextResponse.json(
        { error: "missing_resignation", message: "Resignation payload is required." },
        { status: 400 },
      );
    }

    const actor = hrIdForStorage(access.hrId) ?? resolveEmployeeIdentityId(access) ?? access.loginId ?? access.role;
    const result = await resignEmployeeAndOpenVacancy(hrId, payload.resignation, actor, access);
    // The recorded resignation gets a trusted timestamp (owner, 14 Dec 2026): what was entered and who
    // entered it. After the response, never failing it — stampRecord never throws.
    const resignation = payload.resignation;
    await afterResponse("trusted_timestamp_resignation", () =>
      stampRecord({ record: { employeeHrId: hrId, recordedBy: actor, resignation }, subjectId: hrId, subjectType: "resignation" }));

    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    const { message, status } = apiError(error);
    return NextResponse.json({ error: "employee_resign_failed", message }, { status });
  }
}
