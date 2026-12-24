import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { loadBuildingGrowth } from "@/lib/territory-management/building-growth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * "New buildings by brick" on the admin Territory Management screen (owner, 24 Dec 2026: "which bricks gained the
 * most buildings each year from 2016 to 2023"). The hexagon view's own two gates: `territory:read`, then the admin
 * screen's bar, because a portal-shell role is sent away from the page it is drawn on. The service answers only the
 * areas of the line the caller may see.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    if (resolveNavigationMode(access) !== "admin") {
      throw new Error("Forbidden: new buildings by brick are on the admin Territory Management screen only.");
    }

    const lineCode = new URL(request.url).searchParams.get("lineCode") ?? "";
    if (!lineCode) throw new Error("Invalid request: lineCode is required.");

    return NextResponse.json(await loadBuildingGrowth({ access, lineCode }));
  } catch (error) {
    return jsonError(error, "Failed to load new buildings by brick.");
  }
}
