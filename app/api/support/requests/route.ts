import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { isSupportAttachmentError } from "@/lib/support-requests/attachments";
import {
  createSupportRequest,
  listSupportRequestsForViewer,
  type SupportRequestAttachmentUpload,
} from "@/lib/support-requests/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CreateSupportRequestBody = {
  attachments?: unknown;
  category?: unknown;
  description?: unknown;
  employeeName?: unknown;
  subcategory?: unknown;
  subject?: unknown;
};

function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// Each attachment is a file the browser already uploaded through
// /api/support/requests/attachments/upload-url: its name and its storage path. createSupportRequest
// checks every path is the caller's own and really in storage before anything is written. Nothing
// is capped here, so an eleventh file is refused with a reason rather than quietly dropped. A named
// file with no path (a page open since before the 7 Dec 2026 fix) is kept, so it is refused by name
// instead of the request going through without it.
function normaliseAttachments(value: unknown): SupportRequestAttachmentUpload[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === "object",
    )
    .map((item) => ({
      name: stringField(item.name),
      path: stringField(item.path),
    }))
    .filter((item) => item.name.length > 0 || item.path.length > 0);
}

function errorResponse(error: unknown, fallback = "Support request failed.") {
  // A refused file (not uploaded, someone else's, too big, wrong type) is the employee's to fix: a 400.
  if (isSupportAttachmentError(error)) return { message: error.message, status: 400 };
  const message = clientSafeErrorMessage(error, fallback);
  const lower = message.toLowerCase();
  // A refusal is a 403, never a 400 (REC-080, 19 Nov 2026): "Forbidden: Employee cannot create …"
  // used to come back as a bad request.
  const status = lower.includes("authentication is required") ? 401 : lower.startsWith("forbidden") ? 403 : 400;
  return { message, status };
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? "25");
    const items = await listSupportRequestsForViewer(access, limit);
    return NextResponse.json({ items });
  } catch (error) {
    const { message, status } = errorResponse(error);
    return NextResponse.json(
      { error: "support_requests_load_failed", message },
      { status },
    );
  }
}

export async function POST(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const body = (await request
      .json()
      .catch(() => ({}))) as CreateSupportRequestBody;

    const { notification, row } = await createSupportRequest(access, {
      attachments: normaliseAttachments(body.attachments),
      category: stringField(body.category),
      description: stringField(body.description),
      employeeName: stringField(body.employeeName),
      hrId: access.hrId ?? "",
      subcategory: stringField(body.subcategory) || null,
      subject: stringField(body.subject),
    });

    return NextResponse.json({ item: row, notification }, { status: 201 });
  } catch (error) {
    const { message, status } = errorResponse(error);
    return NextResponse.json(
      { error: "support_request_create_failed", message },
      { status },
    );
  }
}
