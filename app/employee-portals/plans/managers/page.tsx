import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { ManagerSharedPlans } from "@/components/phoenix-crm/manager-shared-plans";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadSharedManagerPlans, mayOpenSharedPlans } from "@/lib/phoenix-crm/server/manager-plan-sharing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * Managers' plans (owner, 2026-12-13: "implement this", on Hossam Reda's email "Plan alignment"): the regional and
 * national sales managers', the product managers' and the Training Manager's approved weeks side by side, and the
 * Conflict Requests they send one another. The CEO, the Marketing Manager and the Super Admin read it too.
 * `mayOpenSharedPlans` gates the page and `loadSharedManagerPlans` gates the read again.
 */
export default async function ManagerSharedPlansPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (access.source === "guest") redirect("/login");
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !mayOpenSharedPlans(viewer)) redirect("/employee-portals");

  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const view = await loadSharedManagerPlans(viewer, { week: one("week"), line: one("line"), rsm: one("rsm"), dm: one("dm"), rep: one("rep") });
  return (
    <EmployeePortalPageShell
      badge="CRM"
      description="The sales, product and training managers' approved weeks side by side, and any week of any line, regional manager, district manager or rep: plan around them, or send a Conflict Request where you have the same person on the same day."
      title="Managers' Plans"
    >
      <ManagerSharedPlans view={view} />
    </EmployeePortalPageShell>
  );
}
