import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { loadUnloggedVisitOptions } from "@/lib/private-calendar/visit-claims";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Visits I did not log on Phoenix" (owner, 5 Dec 2026): the person's OWN Phoenix CRM list for one day of his own
// calendar — every customer on it, on that day's plan or not, already logged or not — so each visit is picked,
// never typed. The domain helper reads the caller's own territories only; nothing here names anyone else.
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const date = new URL(request.url).searchParams.get("date");
    const data = await loadUnloggedVisitOptions(access, date);
    return NextResponse.json({ data, success: true });
  } catch (error) {
    const apiError = toApiError(error, "Unable to read your list for that day.");
    return NextResponse.json({ error: apiError.code, message: apiError.message, success: false }, { status: apiError.status });
  }
}
