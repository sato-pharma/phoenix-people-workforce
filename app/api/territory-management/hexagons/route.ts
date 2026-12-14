import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadTerritoryHexagons } from "@/lib/territory-management/hexagons";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The hexagon view of Territory Management (owner, 15 Dec 2026: "H3 hexagons … Admin only"). The same gate as
 * the map beside it — `territory:read`, then the service re-checks every area against the line and the
 * caller's own region — plus the admin screen's own bar: a portal-shell role is sent away from the admin page
 * (`app/(admin)/sales/territory-management/page.tsx`), so it is refused here too. Only counts leave.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    if (resolveNavigationMode(access) !== "admin") {
      throw new Error("Forbidden: the hexagon view is on the admin Territory Management screen only.");
    }

    const params = new URL(request.url).searchParams;
    const lineCode = params.get("lineCode") ?? "";
    const areaCodes = (params.get("areaCodes") ?? "")
      .split(",")
      .map((code) => code.trim())
      .filter(Boolean);

    if (!lineCode) throw new Error("Invalid request: lineCode is required.");
    if (areaCodes.length === 0) throw new Error("Invalid request: at least one area is required.");

    return NextResponse.json(await loadTerritoryHexagons({ access, areaCodes, lineCode }));
  } catch (error) {
    return jsonError(error, "Failed to load territory hexagons.");
  }
}
