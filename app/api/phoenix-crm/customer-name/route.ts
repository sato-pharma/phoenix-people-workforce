import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { editCustomerName } from "@/lib/phoenix-crm/server/customer-name-edit";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the Super Admin corrects a customer's name from Place checks (owner, 30 Nov 2026: "make an option in check
// places to edit the dr names"). `approve` here is gate one, as on the held full names beside it; the service refuses
// everyone but the Super Admin (`canEditCustomerNames` = `canDecideValidationReviews`) before anything is read. One
// permission per route is this module's rule (tests/phoenix-crm-boundary.test.ts).
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const renamed = await editCustomerName(viewer, await request.json());
    return NextResponse.json({ renamed, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not save the name.");
  }
}
