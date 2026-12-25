import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { fairShareList } from "@/lib/territory-management/fair-share";
import { loadFairShare } from "@/lib/territory-management/fair-share-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which bricks could change area so each area holds a fair share of one customer list. A suggestion only: nothing
 * here moves a brick, a customer or a rep. Super Admin alone, because moving a brick is his act by hand.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    if (access.role !== "Super Admin") throw new Error("Forbidden: the fair-share suggestion is the Super Admin's.");

    const params = new URL(request.url).searchParams;
    const lineCode = params.get("lineCode") ?? "";
    if (!lineCode) throw new Error("Invalid request: lineCode is required.");
    const areaCodes = (params.get("areaCodes") ?? "").split(",").map((code) => code.trim()).filter(Boolean);
    return NextResponse.json(await loadFairShare({ access, areaCodes, lineCode, list: fairShareList(params.get("list")) }));
  } catch (error) {
    return jsonError(error, "The fair-share suggestion could not be worked out.");
  }
}
