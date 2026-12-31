// Marketing ROI Report — the server read behind "Extra sales". See roi-lift.ts for what it means.
//
// Company-wide readers only: the figures cover every request, so a role that sees part of the requests in ROI
// Tracking gets no answer here rather than a wider one. Confidential products are left out for everyone, as the
// ROI report leaves them out by default. The last month compared is the newest one PUBLISHED on every line.

import type { AccessContext } from "@/lib/auth/permissions";
import { RESTRICTED_PRODUCT_CODES } from "@/lib/sales/access-scope";
import { buildSalesLift, LIFT_WINDOW_MONTHS, type SalesLift, type SalesLiftRaw } from "@/lib/marketing-requests/roi-lift";
import { resolveRoiStatusScope } from "@/lib/marketing-requests/roi-report-service";
import { companyMarketingRoles } from "@/lib/marketing-requests/service";
import { loadSalesReleaseKeys, newestCompanyPublishedPeriod } from "@/lib/sales/unpublished-sales-access";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

export function readsMarketingSalesLift(access: Pick<AccessContext, "role" | "scope">): boolean {
  return access.scope === "system" || companyMarketingRoles.has(access.role);
}

export async function getMarketingSalesLift(access: AccessContext): Promise<SalesLift> {
  if (!readsMarketingSalesLift(access)) {
    throw new Error("Forbidden: this view covers every marketing request in the company.");
  }
  const lastPeriod = newestCompanyPublishedPeriod(await loadSalesReleaseKeys());
  if (!lastPeriod) return buildSalesLift(null, "");
  const { data, error } = await getSupabaseAdmin().rpc("phx_marketing_sales_lift", {
    p_exclude_codes: RESTRICTED_PRODUCT_CODES.map((code) => code.toUpperCase()),
    p_last_period: lastPeriod,
    p_statuses: resolveRoiStatusScope([]),
    p_window_months: LIFT_WINDOW_MONTHS,
  });
  if (error) throw toQueryError(error);
  return buildSalesLift(data as SalesLiftRaw | null, lastPeriod);
}
