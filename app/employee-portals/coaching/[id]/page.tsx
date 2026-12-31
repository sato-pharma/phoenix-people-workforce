import { redirect } from "next/navigation";

import { EmployeeCoachingReview } from "@/components/coaching/employee-coaching-review";
import {
  EmployeePortalActionBar,
  EmployeePortalActionLink,
  EmployeePortalEmptyState,
  EmployeePortalPageShell,
} from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveEmployeeCoachingPortalMode } from "@/lib/coaching/portal-access";
import { getCoachingReportById } from "@/lib/coaching/service";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function EmployeeCoachingReportDetailPage({ params }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/coaching/new");
  }

  if (!(await canAccess(access, "coaching", "read"))) {
    return (
      <EmployeePortalEmptyState
        message="Your account is not authorized to view this coaching report."
        title="Coaching Access Unavailable"
      />
    );
  }

  const coachingMode = await resolveEmployeeCoachingPortalMode(access);
  if (!coachingMode) {
    return (
      <EmployeePortalEmptyState
        message="Coaching reports are available to Medical Reps for their own reports, and to DSM/NSM roles for team reports."
        title="Coaching Access Unavailable"
      />
    );
  }
  const isMyReportsView = coachingMode === "self";

  const { id } = await params;
  let report = null;
  try {
    report = await getCoachingReportById(id, access);
  } catch {
    report = null;
  }

  if (!report) {
    return (
      <EmployeePortalEmptyState
        message="This coaching report could not be found, or it is not available to your account."
        title="Coaching Report Unavailable"
      >
        <EmployeePortalActionLink
          href="/employee-portals/coaching"
          label={isMyReportsView ? "Back to Earlier Coaching Reports" : "Back to Team Coaching Reports"}
        />
      </EmployeePortalEmptyState>
    );
  }

  const description = isMyReportsView
    ? "Read your coaching feedback, review the structured score, and submit your acknowledgment."
    : "Review the team member's coaching score, field feedback, and acknowledgment status.";

  return (
    <EmployeePortalPageShell
      badge="Coaching Review"
      description={description}
      title="Coaching Report Review"
    >
      {/* The report number is already the first line of the review card below; printing it here
          as well put the same code on screen twice. */}
      <EmployeePortalActionBar
        actions={<EmployeePortalActionLink href="/employee-portals/coaching" label="Back to Reports" />}
      />
      <EmployeeCoachingReview allowAcknowledgment={isMyReportsView} initialDetail={report} />
    </EmployeePortalPageShell>
  );
}
