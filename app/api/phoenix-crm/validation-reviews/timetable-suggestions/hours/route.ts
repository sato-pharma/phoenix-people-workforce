import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { readSuggestionHours } from "@/lib/phoenix-crm/server/timetable-suggestions";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = the days and hours beside one name, read off its timetable photo once and kept (owner, 27 Dec 2026).
// It fills the hours box on the card and validates nobody. `approve`: only the Super Admin's card asks for it.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "approve");
    const viewer = await resolvePhoenixCrmViewer(access);
    const hours = await readSuggestionHours(viewer, await request.json());
    return NextResponse.json({ hours, success: true });
  } catch (error) {
    return phoenixCrmFailure(error, "Could not read the hours from the photo.");
  }
}
