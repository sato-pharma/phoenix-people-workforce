import { redirect } from "next/navigation";
import { TableProperties } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { BackToPreviousPage } from "@/components/crm/back-to-previous-page";
import { PotentialRangeCustomers } from "@/components/phoenix-crm/potential-range-customers";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { rangeSummaryHref, readRangeQuery } from "@/lib/phoenix-crm/potential-ranges-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeCustomers, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const dynamic = "force-dynamic";

/** The customers behind one figure of the Potential summary, opened in a tab of its own. The summary's own gate and reach. */
export default async function PotentialSummaryCustomersAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/admin");

  const page = await loadPotentialRangeCustomers(viewer, readRangeQuery(await searchParams));
  if (!page) redirect(POTENTIAL_RANGES_PATHS.admin);

  return (
    <div className="space-y-5">
      <AdminPageHero eyebrow="CRM" icon={<TableProperties className="h-3.5 w-3.5" />} title="Potential summary" />
      <CrmSurfaceProvider surface="admin">
        <BackToPreviousPage fallbackHref={rangeSummaryHref(POTENTIAL_RANGES_PATHS.admin, { product: page.product, line: page.line, team: page.team })} />
        <PotentialRangeCustomers basePath={POTENTIAL_RANGES_PATHS.admin} page={page} />
      </CrmSurfaceProvider>
    </div>
  );
}
