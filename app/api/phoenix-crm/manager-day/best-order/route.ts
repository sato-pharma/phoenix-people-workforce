import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { forbiddenError } from "@/lib/http/api-errors";
import type { ManagerBestOrderResponse } from "@/lib/phoenix-crm/best-order-rules";
import { loadManagerBestOrder } from "@/lib/phoenix-crm/server/best-order";
import { phoenixCrmFailure, searchOf } from "@/lib/phoenix-crm/server/http";
import { openManagerDay } from "@/lib/phoenix-crm/server/manager-day-detail";
import { assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One press is one call per half to a free plan of about 500 a day, so a person gets a handful an hour. */
const PRESSES_PER_HOUR = 12;

// GET ?seatId=&date= = one manager's planned day, the AM half and the PM half each put into the shortest drive — a
//       suggestion (owner, 15 Dec 2026: "Both plans"). Nothing is saved and nothing is changed.
//
// 🔴 THE GATE IS THE MANAGER-DAY PAGE'S OWN, BY THE SAME FUNCTION: the `phoenix_crm` read permission first (as every
//    Phoenix CRM route asserts it), then `openManagerDay` asks it again and then the
//    organogram (the managers the team calendar draws a row for), before any read.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    const search = searchOf(request);
    const door = await openManagerDay(access, { date: search.get("date"), seatId: search.get("seatId"), test: search.get("test") });
    if (door.kind === "refused") throw forbiddenError(door.message);
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: PRESSES_PER_HOUR,
      scope: "phoenix_crm_best_order",
      windowMs: 60 * 60_000,
    });
    const body: ManagerBestOrderResponse = { bestOrder: await loadManagerBestOrder(door.viewer, door.day), success: true };
    return NextResponse.json(body);
  } catch (error) {
    return phoenixCrmFailure(error, "The suggested order could not be worked out just now.");
  }
}
