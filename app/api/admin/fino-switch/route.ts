import { NextResponse } from "next/server";

import { unauthenticatedSessionResponse } from "@/lib/auth/api-session-response";
import { assertSystemAdministratorWorkspaceAccess } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { bodyOf } from "@/lib/fino/http";
import { switchFino } from "@/lib/fino/switch";
import { toApiError } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fino on or off for one medical rep, from /admin/fino-questions. The Super Admin's alone. */
export async function POST(request: Request) {
  const refused = assertSameOriginMutation(request);
  if (refused) return refused;
  try {
    const access = await resolveAccessContext(request);
    const expired = unauthenticatedSessionResponse(access);
    if (expired) return expired;
    assertSystemAdministratorWorkspaceAccess(access, "the switch of Fino for a rep");
    return NextResponse.json({ ...(await switchFino(access, await bodyOf(request))), success: true });
  } catch (error) {
    const known = toApiError(error, "Fino could not be switched. Please try again.");
    return NextResponse.json({ error: known.code, message: known.message, success: false }, { status: known.status });
  }
}
