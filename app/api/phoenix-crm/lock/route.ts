import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { validationError } from "@/lib/http/api-errors";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { askToOpenCrm, finishCrmOpening, startCrmOpening } from "@/lib/phoenix-crm/server/crm-lock";
import { crmLockCookie } from "@/lib/phoenix-crm/server/crm-lock-cookie";
import { phoenixCrmFailure } from "@/lib/phoenix-crm/server/http";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST = a rep opens Phoenix CRM with the phone's own fingerprint or face (owner, 26 Dec 2026). `start` answers the
// question for the sensor, `finish` checks its answer and leaves the signed cookie of this sign-in, `ask` sends the phone
// to HR. The service answers a 404 to anybody who is not asked for a fingerprint.
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    await assertPermission(access, "phoenix_crm", "read");
    await assertApiRateLimit({ identifier: rateLimitIdentity({ actor: access.loginId ?? null, request }), limit: 60, scope: "phoenix-crm:lock", windowMs: 15 * 60 * 1000 });
    const viewer = await resolvePhoenixCrmViewer(access);
    const raw = (await request.json().catch(() => null)) as unknown;
    const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (body.action === "start") return NextResponse.json({ lock: await startCrmOpening(viewer, request, body), success: true });
    if (body.action === "ask") return NextResponse.json({ lock: await askToOpenCrm(viewer, request, body), success: true });
    if (body.action !== "finish") throw validationError("Reload the page and try again.");
    const { openedAt, sid } = await finishCrmOpening(viewer, request, body);
    const response = NextResponse.json({ lock: { openedAt, step: "done" }, success: true });
    response.cookies.set(crmLockCookie(sid, openedAt));
    return response;
  } catch (error) {
    return phoenixCrmFailure(error, "Phoenix CRM could not be opened just now. Try again.");
  }
}
