import { redirect } from "next/navigation";

import { PlansHistory } from "@/components/employee-portal/plans-history";
import { PlansWorkspace } from "@/components/employee-portal/plans-workspace";
import {
  EmployeePortalEmptyState,
  EmployeePortalPageShell,
} from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { hrIdsMatch } from "@/lib/hr-id";
import { getEmployeePlansWorkspace, loadOwnPlanHistory, type EmployeePlan } from "@/lib/weekly-planning/service";

export const dynamic = "force-dynamic";

function OwnPlanHistory({ openPlanId, plans }: { openPlanId: string | null; plans: EmployeePlan[] }) {
  return (
    <EmployeePortalPageShell
      badge="Planning"
      description="The plans you filed here before weekly plans moved to Phoenix CRM. They are kept to read only."
      title="Weekly / Monthly Plan history"
    >
      <PlansHistory openPlanId={openPlanId} plans={plans} />
    </EmployeePortalPageShell>
  );
}

export default async function PlansPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[] }>;
}) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) {
    redirect("/login");
  }
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/overview");
  }

  const canReadProfile = await canAccess(access, "employee_profile", "read");
  const canReadPlans = await canAccess(access, "weekly_plans", "read");
  if (
    !canReadProfile ||
    (!canReadPlans && access.role !== "CEO" && access.role !== "Super Admin")
  ) {
    return (
      <EmployeePortalEmptyState
        message="Your position is not enabled for weekly/monthly planning."
        title="Planning Unavailable"
      />
    );
  }

  const params = await searchParams;
  const selectedPlanId = Array.isArray(params.plan) ? params.plan[0] : params.plan;
  // Everyone plans in Phoenix CRM now (DR-02, owner, 14 Nov 2026 — legacy-closed.ts). This page stays open as
  // the HISTORY of the plans each person filed here before, to read only (the owner's words for the first
  // managers who moved, 2026-10-17: "only able to see their historical plans").
  const ownPlans = await loadOwnPlanHistory(access);
  if (ownPlans && (!selectedPlanId || ownPlans.some((plan) => plan.id === selectedPlanId))) {
    return <OwnPlanHistory openPlanId={selectedPlanId ?? null} plans={ownPlans} />;
  }

  // A link to somebody ELSE's plan (an approver's notice) still opens the full review workspace, and only that
  // waits for it: it reads the company's plans and scores his own. A plan he may not see leaves him on his history.
  const workspace = await getEmployeePlansWorkspace(access);
  const reviewsSomeoneElse = workspace.plans.some(
    (plan) => plan.id === selectedPlanId && !hrIdsMatch(plan.employeeHrId, access.hrId),
  );
  if (ownPlans && !reviewsSomeoneElse) {
    return <OwnPlanHistory openPlanId={null} plans={ownPlans} />;
  }

  return (
    <EmployeePortalPageShell
      badge="Planning"
      description="Submit structured weekly and monthly plans and route approvals through your manager, CEO, and HR."
      title="Weekly / Monthly Plan"
    >
      <PlansWorkspace
        access={access}
        initialWorkspace={workspace}
        selectedPlanId={selectedPlanId ?? null}
      />
    </EmployeePortalPageShell>
  );
}
