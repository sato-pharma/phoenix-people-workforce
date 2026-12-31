import { NextResponse } from "next/server";

import { satoslimApiError, satoslimWhatsAppForbidden } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { resolveAccessContext } from "@/lib/auth/server";
import { readSatoslimReorderForecast } from "@/lib/satoslim-orders/whatsapp/reorder";
import { loadSatoslimSettings } from "@/lib/satoslim-orders/whatsapp/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * How many buyers the reorder reminder would message in the next 30 days under the saved daily limit, and what Meta would
 * charge. Two figures and no buyer; reads only. Super Admin only.
 */
export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    const forbidden = satoslimWhatsAppForbidden(access);
    if (forbidden) return forbidden;
    const { reorderDailyCap } = await loadSatoslimSettings();
    return NextResponse.json({ cap: reorderDailyCap, ...(await readSatoslimReorderForecast(reorderDailyCap)) });
  } catch (error) {
    return satoslimApiError(error, "The buyers due a reminder could not be counted.");
  }
}
