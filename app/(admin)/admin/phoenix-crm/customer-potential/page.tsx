import { redirect } from "next/navigation";
import { Pill } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { CustomerPotentialBoardView } from "@/components/phoenix-crm/customer-potential-board-view";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialBoard, loadPotentialBoard, POTENTIAL_BOARD_PATHS } from "@/lib/phoenix-crm/server/customer-potential-board";

export const dynamic = "force-dynamic";

/**
 * The Customer potential board (owner, 13 Dec 2026): every validated PM customer's prescriptions a month per
 * product and the pharmacies linked to him, then the same pharmacies with every linked customer's potential added
 * up. Read only; the Excel file holds the same board. The portal's copy is `/employee-portals/customer-potential`.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): `canReadPotentialBoard` decides, here
 * and again inside the loader; anybody else is redirected rather than told the page exists.
 */
export default async function PhoenixCrmCustomerPotentialPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialBoard(viewer)) redirect("/admin");

  const view = await loadPotentialBoard(viewer);

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Each PM customer's prescriptions a month per product, as the rep set them, and the pharmacies linked to each customer. By pharmacy adds up every customer linked to the same pharmacy."
        eyebrow="CRM"
        icon={<Pill className="h-3.5 w-3.5" />}
        title="Customer potential"
      />
      <CustomerPotentialBoardView exportHref={POTENTIAL_BOARD_PATHS.export} view={view} />
    </div>
  );
}
