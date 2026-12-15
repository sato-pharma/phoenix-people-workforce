import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { loadPharmaciesNearDoctor } from "@/lib/marketing-requests/nearby-pharmacies-service";
import { assertMarketingRequestAccess } from "@/lib/marketing-requests/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Customer Validation's "Pharmacies within 2 km" (owner, 2026-12-15): the pharmacies around the doctor
 * picked from `?area=` and `?doctor=`. The doctor is re-checked inside the viewer's reach. Read-only.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    assertMarketingRequestAccess(access);
    const params = new URL(request.url).searchParams;
    return NextResponse.json(
      await loadPharmaciesNearDoctor(access, { areaSeatId: params.get("area"), crmCustomerId: params.get("doctor") }),
    );
  } catch (error) {
    const apiError = toApiError(error, "Could not load the pharmacies near this doctor.");
    return NextResponse.json({ error: apiError.code, message: apiError.message }, { status: apiError.status });
  }
}
