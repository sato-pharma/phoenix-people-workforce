import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { YounisScreen } from "@/components/younis/younis-screen";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveYounisAccess } from "@/lib/field-activity/access";
import { readsOwnYounis } from "@/lib/younis/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Younis, the PORTAL half — the National Sales, Regional, District, Product and Group Product Managers, the
 * Marketing and Training Managers, and the Medical Rep on his own month (YOUNIS_ROLES). Same screen and same loader as
 * the admin half. The gate is `resolveYounisAccess` alone, because the grant differs by role (`younisGrant`).
 */
export default async function YounisPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const resolved = await resolveYounisAccess(access);
  if (!resolved) redirect(resolveLandingPathForRole(access.role));

  return (
    <EmployeePortalPageShell
      badge="Field Work"
      description={
        readsOwnYounis(resolved)
          ? "Your month: every doctor on your list against every day, your visits against the grade and the days between them, on screen and as Excel."
          : "One rep's month: every doctor against every day, the visits against the grade and the days between them, on screen and as Excel."
      }
      errorBoundaryTitle="Younis unavailable"
      title="Younis"
    >
      <YounisScreen access={resolved} basePath="/employee-portals/younis" params={await searchParams} />
    </EmployeePortalPageShell>
  );
}
