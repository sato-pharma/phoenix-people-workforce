import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { loadPlanCopySource } from "@/lib/phoenix-crm/server/plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the customers a territory's own Phoenix plans placed between two days — what "Copy last month",
// "Copy last week" and "Copy a day" replay. Read-only; the copy is placed on the phone and saved through
// the ordinary plan save.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const search = searchOf(request);
    // 🔴 A READ THAT TIMES OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Fix Copy plan"). On 16 Dec at 16:30 Cairo
    //    one burst of lost requests failed "Copy last week" three times within a second, each after its 15 seconds.
    //    The viewer and the read are repeated once on a timeout only, never on a database answer
    //    (src/lib/phoenix-crm/read-retry.ts). This is a read: the copy itself is saved later through the ordinary
    //    plan save, which is never retried. A second timeout still answers the error.
    const source = await retryReadOnceOnTimeout(async () => {
      const viewer = await resolvePhoenixCrmViewer(access);
      return loadPlanCopySource(viewer, {
        seatId: search.get("seatId"),
        test: search.get("test"),
        from: search.get("from"),
        to: search.get("to"),
      });
    });
    return NextResponse.json({ source, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load the plan to copy.");
  }
}
