import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { CrmSurfaceProvider } from "@/components/phoenix-crm/surface";
import { ProspectionScreen } from "@/components/prospection/prospection-screen";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolvePhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { canReadProspection, marketerReach } from "@/lib/prospection/audience";
import { loadProspection } from "@/lib/prospection/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Prospection — a map of the hospitals, clinics and doctors in the reader's own area who are on none of our reps'
 * lists, so a new rep knows where to start (owner, 25 Dec 2026). A rep reads his own territory; a manager picks one of
 * those he reads, and the marketers the territories of their lines (27 Dec 2026). Who opens it is `canReadProspection`;
 * anybody else is redirected rather than told the page exists.
 */
export default async function ProspectionPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "phoenix_crm", "read"))) redirect("/employee-portals");
  const viewer = await resolvePhoenixCrmViewer(access).catch(() => null);
  if (!viewer || !canReadProspection(viewer)) redirect("/employee-portals");

  const { territory } = await searchParams;
  const view = await loadProspection(viewer, typeof territory === "string" ? territory : null);

  return (
    <EmployeePortalPageShell
      badge="CRM"
      description={`Hospitals, clinics and doctors in ${marketerReach(viewer) ? "each rep's area" : "your area"} who are not on our reps' lists yet.`}
      title="Prospection"
    >
      <CrmSurfaceProvider surface="portal">
        <ProspectionScreen canAdd={view.scope === "rep"} key={view.shownId} view={view} />
      </CrmSurfaceProvider>
    </EmployeePortalPageShell>
  );
}
