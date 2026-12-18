import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { CustomerPotentialBoardView } from "@/components/phoenix-crm/customer-potential-board-view";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { readPotentialQuery } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialBoard, POTENTIAL_BOARD_PATHS } from "@/lib/phoenix-crm/server/customer-potential-board";
import { loadPotentialDashboard } from "@/lib/phoenix-crm/server/potential-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Customer potential dashboard in the portal (owner, 13 and 17 Dec 2026), a summary of the reader's teams and
 * the detailed list behind it: a sales manager reads his own team; the CEO, SFE, the Training Manager, the Marketing
 * Manager and the product people read theirs (`potentialBoardAudience`). Read only — the rep fills each customer's
 * potential and pharmacies on the customer's own page.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): anybody the owner did not name is
 * redirected rather than told the page exists.
 */
export default async function CustomerPotentialPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialBoard(viewer)) redirect("/employee-portals");

  const dashboard = await loadPotentialDashboard(viewer, readPotentialQuery(await searchParams));

  return (
    <EmployeePortalPageShell
      badge="CRM"
      description="How far each rep has come with the PM customers: the pharmacies linked, the potential filled and the prescriptions a month. Summary adds up the districts and the reps; Detailed lists every customer. Press a day, several days or a period to see what was added in it."
      title="Customer potential"
    >
      <CustomerPotentialBoardView dashboard={dashboard} exportHref={POTENTIAL_BOARD_PATHS.export} />
    </EmployeePortalPageShell>
  );
}
