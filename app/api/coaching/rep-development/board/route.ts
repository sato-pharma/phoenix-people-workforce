import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { getFieldCoachingBoard, RepDevelopmentError } from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Field coaching board (owner, 13 Dec 2026, part D — Salma Labib follows every District Manager's
// coaching): one month of planned rep-days, reports, owed days and the chain, per District Manager,
// and the company's average of each skill. `?month=YYYY-MM&line=&region=`. The permission here is the
// coarse gate; who opens the board, and over which reps, is asked again inside the service
// (canOpenFieldCoachingBoard, canReadRepAsManager), so a District Manager gets a 403.

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "read");
    const params = new URL(request.url).searchParams;
    const data = await getFieldCoachingBoard(access, {
      line: params.get("line") ?? undefined,
      month: params.get("month") ?? undefined,
      region: params.get("region") ?? undefined,
    });
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden.", { report: false }) }, { status: 403 });
    }
    if (error instanceof RepDevelopmentError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: clientSafeErrorMessage(error, "The Field coaching board could not be read.") }, { status: 500 });
  }
}
