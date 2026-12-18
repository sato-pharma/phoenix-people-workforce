import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { startServerTimer } from "@/lib/http/server-timing";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { loadVisitForm } from "@/lib/phoenix-crm/server/visits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = what the Add Visit form offers on one territory today: its validated customers with today's
// receiving hours, its managers, the line's products. Only for someone who may enter its visits.
export async function GET(request: Request) {
  const timer = startServerTimer("crm_visit_form");
  try {
    const access = await resolveAccessContext(request);
    timer.lap("access");
    await assertPermission(access, "phoenix_crm", "create");
    const search = searchOf(request);
    // 🔴 A READ THAT TIMES OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Fix Add Visit"). On 8 Dec at 13:01 and 15 Dec at
    //    20:09 Cairo a lost request left a rep on "Could not open Add Visit", each after its 15 seconds. The viewer and
    //    the form's read are repeated once on a timeout only, never on a database answer
    //    (src/lib/phoenix-crm/read-retry.ts). This GET only reads; the visit itself is saved by POST /visits, which is
    //    never retried. A second try is timed as its own stages, and a second timeout still answers the error.
    const form = await retryReadOnceOnTimeout(async () => {
      const viewer = await timer.measure("viewer", () => resolvePhoenixCrmViewer(access));
      return await timer.measure("load", () => loadVisitForm(viewer, { seatId: search.get("seatId"), test: search.get("test") }));
    });
    return NextResponse.json({ form, success: true }, { headers: timer.headers() });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not open Add Visit.");
  }
}
