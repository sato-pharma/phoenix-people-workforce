import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { ApiError, clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertApiRateLimit, isApiRateLimitError, rateLimitIdentity } from "@/lib/security/api-rate-limit";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { createSupportAttachmentUploadSlot, isSupportAttachmentError } from "@/lib/support-requests/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One upload slot for one file a support request will carry (7 Dec 2026). The browser sends the file
// straight to the private "support-request-attachments" bucket at the address returned here, so no
// file passes through the app server and its request body limit never applies. The slot sits in the
// caller's own folder, and POST /api/support/requests refuses any file outside it or not in storage.
// Gated exactly like sending the request: support_requests:create.

export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    assertSignedIn(access);
    await assertPermission(access, "support_requests", "create");
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: 30,
      scope: "support:upload-url",
      windowMs: 60_000,
    });

    const body = (await request.json().catch(() => ({}))) as { fileName?: unknown; size?: unknown; type?: unknown };
    const slot = await createSupportAttachmentUploadSlot(access, {
      name: typeof body.fileName === "string" ? body.fileName.trim() : "",
      size: Number(body.size ?? 0) || 0,
      type: typeof body.type === "string" ? body.type : null,
    });

    return NextResponse.json({ ...slot, success: true });
  } catch (error) {
    if (isSupportAttachmentError(error)) {
      return NextResponse.json({ error: "attachment_refused", message: error.message, success: false }, { status: 400 });
    }
    if (error instanceof ApiError && error.status === 401) {
      return NextResponse.json({ error: error.code, message: error.message, success: false }, { status: 401 });
    }
    if (isForbiddenError(error)) {
      return NextResponse.json(
        { error: "forbidden", message: clientSafeErrorMessage(error, "Forbidden.", { report: false }), success: false },
        { status: 403 },
      );
    }
    if (isApiRateLimitError(error)) {
      return NextResponse.json(
        { error: "rate_limited", message: "Too many files at once. Please wait a moment and try again.", success: false },
        { headers: { "Retry-After": String(error.retryAfterSeconds) }, status: 429 },
      );
    }
    return NextResponse.json(
      { error: "upload_url_failed", message: clientSafeErrorMessage(error, "Could not start the upload."), success: false },
      { status: 500 },
    );
  }
}
