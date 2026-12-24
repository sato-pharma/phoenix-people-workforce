import { redirect } from "next/navigation";

import { SatoslimDashboard, satoslimPeriodFromParams } from "@/components/admin/satoslim/satoslim-dashboard";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canViewSatoslimDashboard } from "@/lib/satoslim-orders/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Satoslim online sales — the portal address, for the Marketing Manager and OF-0001 (portal seats). The CEO, the Finance
 * Manager and the Super Admin read the same dashboard at /admin/satoslim. Confidential product: the gate is
 * canViewSatoslimDashboard (src/lib/satoslim-orders/access.ts); every other portal seat is sent home.
 */
export default async function SatoslimPortalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  if (!canViewSatoslimDashboard(access.role, access.hrId)) redirect("/employee-portals");
  const params = await searchParams;
  return (
    <EmployeePortalPageShell
      badge="Sales"
      title="Satoslim online sales"
      description="Orders placed on the agency's Easy Orders store, copied into Phoenix every two minutes, with the returns from the agency's daily sheet. Value is the products' value, without shipping. Confidential: open to the CEO, the Finance Manager, the Marketing Manager, the Admin Assistant and the Super Admin only."
      errorBoundaryTitle="Satoslim online sales unavailable"
    >
      <SatoslimDashboard role={access.role} hrId={access.hrId} period={satoslimPeriodFromParams(params)} basePath="/employee-portals/satoslim" showHero={false} />
    </EmployeePortalPageShell>
  );
}
