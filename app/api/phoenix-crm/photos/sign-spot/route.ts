import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { loadSignSpot } from "@/lib/phoenix-crm/server/sign-spot";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = where the customer's sign stands in one photo of Place checks (owner, 26 Dec 2026, "Go to the sign"). A read,
// sent as a POST like photos/sign because a photo path does not belong in a URL. Null for everyone but the
// readers of the company's Place checks.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = (await request.json()) as unknown;
    const path = body && typeof body === "object" ? (body as Record<string, unknown>).path : null;
    const spot = await loadSignSpot(viewer, path);
    return NextResponse.json({ spot, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not find the sign in this photo.");
  }
}
