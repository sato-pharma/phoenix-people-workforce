import { redirect } from "next/navigation";
import { TableProperties } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { BackToPreviousPage } from "@/components/crm/back-to-previous-page";
import { PotentialRangeVisits } from "@/components/phoenix-crm/potential-range-visits";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { ApiError } from "@/lib/http/api-errors";
import { readRangeVisitsQuery } from "@/lib/phoenix-crm/potential-ranges-rules";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadPotentialRanges, loadPotentialRangeVisits, POTENTIAL_RANGES_PATHS } from "@/lib/phoenix-crm/server/potential-ranges";

export const dynamic = "force-dynamic";

/** Every visit to one customer of the Potential summary, with its comment. The summary's own gate and reach. */
export default async function PotentialSummaryVisitsAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadPotentialRanges(viewer)) redirect("/admin");

  const page = await loadPotentialRangeVisits(viewer, readRangeVisitsQuery(await searchParams)).catch((error: unknown) => {
    // A customer who is not there, or not theirs: back to the summary, never an error page.
    if (error instanceof ApiError && error.status < 500) return null;
    throw error;
  });
  if (!page) redirect(POTENTIAL_RANGES_PATHS.admin);

  return (
    <div className="space-y-5">
      <AdminPageHero eyebrow="CRM" icon={<TableProperties className="h-3.5 w-3.5" />} title="Customer visits" />
      <CrmSurfaceProvider surface="admin">
        <BackToPreviousPage fallbackHref={POTENTIAL_RANGES_PATHS.admin} />
        <PotentialRangeVisits page={page} />
      </CrmSurfaceProvider>
    </div>
  );
}
