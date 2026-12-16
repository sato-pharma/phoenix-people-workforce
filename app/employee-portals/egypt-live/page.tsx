import { redirect } from "next/navigation";

import { EgyptLiveWorkspace } from "@/components/egypt-live/egypt-live-workspace";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { isPortalTerritoryManagementRole } from "@/lib/territory-management/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Egypt Live for the District, Regional and National Sales Manager: the admin screen's own component, each
 * viewer's figures narrowed by the routes to their patch. A Medical Rep never reaches it — it draws other
 * people's days.
 */
export default async function EgyptLivePortalPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (!isPortalTerritoryManagementRole(access.role)) redirect(resolveLandingPathForRole(access.role));
  await assertPermission(access, "territory", "read");

  return (
    <EmployeePortalPageShell
      badge="Field Work"
      description="Sales, a day's visits and where people live, on one map."
      errorBoundaryTitle="Egypt Live unavailable"
      title="Egypt Live"
    >
      <EgyptLiveWorkspace />
    </EmployeePortalPageShell>
  );
}
