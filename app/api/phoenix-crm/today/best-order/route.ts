import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import type { RepBestOrderResponse } from "@/lib/phoenix-crm/best-order-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadRepBestOrder } from "@/lib/phoenix-crm/server/best-order";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One press is one call per list to a free plan of about 500 a day, so a person gets a handful an hour. */
const PRESSES_PER_HOUR = 12;

// GET = the rep's OWN day today, each list (AM, PM, Pharmacies) put into the shortest drive — a suggestion he can
//       take or leave (owner, 15 Dec 2026: "Both plans"). Nothing is saved and nothing is changed; the browser sends
//       nothing but the press, and the day is the server's visit day on his own territory.
//
// The gate is the Today route's own: the `phoenix_crm` read permission, then the viewer — before any read.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const viewer = await resolvePhoenixCrmViewer(access);
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: PRESSES_PER_HOUR,
      scope: "phoenix_crm_best_order",
      windowMs: 60 * 60_000,
    });
    const body: RepBestOrderResponse = { bestOrder: await loadRepBestOrder(viewer), success: true };
    return NextResponse.json(body);
  } catch (error) {
    return phoenixCrmFailure(error, "The suggested order could not be worked out just now.");
  }
}
