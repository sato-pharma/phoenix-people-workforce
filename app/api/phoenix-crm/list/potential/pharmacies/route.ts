import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { linkCustomerPharmacies } from "@/lib/phoenix-crm/server/customer-potential";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the territory's rep links pharmacies to a PM customer (owner, 13 Dec 2026): recommended ones by the
// key the server gave them, and at most one added by hand with the phone's own reading. Up to five on one
// customer, each within 1,500 m of one of his active clinics. A linked pharmacy is never his to remove.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "create");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const result = await linkCustomerPharmacies(viewer, {
      seatId: body.seatId,
      test: body.test,
      customerId: body.customerId,
      picks: body.picks,
      manual: body.manual,
    });
    return NextResponse.json({ result, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not link the pharmacies.");
  }
}
