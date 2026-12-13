import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { setPharmacySatoCode } from "@/lib/phoenix-crm/server/customer-potential";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the rep's manager writes the Sato code (DOP-######) of a linked direct-order pharmacy the system
// could not match (owner, 13 Dec 2026). The code must already exist on the direct-order desk: Phoenix never
// makes one here. Once written, only the System Administrator changes it.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const result = await setPharmacySatoCode(viewer, { seatId: body.seatId, test: body.test, linkId: body.linkId, code: body.code });
    return NextResponse.json({ result, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save the Sato code.");
  }
}
