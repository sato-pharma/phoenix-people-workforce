import { NextResponse } from "next/server";
import { z } from "zod";

import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { resolveAccessContext } from "@/lib/auth/server";
import { toApiError, validationError } from "@/lib/http/api-errors";
import { parseJsonBody } from "@/lib/http/request-body";
import { assertDisputeDecisionActor } from "@/lib/private-calendar/disputes";
import { decideVisitClaims, listPendingVisitClaims } from "@/lib/private-calendar/visit-claims";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The visits the Super Admin ticked, what he decided, and his optional reply. */
const DecideVisitClaimsBodySchema = z.object({
  claimIds: z.array(z.string().trim().min(1).max(64)).min(1).max(200),
  decision: z.enum(["approve", "reject"]),
  note: z.string().max(4000).optional(),
});

// THE VISITS PEOPLE DID NOT LOG (owner, 5 Dec 2026: "the approval is per visit, and I can select and multiple
// respond on approval or rejection of visits, and my response is written optional"). GET lists every visit still
// waiting, by request; POST approves or rejects the ticked ones — an approved visit is entered at once, and a
// request closes itself when its last visit is decided. Super Admin only, asked before the body is read.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    assertSignedIn(access);
    assertDisputeDecisionActor(access);
    const data = await listPendingVisitClaims(access);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    const apiError = toApiError(error, "Unable to read the visits waiting for you.");
    return NextResponse.json({ error: apiError.code, message: apiError.message, success: false }, { status: apiError.status });
  }
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    assertSignedIn(access);
    assertDisputeDecisionActor(access);
    const parsed = await parseJsonBody(request, DecideVisitClaimsBodySchema);
    if (!parsed.ok) throw validationError(parsed.message);
    const data = await decideVisitClaims(access, parsed.data);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    const apiError = toApiError(error, "Unable to decide these visits.");
    return NextResponse.json({ error: apiError.code, message: apiError.message, success: false }, { status: apiError.status });
  }
}
