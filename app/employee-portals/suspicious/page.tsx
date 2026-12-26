import { redirect } from "next/navigation";

import { SuspiciousVisitsView } from "@/components/admin/suspicious-visits-view";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadSuspiciousVisits, loadSuspiciousVisits } from "@/lib/phoenix-crm/server/suspicious-visits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Suspicious, a manager's copy (owner, 26 Dec 2026): the blocked visits that were sent to this manager and nobody else's.
 * `canReadSuspiciousVisits` decides, and anybody else is redirected rather than told the page exists.
 */
export default async function TeamSuspiciousPage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadSuspiciousVisits(viewer)) redirect("/employee-portals");

  const rows = await loadSuspiciousVisits(viewer);

  return (
    <EmployeePortalPageShell
      badge="CRM"
      description="Visits Phoenix blocked because the phone sent a fake location, and sent to you: the direct manager from a rep's second attempt, the National Sales Manager from the third."
      title="Suspicious"
    >
      <SuspiciousVisitsView rows={rows} />
    </EmployeePortalPageShell>
  );
}
