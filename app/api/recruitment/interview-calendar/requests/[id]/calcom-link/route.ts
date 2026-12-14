import { NextResponse } from "next/server";

import { assertSameOriginMutation, readJsonObject, recruitmentApiError } from "@/app/api/recruitment/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { calcomLinkForRequestItem } from "@/lib/recruitment/calcom";
import { assertSignedInToChangeCalendar, interviewCalendarCaller, requireCalendarAccess } from "@/lib/recruitment/interview-calendar";
import { assertInterviewRequestItemVisible } from "@/lib/recruitment/workspace/fence";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST  the Cal.com link for one CV on the request (owner, 14 Dec 2026: "Candidates pick a time"). HR copies
//       it and sends it to the candidate themselves; the candidate's pick comes back through
//       /api/webhooks/calcom and books this CV. Book rights only — the same people who may press "Book time".
//       Phoenix sends nothing to anyone here.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    assertSignedInToChangeCalendar(access);
    const caller = await interviewCalendarCaller(access, request);
    requireCalendarAccess(caller, "book", "any");
    const { id } = await params;
    const body = await readJsonObject(request);
    const itemId = typeof body.itemId === "string" ? body.itemId : "";
    // The Talent Acquisition fence (owner, 2026-10-20), exactly as "Book time" applies it.
    await assertInterviewRequestItemVisible(access, itemId, "That CV is no longer on the request.");
    const url = await calcomLinkForRequestItem(id, itemId);
    return NextResponse.json({ success: true, url }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return recruitmentApiError(error, "Could not make the Cal.com link.");
  }
}
