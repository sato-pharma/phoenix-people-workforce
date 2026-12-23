import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { getFieldCoachingPrefill, RepDevelopmentError } from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// What Phoenix CRM already knows about one coaching visit (owner, 13 Dec 2026, part B): the calls the
// District Manager observed with the rep that day, the specialties visited, and his next planned day
// with the rep. `?rep=<hr id>&date=YYYY-MM-DD`. Read with the `update` grant, because only the District
// Manager who writes the rep's reports is answered — the service asks canWriteCoachingReportForRep again (his District Manager, or the Training Manager).

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "update");
    const params = new URL(request.url).searchParams;
    const data = await getFieldCoachingPrefill(access, params.get("rep")?.trim() ?? "", params.get("date"));
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden.", { report: false }) }, { status: 403 });
    }
    if (error instanceof RepDevelopmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: clientSafeErrorMessage(error, "The visit's details could not be read.") }, { status: 500 });
  }
}
