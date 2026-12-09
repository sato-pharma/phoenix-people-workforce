import { redirect } from "next/navigation";

import { SatoslimDashboard, satoslimPeriodFromParams } from "@/components/admin/satoslim/satoslim-dashboard";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";

export const dynamic = "force-dynamic";

/**
 * Satoslim online sales — the admin-shell address (CEO, Finance Manager, Super Admin). The Marketing Manager, a
 * portal seat, reads the same dashboard at /employee-portals/satoslim. Confidential product: the gate is
 * canViewSatoslimDashboard (src/lib/satoslim-orders/access.ts).
 */
export default async function SatoslimDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  if (!canViewSatoslimDashboard(access.role, access.hrId)) redirect("/admin");
  const params = await searchParams;
  return <SatoslimDashboard role={access.role} hrId={access.hrId} period={satoslimPeriodFromParams(params)} basePath="/admin/satoslim" />;
}
