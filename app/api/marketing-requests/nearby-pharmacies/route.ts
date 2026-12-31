import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { countPharmaciesNearDoctors, loadPharmaciesNearDoctor } from "@/lib/marketing-requests/nearby-pharmacies-service";
import { searchPharmacies } from "@/lib/marketing-requests/pharmacy-search-service";
import { assertMarketingRequestAccess } from "@/lib/marketing-requests/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Customer Validation's pharmacies for the doctor picked from `?area=` and `?doctor=`: the ones on Customer potential
 * (owner, 24 Dec 2026) and the ones within 2 km (2026-12-15). With `?q=`, any pharmacy by its name or its code
 * (24 Dec 2026). With neither, how many each validated doctor of the area has, for the list itself. The area and the
 * doctor are re-checked inside the viewer's reach. Read-only.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    assertMarketingRequestAccess(access);
    const params = new URL(request.url).searchParams;
    const areaSeatId = params.get("area");
    const crmCustomerId = params.get("doctor");
    if (params.has("q")) return NextResponse.json(await searchPharmacies(access, { areaSeatId, crmCustomerId, query: params.get("q") }));
    return NextResponse.json(
      params.has("doctor")
        ? await loadPharmaciesNearDoctor(access, { areaSeatId, crmCustomerId })
        : await countPharmaciesNearDoctors(access, { areaSeatId }),
    );
  } catch (error) {
    const apiError = toApiError(error, "Could not load the pharmacies near this doctor.");
    return NextResponse.json({ error: apiError.code, message: apiError.message }, { status: apiError.status });
  }
}
