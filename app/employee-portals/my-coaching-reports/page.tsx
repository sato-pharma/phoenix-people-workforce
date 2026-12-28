import { redirect } from "next/navigation";

import { MyCoachingReportsList } from "@/components/coaching/rep-development/my-coaching-reports";
import { EmployeePortalEmptyState, EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { writesFieldCoachingReports } from "@/lib/coaching/rep-development/access";
import { myCoachingReportsTitle } from "@/lib/coaching/rep-development/my-reports";
import { getMyCoachingReports } from "@/lib/coaching/rep-development/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The Field Coaching Reports the viewer wrote, and where each one stands (owner, 28 Dec 2026): for the
// District Manager and the Training Manager, the two who write one. Nobody else has a list here.

export default async function MyCoachingReportsPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (!writesFieldCoachingReports(access) || !(await canAccess(access, "rep_development", "read"))) {
    return (
      <EmployeePortalEmptyState
        message="This list is for the District Managers and the Training Manager, who write Field Coaching Reports."
        title="My Coaching Reports unavailable"
      />
    );
  }

  const data = await getMyCoachingReports(access);
  return (
    <EmployeePortalPageShell
      badge="Field Coaching"
      description="The Field Coaching Reports you submitted, who has acknowledged each one and who it is waiting for."
      errorBoundaryTitle="My Coaching Reports is unavailable"
      title={myCoachingReportsTitle}
    >
      <MyCoachingReportsList data={data} />
    </EmployeePortalPageShell>
  );
}
