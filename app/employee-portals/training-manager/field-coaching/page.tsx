import { redirect } from "next/navigation";

import { CoachingReportsCenter } from "@/components/coaching/coaching-reports-center";
import {
  EmployeePortalActionBar,
  EmployeePortalActionLink,
  EmployeePortalEmptyState,
  EmployeePortalPageShell,
} from "@/components/employee-portal/enterprise-shell";
import {
  canAccess,
  canManageCoachingReports,
  normalizeHrId,
  resolveNavigationMode,
} from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canOpenRepDevelopmentTeam } from "@/lib/coaching/rep-development/access";
import {
  buildCoachingReportsFilterOptions,
  defaultCoachingReportPeople,
  filterCoachingReportsByPeople,
} from "@/lib/coaching/report-people";
import { canOpenSkillsSurvey } from "@/lib/coaching/skills-survey/access";
import { getCoachingReports } from "@/lib/coaching/service";
import type { CoachingReportSummaryRow } from "@/lib/coaching/types";

export const dynamic = "force-dynamic";

const repDevelopmentHref = "/employee-portals/rep-development";
const skillsSurveyHref = "/employee-portals/coaching-skills-survey";
const fieldCoachingHref = "/employee-portals/training-manager/field-coaching";
const archivedCoachingHref = "/employee-portals/training-manager/field-coaching/archived";

export default async function TrainingManagerFieldCoachingReportsPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) {
    redirect("/login");
  }
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/overview");
  }
  if (access.role !== "Training Manager") {
    redirect("/employee-portals");
  }

  if (!(await canAccess(access, "coaching", "read"))) {
    return (
      <EmployeePortalEmptyState
        message="Your account is not authorized to view Training Manager field coaching."
        title="Coaching Access Unavailable"
      />
    );
  }

  const coachHrId = normalizeHrId(access.hrId);
  if (!coachHrId) {
    return (
      <EmployeePortalEmptyState
        message="This Training Manager account needs a linked HR ID before field coaching reports can be loaded."
        title="Training Manager Profile Unlinked"
      />
    );
  }

  let reports: CoachingReportSummaryRow[] = [];
  try {
    // Every coach's reports, predecessors included (owner, 2026-10-24): a Training Manager reads the
    // whole field-coaching history for reference, so the list is no longer locked to her own HR_ID.
    reports = await getCoachingReports({}, access);
  } catch {
    return (
      <EmployeePortalEmptyState
        message="Unable to load Training Manager field coaching reports. Please try again later."
        title="Field Coaching Unavailable"
      />
    );
  }

  // The old coaching form takes no new reports (owner, 2026-10-31); its button now opens the survey.
  const showSkillsSurveyLink =
    canOpenSkillsSurvey(access) && (await canAccess(access, "coaching_skills_survey", "read"));
  const showRepDevelopmentLink =
    canOpenRepDevelopmentTeam(access) && (await canAccess(access, "rep_development", "read"));
  const canExport =
    canManageCoachingReports(access) ||
    (await canAccess(access, "coaching", "export"));

  return (
    <EmployeePortalPageShell
      badge="Coaching"
      description="The earlier field coaching reports, kept to read. New reports are written in Rep Development."
      title="Field Coaching"
    >
      <EmployeePortalActionBar
        actions={
          <>
            {showRepDevelopmentLink ? <EmployeePortalActionLink href={repDevelopmentHref} label="Rep Development" /> : null}
            {showSkillsSurveyLink ? <EmployeePortalActionLink href={skillsSurveyHref} label="Team Coaching Skills Survey" /> : null}
            <EmployeePortalActionLink href={archivedCoachingHref} label="Resigned Evaluations" />
          </>
        }
      />

      <CoachingReportsCenter
        canExport={canExport}
        detailHrefBase={fieldCoachingHref}
        filterOptions={buildCoachingReportsFilterOptions(reports)}
        initialReports={filterCoachingReportsByPeople(reports, defaultCoachingReportPeople)}
      />
    </EmployeePortalPageShell>
  );
}
