import { NextResponse } from "next/server";

import { assertPermission, isHiringPaperworkRole } from "@/lib/auth/permissions";
import { assertPageOpenForRole } from "@/lib/auth/seat-page-fences";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { readAndApplyHiringDocuments } from "@/lib/hiring-documents/document-reader";
import { receiveScan } from "@/lib/hiring-documents/scan-inbox";
import { afterResponse } from "@/lib/http/after-response";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Reading one paper takes seconds; the AI door's own budget is a minute. */
export const maxDuration = 90;

/**
 * One file off the office scanner, sorted by Phoenix: filed when the person and the paper are both certain, and
 * answered with a question when they are not (`src/lib/hiring-documents/scan-match.ts`). One file a request, so one
 * unreadable page never holds up the rest of the pile.
 */
export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "employee_documents", "update");
    assertPageOpenForRole(access.role, "/hiring-documents");
    // Sorting looks a paper up against every employee, so it belongs to the seats that hold the whole checklist.
    if (!isHiringPaperworkRole(access.role)) {
      return NextResponse.json({ error: "forbidden", message: "Only HR can sort scanned papers." }, { status: 403 });
    }

    const file = (await request.formData()).get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "no_file", message: "Choose a scanned file." }, { status: 400 });
    }

    const answer = await receiveScan(access, {
      bytes: Buffer.from(await file.arrayBuffer()),
      contentType: file.type || "application/octet-stream",
      fileName: file.name || "scan",
    });

    if (answer.outcome === "filed") {
      // The same after-filing read an HR upload gets: a graduation certificate and its like fill blank fields.
      await afterResponse("hiring_document_read", () =>
        readAndApplyHiringDocuments(answer.employeeHrId, access.loginId ?? access.hrId ?? "hiring-documents", {
          documentId: answer.documentId,
        }),
      );
    }
    return NextResponse.json({ answer }, { status: answer.outcome === "filed" ? 201 : 200 });
  } catch (error) {
    return NextResponse.json(
      { error: "scan_inbox_failed", message: clientSafeErrorMessage(error, "Phoenix could not take this file. Try again.") },
      { status: isForbiddenError(error) ? 403 : 500 },
    );
  }
}
