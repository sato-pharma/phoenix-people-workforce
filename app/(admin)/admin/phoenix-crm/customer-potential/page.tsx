import { redirect } from "next/navigation";
import { Pill } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { CustomerPotentialBoardView } from "@/components/phoenix-crm/customer-potential-board-view";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { readPotentialQuery } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialBoard, POTENTIAL_BOARD_PATHS } from "@/lib/phoenix-crm/server/customer-potential-board";
import { loadPotentialDashboard } from "@/lib/phoenix-crm/server/potential-dashboard";

export const dynamic = "force-dynamic";

/**
 * The Customer potential dashboard (the board of 13 Dec 2026; owner, 17 Dec 2026: "a dashboard for everydm and above
 * … summarizef view and detailed one"): a summary by line, district and rep, and every customer behind it. Read only;
 * the Excel file holds the same figures. The portal's copy is `/employee-portals/customer-potential`.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): `canReadPotentialBoard` decides, here
 * and again inside the loader; anybody else is redirected rather than told the page exists.
 */
export default async function PhoenixCrmCustomerPotentialPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialBoard(viewer)) redirect("/admin");

  const dashboard = await loadPotentialDashboard(viewer, readPotentialQuery(await searchParams));

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="How far each rep has come with the PM customers: the pharmacies linked, the potential filled and the prescriptions a month. Summary adds up the districts and the reps; Detailed lists every customer. Press a day, several days or a period to see what was added in it."
        eyebrow="CRM"
        icon={<Pill className="h-3.5 w-3.5" />}
        title="Customer potential"
      />
      <CrmSurfaceProvider surface="admin">
        <CustomerPotentialBoardView dashboard={dashboard} exportHref={POTENTIAL_BOARD_PATHS.export} />
      </CrmSurfaceProvider>
    </div>
  );
}
