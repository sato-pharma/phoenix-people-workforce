import { NextResponse } from "next/server";

import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { asPrintableDocument } from "@/lib/hiring-pack/document-registry";
import { assertMayUseHrForms } from "@/lib/hiring-pack/paper-access";
import {
  askToPrint,
  decidePrintRequest,
  listWaitingPrintRequests,
  printLockFor,
} from "@/lib/hiring-pack/print-approval-store";
import { ApiError, clientSafeErrorMessage, forbiddenError, validationError } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// PRINTING WAITS FOR THE REQUIRED HIRING PAPERS (owner, 2027-01-01; rules in src/lib/hiring-pack/print-approval.ts).
//
//   GET ?hrId=…                       → { lock } — may this viewer print this person's papers, and if not why.
//   GET                               → { requests } — what waits for the HR Manager. The Super Admin alone.
//   POST { hrId, document? }          → { lock } — the Talent Acquisition seat asks.
//   PUT  { id, decision }             → { requests } — the Super Admin answers.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { headers: { "Cache-Control": "no-store, max-age=0" } };

function fail(error: unknown, code: string) {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: code, message: error.message }, { status: error.status });
  }
  if (isForbiddenError(error)) return NextResponse.json({ error: code, message: "Not permitted." }, { status: 403 });
  return NextResponse.json({ error: code, message: clientSafeErrorMessage(error, "Something went wrong.") }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertMayUseHrForms(access, "read");
    const hrId = new URL(request.url).searchParams.get("hrId")?.trim();
    if (hrId) return NextResponse.json({ lock: await printLockFor(access, hrId) }, NO_STORE);
    if (access.role !== "Super Admin") throw forbiddenError("Only the HR Manager reads the print requests.");
    return NextResponse.json({ requests: await listWaitingPrintRequests() }, NO_STORE);
  } catch (error) {
    return fail(error, "hiring_pack_print_requests_read_failed");
  }
}

export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    await assertMayUseHrForms(access, "update");
    const payload = (await request.json().catch(() => null)) as { document?: unknown; hrId?: unknown } | null;
    const hrId = typeof payload?.hrId === "string" ? payload.hrId.trim() : "";
    if (!hrId) throw validationError("Choose the employee first.");
    const document = typeof payload?.document === "string" ? asPrintableDocument(payload.document) : null;
    return NextResponse.json({ lock: await askToPrint(access, hrId, document) }, NO_STORE);
  } catch (error) {
    return fail(error, "hiring_pack_print_request_failed");
  }
}

export async function PUT(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;

    const access = await resolveAccessContext(request);
    await assertMayUseHrForms(access, "update");
    const payload = (await request.json().catch(() => null)) as { decision?: unknown; id?: unknown } | null;
    const id = typeof payload?.id === "string" ? payload.id : "";
    const decision = payload?.decision;
    if (!UUID.test(id) || (decision !== "approved" && decision !== "rejected")) {
      throw validationError("Send the request and the answer: approved or rejected.");
    }
    await decidePrintRequest(access, id, decision);
    return NextResponse.json({ requests: await listWaitingPrintRequests() }, NO_STORE);
  } catch (error) {
    return fail(error, "hiring_pack_print_decision_failed");
  }
}
