import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertEgyptLiveAccess, loadEgyptLivePeople } from "@/lib/egypt-live/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Where Egypt's people live, from open data: no customer, no employee and no sale is in it. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    await assertEgyptLiveAccess(access);
    return NextResponse.json(await loadEgyptLivePeople());
  } catch (error) {
    return jsonError(error, "The population could not be loaded.");
  }
}
