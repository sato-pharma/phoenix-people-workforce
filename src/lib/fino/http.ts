import { NextResponse } from "next/server";

import type { AccessContext } from "@/lib/auth/permissions";
import { forbiddenError, toApiError } from "@/lib/http/api-errors";

import { finoIsOnFor } from "./access.ts";
import { finoIsSwitchedOff } from "./switch.ts";

/** Everything Fino is told is one person's own: it is never kept by the browser or by anything on the way. */
const PRIVATE = { "Cache-Control": "no-store" };

/** What every Fino route does with the session it resolved: a signed-in person he is on for, then the work, then a plain answer. */
export async function answerAsFino(session: Promise<AccessContext>, run: (access: AccessContext) => Promise<unknown>): Promise<Response> {
  try {
    const access = await session;
    if (access.source === "guest") {
      return NextResponse.json({ error: "unauthorized", message: "Sign in first.", success: false }, { headers: PRIVATE, status: 401 });
    }
    if (!finoIsOnFor(access)) throw forbiddenError("Fino is not on for this account.");
    // Not a refusal: the page asks on every load, and a refusal is filed with a picture of the person's screen.
    if (await finoIsSwitchedOff(access)) return NextResponse.json({ off: true }, { headers: PRIVATE });
    return NextResponse.json((await run(access)) ?? { success: true }, { headers: PRIVATE });
  } catch (error) {
    const known = toApiError(error, "Fino could not do that just now.");
    return NextResponse.json({ error: known.code, message: known.message, success: false }, { headers: PRIVATE, status: known.status });
  }
}

export async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
}
