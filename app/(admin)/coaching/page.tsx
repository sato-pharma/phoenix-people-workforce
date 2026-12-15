import { ClipboardCheck, ListChecks } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import {
  AdminInsightChip,
  AdminPageHero,
} from "@/components/admin/admin-design-system";
import { CoachingReportsCenter } from "@/components/coaching/coaching-reports-center";
import {
  canAccess,
  canManageCoachingReports,
  type AccessContext,
} from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import {
  buildCoachingReportsFilterOptions,
  defaultCoachingReportPeople,
  filterCoachingReportsByPeople,
} from "@/lib/coaching/report-people";
import { canOpenSkillsSurvey } from "@/lib/coaching/skills-survey/access";
import { getCoachingReports } from "@/lib/coaching/service";

export const dynamic = "force-dynamic";

function isEmployeePortalRole(access: AccessContext) {
  return access.role === "Employee" || access.role === "Medical Rep";
}

export default async function CoachingReportsPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) {
    redirect("/login");
  }
  if (access.role === "Training Manager") {
    redirect("/employee-portals/training-manager/field-coaching");
  }
  if (isEmployeePortalRole(access)) {
    redirect("/employee-portals/coaching");
  }
  if (!(await canAccess(access, "coaching", "read"))) {
    redirect("/admin/access");
  }

  // The old coaching form takes no new reports (owner, 2026-10-31); its button now opens the survey.
  const showSkillsSurveyLink =
    canOpenSkillsSurvey(access) && (await canAccess(access, "coaching_skills_survey", "read"));
  const canExport =
    canManageCoachingReports(access) ||
    (await canAccess(access, "coaching", "export"));
  const reports = await getCoachingReports({}, access);

  return (
    <div className="space-y-6">
      <AdminPageHero
        actions={
            showSkillsSurveyLink ? (
              <Link
                className="inline-flex items-center justify-center gap-2 rounded-full bg-phx-accent px-5 py-2.5 text-sm font-black text-white shadow-[0_18px_42px_rgba(249,115,22,0.22)] transition hover:bg-phx-accent-hover"
                href="/coaching/skills-survey"
              >
                <ListChecks className="h-4 w-4" />
                Team Coaching Skills Survey
              </Link>
            ) : null
          }
          badges={
            <div className="flex flex-wrap gap-2">
              <AdminInsightChip>Reports Center</AdminInsightChip>
              <AdminInsightChip tone="orange">Field Excellence</AdminInsightChip>
              <AdminInsightChip tone="slate">Read-only review workspace</AdminInsightChip>
            </div>
          }
          description="Review field coaching reports, filter by employee context, and inspect scoring outcomes without changing submitted coaching data."
          eyebrow="Coaching"
          icon={<ClipboardCheck className="h-3.5 w-3.5" />}
          title="Field Coaching"
        />

        <CoachingReportsCenter
          canExport={canExport}
          filterOptions={buildCoachingReportsFilterOptions(reports)}
          initialReports={filterCoachingReportsByPeople(reports, defaultCoachingReportPeople)}
          lockedCoachHrId={null}
          lockedCoachLabel={null}
        />
    </div>
  );
}
