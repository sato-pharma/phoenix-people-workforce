import { redirect } from "next/navigation";
import { ListChecks } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { VisitsReportScreen } from "@/components/visits-list/visits-report-screen";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveFieldActivityAccess } from "@/lib/field-activity/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Visits Report, the ADMIN half (owner, 6 Dec 2026: "New simple module") — one person's visits over a
 * range, an optional brick and list, a table and the same rows as Excel. The SFE Manager, the CEO and
 * the Super Admin read it here; the field managers read the portal half, which shares every part that
 * decides anything. Hiding the link is UX; this gate and the route's are the boundary.
 */
export default async function VisitsReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (resolveNavigationMode(access) === "employee-portal") redirect("/employee-portals/visits-list");
  if (!(await canAccess(access, "double_visit_analytics", "read"))) redirect("/admin");
  const resolved = await resolveFieldActivityAccess(access);
  if (!resolved) redirect("/admin");

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="One person's visits over the dates you choose, optionally one brick or one list, on screen and as Excel."
        eyebrow="CRM"
        icon={<ListChecks className="h-3.5 w-3.5" />}
        title="Visits Report"
      />
      <VisitsReportScreen access={resolved} basePath="/admin/visits-list" params={await searchParams} />
    </div>
  );
}
