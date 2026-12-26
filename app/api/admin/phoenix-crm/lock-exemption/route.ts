import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { setCrmLockExemption } from "@/lib/phoenix-crm/server/crm-lock";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the Super Admin lets one person open Phoenix CRM without a fingerprint, by name, or asks them for it again (his
// answer, 26 Dec 2026). The service refuses anybody else before it reads a row.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "update");
    const viewer = await resolvePhoenixCrmViewer(access);
    return NextResponse.json({ saved: await setCrmLockExemption(viewer, await request.json()), success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save your answer.");
  }
}
