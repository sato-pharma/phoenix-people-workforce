import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadReversibleList } from "@/lib/phoenix-crm/server/administrator-reversals";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET = the decided items the Administrator can still take back, fourteen days, read when he opens
// "Decided · reverse" on the Team tab (owner, 19 Dec 2026: "Speed up the reads"); the tab's own answer
// carries only their counts. Null for everyone else (`canOverrideDecision` inside the service), as it
// always was. The reversal itself is POST /api/phoenix-crm/administrator/reverse.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const reversible = await retryReadOnceOnTimeout(async () => {
      const viewer = await resolvePhoenixCrmViewer(access);
      return loadReversibleList(viewer, { test: searchOf(request).get("test") });
    });
    return NextResponse.json({ reversible, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not load the decisions you can take back.");
  }
}
