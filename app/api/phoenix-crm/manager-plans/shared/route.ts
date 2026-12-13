import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { loadSharedManagerPlans } from "@/lib/phoenix-crm/server/manager-plan-sharing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Managers' plans (owner, 2026-12-13, Hossam Reda's "Plan alignment"): one week of the senior managers' approved
// weeks side by side. `read`, narrowed in the service to the circle (`sharedPlansViewer`) — the regional and national
// sales managers, the product managers, the Training Manager, the Marketing Manager, the CEO and the Super Admin.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    const search = searchOf(request);
    const data = await loadSharedManagerPlans(viewer, {
      week: search.get("week"),
      line: search.get("line"),
      rsm: search.get("rsm"),
      dm: search.get("dm"),
      rep: search.get("rep"),
    });
    return NextResponse.json({ data, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not read the managers' plans.");
  }
}
