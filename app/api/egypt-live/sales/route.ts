import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertEgyptLiveAccess, loadEgyptLiveSales } from "@/lib/egypt-live/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Egypt Live's sales columns: every published month, by area, inside the viewer's own sales reach. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    await assertEgyptLiveAccess(access);
    return NextResponse.json(await loadEgyptLiveSales(access));
  } catch (error) {
    return jsonError(error, "The sales could not be loaded.");
  }
}
