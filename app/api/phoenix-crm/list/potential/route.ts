import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadCustomerPotential, saveCustomerPotential } from "@/lib/phoenix-crm/server/customer-potential";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = a PM customer's potential per product and his linked pharmacies, on his page (owner, 13 Dec 2026),
// read through the list's own seat gate. POST = the territory's rep fills EMPTY boxes; a saved box is
// never his to change again.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const search = searchOf(request);
    const potential = await loadCustomerPotential(viewer, {
      seatId: search.get("seatId"),
      test: search.get("test"),
      customerId: search.get("customerId"),
    });
    return NextResponse.json({ potential, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load this customer's potential.");
  }
}

export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "create");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const result = await saveCustomerPotential(viewer, { seatId: body.seatId, test: body.test, customerId: body.customerId, entries: body.entries });
    return NextResponse.json({ result, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save the potential.");
  }
}
