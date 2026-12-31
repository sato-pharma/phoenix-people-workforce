import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { changeCommentFindStatus } from "@/lib/report-it/comment-finds";
import { reportItJsonError, reportItSignedOut } from "@/lib/report-it/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Decides on one sentence found in a visit comment. Body: { from, to }.
 *
 * Every role holds `report_it:read`; the real gate is inside `changeCommentFindStatus`, which refuses anyone who
 * cannot read every report before anything is looked up. The move and its audit row are one database transaction.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    if (access.source === "guest" || !access.hrId) return reportItSignedOut();
    await assertPermission(access, "report_it", "read");

    const { id } = await params;
    const body = (await request.json().catch(() => ({}))) as { from?: unknown; to?: unknown };
    return NextResponse.json(await changeCommentFindStatus(access, { findId: id, from: body.from, to: body.to }));
  } catch (error) {
    return reportItJsonError(error, "Failed to save the decision.");
  }
}
