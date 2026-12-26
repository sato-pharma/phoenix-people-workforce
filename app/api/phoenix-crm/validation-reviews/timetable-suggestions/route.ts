import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { answerTimetableSuggestion, loadTimetableSuggestions } from "@/lib/phoenix-crm/server/timetable-suggestions";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the Place checks tab "Named on a timetable" (owner, 27 Dec 2026, "Build it"): every customer still
// waiting whom the timetable of a building on the same list already names. Read when the tab is OPENED, from
// readings already stored. `read` is gate one; the loader refuses everyone but the Super Admin before a row is read.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const board = await loadTimetableSuggestions(viewer);
    return NextResponse.json({ board, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load the customers named on a timetable.");
  }
}

// POST = his answer about one customer in one building: "validate" with the hours, "not_him", or "undo" of the
// last. Nothing on the list is validated without it.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const saved = await answerTimetableSuggestion(viewer, await request.json());
    return NextResponse.json({ saved, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save the answer.");
  }
}
