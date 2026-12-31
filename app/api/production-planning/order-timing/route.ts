import { NextResponse } from "next/server";

import { resolveAccessContext } from "@/lib/auth/server";
import {
  PRODUCTION_PLANNING_CACHE_HEADERS,
  productionPlanningErrorResponse,
} from "@/lib/production-planning/http";
import { getProductionOrderTiming, saveProductionOrderTiming } from "@/lib/production-planning/order-timing-service";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** When each raw material of one product has to be ordered, at the pace the closings show. */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const productId = new URL(request.url).searchParams.get("productId");
    const timing = await getProductionOrderTiming(access, { productId });
    return NextResponse.json(timing, { headers: PRODUCTION_PLANNING_CACHE_HEADERS });
  } catch (error) {
    return productionPlanningErrorResponse(error, "Could not work out when to order.");
  }
}

/** The product's code in the monthly closing, and the safety days. */
export async function POST(request: Request) {
  const csrf = assertSameOriginMutation(request);
  if (csrf) return csrf;
  try {
    const access = await resolveAccessContext(request);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return NextResponse.json(await saveProductionOrderTiming(access, body));
  } catch (error) {
    return productionPlanningErrorResponse(error, "Could not save the order timing settings.");
  }
}
