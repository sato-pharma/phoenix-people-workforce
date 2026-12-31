import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { BackToPreviousPage } from "@/components/crm/back-to-previous-page";
import { PotentialRangeCustomers } from "@/components/phoenix-crm/potential-range-customers";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { rangeSummaryHref, readRangeQuery } from "@/lib/phoenix-crm/potential-ranges-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeCustomers, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The customers behind one figure of the Potential summary, opened in a tab of its own. The summary's own gate and reach. */
export default async function PotentialSummaryCustomersPortalPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/employee-portals");

  const page = await loadPotentialRangeCustomers(viewer, readRangeQuery(await searchParams));
  if (!page) redirect(POTENTIAL_RANGES_PATHS.portal);

  return (
    <EmployeePortalPageShell badge="CRM" title="Potential summary">
      <BackToPreviousPage fallbackHref={rangeSummaryHref(POTENTIAL_RANGES_PATHS.portal, { product: page.product, line: page.line, team: page.team })} />
      <PotentialRangeCustomers basePath={POTENTIAL_RANGES_PATHS.portal} page={page} />
    </EmployeePortalPageShell>
  );
}
