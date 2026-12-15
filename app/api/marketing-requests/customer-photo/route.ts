import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import { toApiError } from "@/lib/http/api-errors";
import { getMarketingCustomerPhoto } from "@/lib/marketing-requests/customer-photo-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signboard photo of one customer, for the person raising a marketing request for him.
 * Read-only. Who may see which customer is decided in the service (`getMarketingCustomerPhoto`).
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const customerId = new URL(request.url).searchParams.get("customerId") ?? "";
    return NextResponse.json({ photo: await getMarketingCustomerPhoto(access, customerId) });
  } catch (error) {
    const apiError = toApiError(error, "Could not load the customer's photo.");
    return NextResponse.json({ error: apiError.code, message: apiError.message }, { status: apiError.status });
  }
}
