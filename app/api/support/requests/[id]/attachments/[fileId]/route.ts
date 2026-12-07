import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { ApiError, clientSafeErrorMessage } from "@/lib/http/api-errors";
import { isSupportRequestRequester } from "@/lib/support-requests/attachment-rules";
import { findSupportRequestAttachment, signSupportRequestAttachment } from "@/lib/support-requests/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Open ONE file a support request carries (7 Dec 2026). Only two people may: the employee who sent the
// request, and HR — support_requests:read, which only the HR authority seats hold. Everyone else is
// refused before anything is signed. The answer is a 303 to a five-minute signed link on the private
// "support-request-attachments" bucket; the storage path itself never reaches the browser otherwise.
// A request or file that does not exist, and an id that is not one, all answer the same 404.

export async function GET(
  request: Request,
  { params }: { params: Promise<{ fileId: string; id: string }> },
) {
  try {
    const { fileId, id } = await params;
    const access = await resolveAccessContext(request);
    assertSignedIn(access);

    const target = await findSupportRequestAttachment(id, fileId);
    if (!target) {
      return NextResponse.json({ error: "not_found", message: "That file was not found.", success: false }, { status: 404 });
    }

    // The requester, or HR (support_requests:read) — decided here, before any signing. The signing
    // function asks the same question again (assertCanOpenSupportRequestAttachment), so no later
    // caller can sign a link without it.
    if (!isSupportRequestRequester(access.hrId, target.requesterHrId)) {
      await assertPermission(access, "support_requests", "read");
    }
    const signedUrl = await signSupportRequestAttachment(access, target);
    return NextResponse.redirect(signedUrl, 303);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return NextResponse.json({ error: error.code, message: error.message, success: false }, { status: 401 });
    }
    if (isForbiddenError(error)) {
      return NextResponse.json(
        { error: "forbidden", message: "Only the person who sent this request and HR can open its files.", success: false },
        { status: 403 },
      );
    }
    return NextResponse.json(
      { error: "attachment_open_failed", message: clientSafeErrorMessage(error, "Could not open the file."), success: false },
      { status: 500 },
    );
  }
}
