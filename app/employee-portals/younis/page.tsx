import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { YounisScreen } from "@/components/younis/younis-screen";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveYounisAccess } from "@/lib/field-activity/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Younis, the PORTAL half — the National Sales, Regional, District, Product and Group Product Managers, and the
 * Marketing and Training Managers (YOUNIS_ROLES). Same gate,
 * same screen, same loader as the admin half; neither page decides anything the other does not.
 */
export default async function YounisPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (!(await canAccess(access, "double_visit_analytics", "read"))) redirect(resolveLandingPathForRole(access.role));
  const resolved = await resolveYounisAccess(access);
  if (!resolved) redirect(resolveLandingPathForRole(access.role));

  return (
    <EmployeePortalPageShell
      badge="Field Work"
      description="One rep's month: every doctor against every day, the visits against the grade and the days between them, on screen and as Excel."
      errorBoundaryTitle="Younis unavailable"
      title="Younis"
    >
      <YounisScreen access={resolved} basePath="/employee-portals/younis" params={await searchParams} />
    </EmployeePortalPageShell>
  );
}
