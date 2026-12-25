import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext } from "@/lib/auth/server";
import { careKindFrom } from "@/lib/medical-insurance/nearest-care";
import { loadNearestCare } from "@/lib/medical-insurance/nearest-care-server";
import { medicalInsuranceErrorResponse } from "@/lib/medical-insurance/route-helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The hospitals or clinics nearest to one covered employee's home. It answers names and distances and never the home
 * itself, and asks for the employee record's own permission too, since a distance says something about where they live.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "medical_insurance", "read");
    await assertPermission(access, "employees", "read");
    const query = new URL(request.url).searchParams;
    return NextResponse.json(await loadNearestCare(query.get("employee") ?? "", careKindFrom(query.get("kind"))), { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return medicalInsuranceErrorResponse(error, "medical_insurance_nearest_care_failed");
  }
}
