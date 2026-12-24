import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import {
  getRepDevelopmentSettingsView,
  RepDevelopmentError,
  saveRepDevelopmentSettings,
} from "@/lib/coaching/rep-development/service";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rep Development's Settings tab (owner, 9 Dec 2026: "make a settings tab to control such rules";
// "setting page for administrator and [the Training Manager]") — the days that make a coaching visit overdue, the
// channels a reminder travels on, each line's focus products and their target share, and the
// pharmacy visits a working day asks for. The permission here is the coarse gate; that only the
// Training Manager and the Super Admin read or change the tab is asked again inside the service
// (canChangeRepDevelopmentSettings), so a District Manager who holds `rep_development` gets a 403.

function failure(error: unknown, fallback: string) {
  if (isForbiddenError(error)) {
    return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden.", { report: false }) }, { status: 403 });
  }
  if (error instanceof RepDevelopmentError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json({ error: clientSafeErrorMessage(error, fallback) }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "read");
    const data = await getRepDevelopmentSettingsView(access);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error, "The settings could not be read.");
  }
}

export async function PUT(request: Request) {
  try {
    const csrfError = assertSameOriginMutation(request);
    if (csrfError) return csrfError;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "rep_development", "update");
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "The settings could not be read. Please try again." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
    }
    const data = await saveRepDevelopmentSettings(access, (body as { settings?: unknown }).settings);
    return NextResponse.json({ data, message: "Settings saved." });
  } catch (error) {
    return failure(error, "The settings could not be saved.");
  }
}
