import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadHiringMap } from "@/lib/territory-management/hiring-map";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Talent Acquisition's hiring map: every empty seat in the caller's vacancy scope, grouped by area and
 * placed where Territory Management puts that area. Both keys are asked: the map is Territory
 * Management's, and the seats are the Vacancies Report's.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    await assertPermission(access, "vacancies", "read");
    return NextResponse.json(await loadHiringMap(access));
  } catch (error) {
    return jsonError(error, "The hiring map could not be loaded.");
  }
}
