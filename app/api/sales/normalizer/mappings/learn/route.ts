import { NextResponse } from "next/server";

import { assertPermission, resolveEmployeeIdentityId } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { hrIdForStorage } from "@/lib/hr-id";
import { learnFromUploadedMappings } from "@/lib/sales/normalizer/mapping";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { readNormalizerUploadForm } from "@/lib/sales/normalizer/upload-body";
import { SalesWorkflowError } from "@/lib/sales/contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Accept the filled "unmapped list" XLSX (Phoenix Code column completed) and learn every mapping.
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    if (access.role !== "Super Admin" && access.scope !== "system") {
      return NextResponse.json({ success: false, error: "Forbidden: mapping is restricted to the admin account." }, { status: 403 });
    }
    await assertPermission(access, "sales", "import");

    const form = await readNormalizerUploadForm(request);
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: "No file uploaded." }, { status: 400 });
    const distributorCode = String(form.get("distributorCode") ?? "") || undefined;

    const actorLoginId = hrIdForStorage(access.hrId) ?? resolveEmployeeIdentityId(access) ?? access.loginId ?? "system";
    const result = await learnFromUploadedMappings(await file.arrayBuffer(), distributorCode, actorLoginId);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (isForbiddenError(error)) return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Forbidden.") }, { status: 403 });
    // A refusal written for the user (the upload too big, or cut off on the way).
    if (error instanceof SalesWorkflowError) return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Failed to learn mappings.") }, { status: 500 });
  }
}
