import { redirect } from "next/navigation";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { EgyptLiveWorkspace } from "@/components/egypt-live/egypt-live-workspace";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAuthenticatedPageAccess } from "@/lib/auth/page-access";
import { guardSeatPage } from "@/lib/auth/seat-page-guard";
import { isPortalTerritoryManagementRole } from "@/lib/territory-management/service";

export const dynamic = "force-dynamic";

/** Egypt Live in the admin shell. The three field managers have their own twin in the portal. */
export default async function EgyptLivePage() {
  const access = await resolveAuthenticatedPageAccess();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect(isPortalTerritoryManagementRole(access.role) ? "/employee-portals/egypt-live" : resolveLandingPathForRole(access.role));
  }
  // The Talent Acquisition seat reads the territory map (owner, 2026-12-17) but was not given Egypt Live.
  guardSeatPage(access, "/sales/egypt-live");
  await assertPermission(access, "territory", "read");

  return (
    <div className="space-y-4">
      <AdminPageHero description="Sales, a day's visits and where people live, on one map." eyebrow="Sales" title="Egypt Live" />
      <EgyptLiveWorkspace />
    </div>
  );
}
