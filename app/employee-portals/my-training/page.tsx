import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { MyTrainingWorkspace } from "@/components/training-courses/my-training-workspace";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { loadMyCourse } from "@/lib/training-courses/service";

export const dynamic = "force-dynamic";

/**
 * My Training: the video, the assessment and the certificate of the first month (owner, 27 Dec 2026). The door is the day the
 * person joined (takesCourse), or being put on it by name; the QPPV and Human Resources open it as a new joiner sees it, and
 * nothing they do is saved.
 */
export default async function MyTrainingPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.hrId) redirect("/login");
  const course = await loadMyCourse(access);
  if (!course) redirect("/employee-portals");

  return (
    <EmployeePortalPageShell badge="My Work" errorBoundaryTitle="My Training unavailable" title="My Training">
      <MyTrainingWorkspace course={course} />
    </EmployeePortalPageShell>
  );
}
