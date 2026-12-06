import { NextResponse, type NextRequest } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { todayInCairo } from "@/lib/date-only";
import { afterResponse } from "@/lib/http/after-response";
import { marketingFunctionsErrorResponse, readJsonBody } from "@/lib/marketing-functions/http";
import { resolveMonthKey } from "@/lib/marketing-functions/months";
import { notifyMonthWithdrawn } from "@/lib/marketing-functions/notify";
import { withdrawMonth } from "@/lib/marketing-functions/service";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";
import { assertApiRateLimit, rateLimitIdentity } from "@/lib/security/api-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Product Manager takes his own submitted month back to Draft before anyone reviews it (owner,
// 2026-12-05: Dr. Ahmed submitted December before setting the statuses, and only a reviewer could undo
// it). His manager's bell is told the sheet no longer waits for her.
export async function POST(request: NextRequest) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;

    const access = await resolveAccessContext(request);
    await assertPermission(access, "marketing_functions", "update");
    await assertApiRateLimit({
      identifier: rateLimitIdentity({ actor: access.loginId ?? access.hrId, request }),
      limit: 20,
      scope: "marketing-functions:withdraw",
      windowMs: 60_000,
    });

    const body = await readJsonBody(request);
    const month = await withdrawMonth(access, resolveMonthKey(body.month, todayInCairo()));
    await afterResponse("marketing-functions:notify-withdrawn", () => notifyMonthWithdrawn(month));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return marketingFunctionsErrorResponse(error, "Failed to withdraw the month.");
  }
}
