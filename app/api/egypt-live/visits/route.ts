import { NextResponse } from "next/server";

import { jsonError } from "@/app/api/territory-management/_lib/route-utils";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { assertEgyptLiveAccess, loadEgyptLiveDay } from "@/lib/egypt-live/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One day's visits at their customers' confirmed places, for the people this viewer may open. With no day
 * asked for, the newest finished one. No phone position, distance or flag is in the answer.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "territory", "read");
    await assertEgyptLiveAccess(access);
    const date = new URL(request.url).searchParams.get("date");
    return NextResponse.json(await loadEgyptLiveDay(access, date || null));
  } catch (error) {
    return jsonError(error, "The day's visits could not be loaded.");
  }
}
