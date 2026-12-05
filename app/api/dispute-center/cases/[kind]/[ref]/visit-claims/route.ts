import { NextResponse } from "next/server";

import { assertSignedIn } from "@/lib/auth/require-signed-in";
import { resolveAccessContext } from "@/lib/auth/server";
import { disputeCenterError } from "@/lib/dispute-center/http.ts";
import { notFoundError, validationError } from "@/lib/http/api-errors";
import { isUuid } from "@/lib/http/uuid";
import { loadVisitClaimsForCase } from "@/lib/private-calendar/visit-claims";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The visits a calendar request names as not logged on Phoenix (owner, 5 Dec 2026), for the case's own box: the
// person reads the answer on each one, the Super Admin reads and decides (the decision itself is
// POST /api/private-calendar/visit-claims). The case's participant rule refuses anybody else. Read only.
export async function GET(request: Request, context: { params: Promise<{ kind: string; ref: string }> }) {
  try {
    const access = await resolveAccessContext(request);
    assertSignedIn(access);
    const { kind, ref } = await context.params;
    if (kind !== "calendar") throw validationError("Only a calendar request names visits.");
    const id = decodeURIComponent(ref);
    if (!isUuid(id)) throw notFoundError("That request does not exist.");
    const data = await loadVisitClaimsForCase(access, id);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    return disputeCenterError(error, "Unable to read the visits on this request.");
  }
}
