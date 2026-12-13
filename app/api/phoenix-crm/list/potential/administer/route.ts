import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { administerCustomerPotential } from "@/lib/phoenix-crm/server/customer-potential";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the System Administrator changes or clears a saved potential box, or removes a linked pharmacy
// (owner, 13 Dec 2026: "never editable or removable except by system admin only"). A removal is kept on the
// row (removed_at), never deleted.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const result = await administerCustomerPotential(viewer, {
      seatId: body.seatId,
      test: body.test,
      customerId: body.customerId,
      action: body.action,
      family: body.family,
      rxPerMonth: body.rxPerMonth,
      linkId: body.linkId,
    });
    return NextResponse.json({ result, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not make the change.");
  }
}
