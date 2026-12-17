import { redirect } from "next/navigation";
import { TrendingUp } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { PotentialSalesView } from "@/components/phoenix-crm/potential-sales-view";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { readPotentialSalesQuery } from "@/lib/phoenix-crm/potential-sales-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialSales, loadPotentialSales } from "@/lib/phoenix-crm/server/potential-sales";

export const dynamic = "force-dynamic";

/**
 * Potential vs sales (owner, 17 Dec 2026): each customer's prescriptions a month as a target in boxes against what his
 * linked pharmacies bought in the published closing, month by month from July 2026. The portal's copy is
 * `/employee-portals/potential-sales`.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): `canReadPotentialSales` decides, here and
 * again inside the loader; anybody else is redirected rather than told the page exists.
 */
export default async function PhoenixCrmPotentialSalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialSales(viewer)) redirect("/admin");

  const page = await loadPotentialSales(viewer, readPotentialSalesQuery(await searchParams));

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Each customer's prescriptions a month are the target in boxes. Here they stand against what the linked pharmacies bought in the published closing, month by month from July 2026, with the customer's share of the rep's sales. In CNS a switch adds each pharmacy's share of the area's Office; off, it is the pharmacy's own invoiced sales."
        eyebrow="CRM"
        icon={<TrendingUp className="h-3.5 w-3.5" />}
        title="Potential vs sales"
      />
      <CrmSurfaceProvider surface="admin">
        <PotentialSalesView page={page} />
      </CrmSurfaceProvider>
    </div>
  );
}
