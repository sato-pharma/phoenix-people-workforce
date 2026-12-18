import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { loadTeamView } from "@/lib/phoenix-crm/server/team";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the territories beneath the viewer: whose list is ready, and the grade and drop requests
// waiting (the ones this viewer decides marked).
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    // 🔴 A READ THAT TIMES OUT IS TRIED ONCE MORE (owner, 18 Dec 2026: "Fix Plan reviews"). On 16 Dec at 10:58 Cairo one
    //    burst of lost requests failed the Team tab's three reads within a second (the week's plans twice, the month's
    //    plans three times, the team once), each after its 15 seconds. The viewer and the read are repeated once on a
    //    timeout only, never on a database answer (src/lib/phoenix-crm/read-retry.ts). A second timeout still answers
    //    the error, and the tab still shows it with its Retry.
    // The call itself stays word for word the page's own first read (tests/phoenix-crm-first-read.test.ts).
    const team = await retryReadOnceOnTimeout(async () => {
      const viewer = await resolvePhoenixCrmViewer(access);
      return loadTeamView(viewer, { test: searchOf(request).get("test") });
    });
    return NextResponse.json({ team, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load your team.");
  }
}
