import { redirect } from "next/navigation";

import { RepDevelopmentWorkspace } from "@/components/coaching/rep-development/rep-development-workspace";
import { EmployeePortalEmptyState, EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canOpenRepDevelopment } from "@/lib/coaching/rep-development/access";
import { repDevelopmentUnavailableMessage } from "@/lib/coaching/rep-development/rollout";
import { parseRepDevelopmentFilters } from "@/lib/coaching/rep-development/links";
import { getRepDevelopmentModuleLinks, getRepDevelopmentWorkspace } from "@/lib/coaching/rep-development/service";
import { repDevelopmentLead, repDevelopmentLeadWithoutAppraisal, repDevelopmentTitle } from "@/lib/coaching/rep-development/vocabulary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rep Development in the employee portal (owner, 9 Dec 2026, OF-0006's three forms): the District
// Manager fills the Field Coaching Report, his side of the MR Competency Survey and the Performance
// Appraisal for his own Medical Reps; the Regional Manager, the National Sales Manager and the
// Training Manager read their chain or the company (the Training Manager without the appraisal, closed
// to that seat by the owner on 31 Dec 2026: rollout.ts). A Medical Rep has no list — he is taken to his
// own three forms.

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const listHref = "/employee-portals/rep-development";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RepDevelopmentPortalPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const params = await searchParams;
  const year = first(params.year);
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect(`/coaching/rep-development${year ? `?year=${encodeURIComponent(year)}` : ""}`);
  }

  if (!canOpenRepDevelopment(access) || !(await canAccess(access, "rep_development", "read"))) {
    return (
      <EmployeePortalEmptyState
        message={repDevelopmentUnavailableMessage}
        title="Rep Development unavailable"
      />
    );
  }

  const [data, links] = await Promise.all([getRepDevelopmentWorkspace(access, { year }), getRepDevelopmentModuleLinks(access)]);
  if (data.viewer.isRep) {
    if (data.viewer.ownHrId) redirect(`${listHref}/${encodeURIComponent(data.viewer.ownHrId)}`);
    return <EmployeePortalEmptyState message="Your employee record could not be found." title="Rep Development unavailable" />;
  }

  return (
    <EmployeePortalPageShell
      badge="Field Coaching"
      description={data.viewer.canOpenAppraisal ? repDevelopmentLead : repDevelopmentLeadWithoutAppraisal}
      errorBoundaryTitle="Rep Development is unavailable"
      title={repDevelopmentTitle}
    >
      <RepDevelopmentWorkspace
        data={data}
        hrefBase={listHref}
        filters={parseRepDevelopmentFilters((key) => first(params[key]))}
        links={links}
        sort={first(params.sort) ?? null}
      />
    </EmployeePortalPageShell>
  );
}
