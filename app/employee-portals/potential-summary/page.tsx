import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { PotentialRanges } from "@/components/phoenix-crm/potential-ranges";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeNotVisited, loadPotentialRanges, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Potential summary in the portal (the CEO, 27 Dec 2026, through the owner): one product at a time, the medical reps
 * down the side, the ranges of prescriptions a month across the top, and how many customers each rep put in each.
 *
 * 🔴 A PAGE OF ITS OWN, NEVER A TAB OF THE PHOENIX CRM APP (Golden Rule #1): `canReadPotentialRanges` decides, here and
 * again inside the loader; anybody the CEO did not name is redirected rather than told the page exists.
 */
export default async function PotentialSummaryPortalPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/employee-portals");

  // Started beside the table and never waited for: the page draws, and who was not visited arrives after.
  const notVisited = loadPotentialRangeNotVisited(viewer);
  const page = await loadPotentialRanges(viewer);

  return (
    <EmployeePortalPageShell badge="CRM" title="Potential summary">
      <PotentialRanges basePath={POTENTIAL_RANGES_PATHS.portal} notVisited={notVisited} page={page} />
    </EmployeePortalPageShell>
  );
}
