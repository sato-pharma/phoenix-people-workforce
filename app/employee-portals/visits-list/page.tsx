import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { VisitsReportScreen } from "@/components/visits-list/visits-report-screen";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveFieldActivityAccess } from "@/lib/field-activity/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Visits Report, the PORTAL half — the National Sales, Regional, District, Product and Group Product
 * Managers. Same gate, same screen, same loader as the admin half; neither page decides anything the
 * other does not, so neither can drift into being wider.
 */
export default async function VisitsReportPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (!(await canAccess(access, "double_visit_analytics", "read"))) redirect(resolveLandingPathForRole(access.role));
  const resolved = await resolveFieldActivityAccess(access);
  if (!resolved) redirect(resolveLandingPathForRole(access.role));

  return (
    <EmployeePortalPageShell
      badge="Field Work"
      description="One person's visits over the dates you choose, optionally one brick or one list, on screen and as Excel."
      errorBoundaryTitle="Visits Report unavailable"
      title="Visits Report"
    >
      <VisitsReportScreen access={resolved} basePath="/employee-portals/visits-list" params={await searchParams} />
    </EmployeePortalPageShell>
  );
}
