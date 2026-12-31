import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { VisitSideEffectsView } from "@/components/report-it/visit-side-effects-view";
import { resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { commentFindsForPage, decidedCommentFindsForPage } from "@/lib/report-it/comment-finds";
import { canViewAllReports } from "@/lib/report-it/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Visit Side Effects (owner, 31 Dec 2026): the page of whoever holds the Report It desk for side effects written in
 * visit comments. The hourly scan adds each new one by itself (`runCommentSafetyScan`) and tells them on the bell
 * and by email. Anybody else is sent home rather than told the page exists; the admin copy is on /admin/report-it.
 */
export default async function VisitSideEffectsPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.hrId) redirect("/login");
  if (!(await canViewAllReports(access))) redirect("/employee-portals");
  if (resolveNavigationMode(access) !== "employee-portal") redirect("/admin/report-it#visit-comments");

  const [finds, decided] = await Promise.all([commentFindsForPage(access), decidedCommentFindsForPage(access)]);

  return (
    <EmployeePortalPageShell
      badge="Pharmacovigilance"
      description="Phoenix reads every new visit comment, the reps' and the managers', once an hour. One that may describe a side effect is added here by itself, and you are told on the bell and by email."
      errorBoundaryTitle="Visit Side Effects unavailable"
      title="Visit Side Effects"
    >
      <VisitSideEffectsView decided={decided} finds={finds} />
    </EmployeePortalPageShell>
  );
}
