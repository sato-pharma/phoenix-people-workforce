import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { startServerTimer } from "@/lib/http/server-timing";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { loadPhoenixCrmOverview } from "@/lib/phoenix-crm/server/overview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the page's opening read: who is looking, their tabs, the territories their pickers offer and
// what waits for their decision. The viewer is always the session.
export async function GET(request: Request) {
  const timer = startServerTimer("crm_overview");
  try {
    const access = await resolveAccessContext(request);
    timer.lap("access");
    await assertPermission(access, "phoenix_crm", "read");
    // 🔴 A READ THAT TIMES OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Fix CRM home"). On 16 Dec at 10:58 and 16:30
    //    Cairo a burst of lost requests left reps on "Could not open Phoenix CRM", each after its 15 seconds: this is
    //    every rep's way into the CRM. The viewer and the read are repeated once on a timeout only, never on a
    //    database answer (src/lib/phoenix-crm/read-retry.ts); a second try is timed as its own stages. A second
    //    timeout still answers the error.
    const overview = await retryReadOnceOnTimeout(async () => {
      const viewer = await timer.measure("viewer", () => resolvePhoenixCrmViewer(access));
      return timer.measure("load", () => loadPhoenixCrmOverview(viewer));
    });
    return NextResponse.json({ overview, success: true }, { headers: timer.headers() });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not open Phoenix CRM.");
  }
}
