import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { BackToPreviousPage } from "@/components/crm/back-to-previous-page";
import { PotentialRangeVisits } from "@/components/phoenix-crm/potential-range-visits";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { ApiError } from "@/lib/http/api-errors";
import { readRangeVisitsQuery } from "@/lib/phoenix-crm/potential-ranges-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeVisits, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every visit to one customer of the Potential summary, with its comment. The summary's own gate and reach. */
export default async function PotentialSummaryVisitsPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/employee-portals");

  const page = await loadPotentialRangeVisits(viewer, readRangeVisitsQuery(await searchParams)).catch((error: unknown) => {
    // A customer who is not there, or not theirs: back to the summary, never an error page.
    if (error instanceof ApiError && error.status < 500) return null;
    throw error;
  });
  if (!page) redirect(POTENTIAL_RANGES_PATHS.portal);

  return (
    <EmployeePortalPageShell badge="CRM" title="Customer visits">
      <BackToPreviousPage fallbackHref={POTENTIAL_RANGES_PATHS.portal} />
      <PotentialRangeVisits page={page} />
    </EmployeePortalPageShell>
  );
}
