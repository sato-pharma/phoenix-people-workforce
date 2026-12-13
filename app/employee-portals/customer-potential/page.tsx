import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { CustomerPotentialBoardView } from "@/components/phoenix-crm/customer-potential-board-view";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialBoard, loadPotentialBoard, POTENTIAL_BOARD_PATHS } from "@/lib/phoenix-crm/server/customer-potential-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Customer potential board in the portal (owner, 13 Dec 2026): a district manager reads his own team; the
 * Training Manager, the Marketing Manager and the product people read theirs (`potentialBoardAudience`). Read
 * only — the rep fills each customer's potential and pharmacies on the customer's own page.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): anybody the owner did not name is
 * redirected rather than told the page exists.
 */
export default async function CustomerPotentialPortalPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialBoard(viewer)) redirect("/employee-portals");

  const view = await loadPotentialBoard(viewer);

  return (
    <EmployeePortalPageShell
      badge="CRM"
      description="Each PM customer's prescriptions a month per product, as the rep set them, and the pharmacies linked to each customer. By pharmacy adds up every customer linked to the same pharmacy."
      title="Customer potential"
    >
      <CustomerPotentialBoardView exportHref={POTENTIAL_BOARD_PATHS.export} view={view} />
    </EmployeePortalPageShell>
  );
}
