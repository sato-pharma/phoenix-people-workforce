import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { learnFromCleanedFile } from "@/lib/sales/normalizer/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { readNormalizerUploadForm } from "@/lib/sales/normalizer/upload-body";
import { SalesWorkflowError } from "@/lib/sales/contracts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Self-service bootstrap: learn the dictionary from a previously CLEANED file (raw + Phoenix codes
// side by side) for a distributor — mines every raw → Phoenix pair and saves them as aliases.
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    if (access.role !== "Super Admin" && access.scope !== "system") {
      return NextResponse.json({ success: false, error: "Forbidden: learning is restricted to the admin account." }, { status: 403 });
    }
    await assertPermission(access, "sales", "import");

    const form = await readNormalizerUploadForm(request);
    const file = form.get("file");
    const distributorCode = String(form.get("distributorCode") ?? "");
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: "No file uploaded." }, { status: 400 });
    if (!distributorCode) return NextResponse.json({ success: false, error: "Pick a distributor." }, { status: 400 });

    const result = await learnFromCleanedFile(distributorCode, file);
    return NextResponse.json({ success: true, data: result });
  } catch (error) {
    if (isForbiddenError(error)) return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Forbidden.") }, { status: 403 });
    // A refusal written for the user (the upload too big, or cut off on the way).
    if (error instanceof SalesWorkflowError) return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Failed to learn from file.") }, { status: 500 });
  }
}
