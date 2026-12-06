import { NextResponse } from "next/server";
import { z } from "zod";

import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { resolveAccessContext } from "@/lib/auth/server";
import type { AccessContext } from "@/lib/auth/permissions";
import { disputeCenterError } from "@/lib/dispute-center/http.ts";
import { notFoundError, validationError } from "@/lib/http/api-errors";
import { parseJsonBody } from "@/lib/http/request-body";
import { isUuid } from "@/lib/http/uuid";
import { assertDisputeDecisionActor, getPrivateCalendarDisputeForReviewer } from "@/lib/private-calendar/disputes";
import { enterTickedNamedVisits, previewNamedVisits } from "@/lib/private-calendar/named-visit-entry";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The visits the Super Admin ticked — each a customer key the GET offered. */
const TickedVisitsBodySchema = z.object({
  keys: z.array(z.string().trim().min(1).max(80)).min(1).max(60),
});

// THE VISITS A CALENDAR REVIEW REQUEST NAMES (owner, 5 Dec 2026: "there must be confirmation first" — he chose
// "You tick each one"). GET reads the request's words against the person's own list and offers what it finds;
// POST enters ONLY the ticked customers, re-checked on the server, and only on an accepted request. Super Admin
// only (assertDisputeDecisionActor, asked before the path or the body is read).
async function disputeOf(access: AccessContext, context: { params: Promise<{ kind: string; ref: string }> }) {
  assertSignedIn(access);
  assertDisputeDecisionActor(access);
  const { kind, ref } = await context.params;
  if (kind !== "calendar") throw validationError("Only a calendar review request names visits.");
  const id = decodeURIComponent(ref);
  if (!isUuid(id)) throw notFoundError("That review request does not exist.");
  const dispute = await getPrivateCalendarDisputeForReviewer(access, id);
  if (!dispute) throw notFoundError("That review request does not exist.");
  return dispute;
}

export async function GET(request: Request, context: { params: Promise<{ kind: string; ref: string }> }) {
  try {
    const access = await resolveAccessContext(request);
    const dispute = await disputeOf(access, context);
    const proposal = await previewNamedVisits(access, dispute);
    return NextResponse.json({ proposal, success: true });
  } catch (error) {
    return disputeCenterError(error, "Unable to read the visits this request names.");
  }
}

export async function POST(request: Request, context: { params: Promise<{ kind: string; ref: string }> }) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const dispute = await disputeOf(access, context);
    const parsed = await parseJsonBody(request, TickedVisitsBodySchema);
    if (!parsed.ok) throw validationError(parsed.message);
    const outcome = await enterTickedNamedVisits(access, dispute, parsed.data.keys);
    const proposal = await previewNamedVisits(access, dispute);
    return NextResponse.json({ outcome, proposal, success: true });
  } catch (error) {
    return disputeCenterError(error, "Unable to enter the ticked visits.");
  }
}
