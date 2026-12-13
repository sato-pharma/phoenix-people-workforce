import Link from "next/link";
import { redirect } from "next/navigation";

import { PlanningCalendar } from "@/components/employee-portal/planning-calendar";
import {
  EmployeePortalEmptyState,
  EmployeePortalPageShell,
} from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { currentCairoDateParts } from "@/lib/i18n/format";
import { logPortalFailure } from "@/lib/observability/portal-logging";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { mayOpenSharedPlans } from "@/lib/phoenix-crm/server/manager-plan-sharing";
import { getSharedPlanningCalendarWorkspace } from "@/lib/weekly-planning/calendar-service";
import { canExportPlanningCalendar } from "@/lib/weekly-planning/calendar";

export const dynamic = "force-dynamic";

export default async function EmployeePlanningCalendarPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) {
    redirect("/login");
  }
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/overview");
  }
  if (!await canAccess(access, "weekly_plans", "read")) {
    return (
      <EmployeePortalEmptyState
        message="Your position is not enabled for weekly/monthly planning."
        title="Planning Calendar Unavailable"
      />
    );
  }

  const { year, month } = currentCairoDateParts();
  let workspace = null;
  try {
    workspace = await getSharedPlanningCalendarWorkspace(access, year, month);
  } catch (error) {
    logPortalFailure(
      { route: "/employee-portals/plans/calendar", module: "weekly_plans", role: access.role, hrId: access.hrId },
      error,
    );
  }

  // Managers' plans (owner, 2026-12-13, Hossam Reda's "Plan alignment"): the sales, product and training managers'
  // approved weeks, for the circle only. The href is written out so the reachability sweep sees the link. A viewer Phoenix CRM cannot resolve simply has no button.
  const sharedPlans = (await canAccess(access, "phoenix_crm", "read"))
    ? await resolvePhoenixCrmViewer(access).then(mayOpenSharedPlans).catch(() => false)
    : false;

  return (
    <EmployeePortalPageShell
      badge="Planning Calendar"
      description="Submitted plan activity, national vacations, and same-line Medical Rep warnings in one shared calendar."
      title="Planning Calendar"
    >
      {sharedPlans ? (
        <div className="mb-4">
          <Link
            className="inline-flex items-center border border-slate-900 bg-slate-900 px-4 py-2 text-phx-sm font-black uppercase tracking-[0.1em] text-white hover:bg-slate-800"
            href="/employee-portals/plans/managers"
          >
            {"Managers' plans"}
          </Link>
        </div>
      ) : null}
      {workspace ? (
        <PlanningCalendar canExport={canExportPlanningCalendar(access.role)} initialWorkspace={workspace} />
      ) : (
        <EmployeePortalEmptyState
          message="We could not load the planning calendar right now. Please refresh in a moment."
          title="Planning Calendar Unavailable"
        />
      )}
    </EmployeePortalPageShell>
  );
}
