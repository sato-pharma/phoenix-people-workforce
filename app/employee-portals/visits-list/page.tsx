import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { VisitsReportScreen } from "@/components/visits-list/visits-report-screen";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveVisitsReportAccess } from "@/lib/field-activity/access";
import { readsOwnVisits } from "@/lib/visits-list/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Visits Report, the PORTAL half — the National Sales, Regional, District, Product and Group Product
 * Managers over their own people, and the Medical Rep on his own visits. Same screen and same loader as the
 * admin half. The gate is `resolveVisitsReportAccess` alone, because the grant differs by role (`younisGrant`).
 */
export default async function VisitsReportPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const resolved = await resolveVisitsReportAccess(access);
  if (!resolved) redirect(resolveLandingPathForRole(access.role));

  return (
    <EmployeePortalPageShell
      badge="Field Work"
      description={
        readsOwnVisits(resolved)
          ? "Your visits, day by day, over the dates you choose: every customer, what you discussed and what comes next, on screen and as Excel."
          : "One person's visits, day by day, over the dates you choose: every customer, what was discussed and what comes next, on screen and as Excel."
      }
      errorBoundaryTitle="Visits Report unavailable"
      title="Visits Report"
    >
      <VisitsReportScreen access={resolved} basePath="/employee-portals/visits-list" params={await searchParams} />
    </EmployeePortalPageShell>
  );
}
