import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { changeCustomerListType } from "@/lib/phoenix-crm/server/customer-list-type";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the Super Admin moves a customer between the AM and PM lists from Place checks (owner, 5 Dec 2026: "make an
// option for the admin to change from am to pm or vice versa"). `approve` here is gate one, as on Edit name beside
// it; the service refuses everyone but the Super Admin (`canChangeCustomerListType` = `canDecideValidationReviews`)
// before anything is written. One permission per route is this module's rule (tests/phoenix-crm-boundary.test.ts).
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const moved = await changeCustomerListType(viewer, await request.json());
    return NextResponse.json({ moved, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not move the customer.");
  }
}
