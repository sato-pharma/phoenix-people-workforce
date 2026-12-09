import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import {
  getRepDevelopmentRecord,
  getRepDevelopmentWorkspace,
  RepDevelopmentError,
  saveRepDevelopment,
} from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rep Development — the Field Coaching Report, the MR Competency Survey and the Performance
// Appraisal (owner, 9 Dec 2026, Salma Labib's three forms). GET: the list this viewer may read, or
// one rep's three forms with `?rep=`. POST: one save, named by `form` and `action`. The permission
// here is the coarse gate; who may fill, read and sign what is decided again inside the service
// (src/lib/coaching/rep-development/access.ts). Nothing here sends an email, a bell or a Telegram.

function failure(error: unknown, fallback: string) {
  if (isForbiddenError(error)) {
    return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden.", { report: false }) }, { status: 403 });
  }
  if (error instanceof RepDevelopmentError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json({ error: clientSafeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "read");
    const params = new URL(request.url).searchParams;
    const rep = params.get("rep")?.trim();
    const year = params.get("year");
    const data = rep
      ? await getRepDevelopmentRecord(access, rep, { year })
      : await getRepDevelopmentWorkspace(access, { year });
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error, "The forms could not be read.");
  }
}

export async function POST(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "update");
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: "The form could not be read. Please try again." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || typeof body.repHrId !== "string" || !body.repHrId.trim()) {
      return NextResponse.json({ error: "Choose a Medical Representative." }, { status: 400 });
    }
    if (typeof body.form !== "string" || typeof body.action !== "string") {
      return NextResponse.json({ error: "The form could not be read. Please try again." }, { status: 400 });
    }
    const payload =
      body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
        ? (body.payload as Record<string, unknown>)
        : {};
    const record = await saveRepDevelopment(access, {
      action: body.action,
      form: body.form,
      payload,
      repHrId: body.repHrId.trim(),
      year: body.year,
    });
    return NextResponse.json({ data: record, message: "Saved." });
  } catch (error) {
    return failure(error, "The form could not be saved.");
  }
}
