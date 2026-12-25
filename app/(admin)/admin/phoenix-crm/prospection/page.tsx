import { redirect } from "next/navigation";
import { UserSearch } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { ProspectionScreen } from "@/components/prospection/prospection-screen";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canReadMyMap, resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { loadProspection } from "@/lib/prospection/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Prospection in the admin shell — what a rep of any territory sees on `/employee-portals/prospection`, for the Super
 * Admin, the CEO and the SFE Manager. One screen, one loader, and My map's gate on both.
 */
export default async function PhoenixCrmProspectionPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/admin");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadMyMap(viewer)) redirect("/admin");

  const { territory } = await searchParams;
  const view = await loadProspection(viewer, typeof territory === "string" ? territory : null);

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="Hospitals, clinics and doctors on the free public map who are on none of our reps' lists. Choose a region or a territory: each line sees only the specialities it visits."
        eyebrow="CRM"
        icon={<UserSearch className="h-3.5 w-3.5" />}
        title="Prospection"
      />
      <CrmSurfaceProvider surface="admin">
        <ProspectionScreen canAdd={false} key={view.shownId} view={view} />
      </CrmSurfaceProvider>
    </div>
  );
}
