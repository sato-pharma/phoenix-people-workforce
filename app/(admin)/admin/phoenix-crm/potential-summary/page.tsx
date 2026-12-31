import { redirect } from "next/navigation";
import { TableProperties } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { PotentialRanges } from "@/components/phoenix-crm/potential-ranges";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeNotVisited, loadPotentialRanges, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const dynamic = "force-dynamic";

/**
 * The Potential summary (the CEO, 27 Dec 2026, through the owner). The portal's copy is `/employee-portals/potential-summary`.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): `canReadPotentialRanges` decides, here and
 * again inside the loader; anybody else is redirected rather than told the page exists.
 */
export default async function PotentialSummaryAdminPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/admin");

  // Started beside the table and never waited for: the page draws, and who was not visited arrives after.
  const notVisited = loadPotentialRangeNotVisited(viewer);
  const page = await loadPotentialRanges(viewer);

  return (
    <div className="space-y-5">
      <AdminPageHero eyebrow="CRM" icon={<TableProperties className="h-3.5 w-3.5" />} title="Potential summary" />
      <CrmSurfaceProvider surface="admin">
        <PotentialRanges basePath={POTENTIAL_RANGES_PATHS.admin} notVisited={notVisited} page={page} />
      </CrmSurfaceProvider>
    </div>
  );
}
