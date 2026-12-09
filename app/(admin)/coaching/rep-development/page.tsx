import { ClipboardList } from "lucide-react";
import { redirect } from "next/navigation";

import { AdminInsightChip, AdminPageHero } from "@/components/admin/admin-design-system";
import { RepDevelopmentWorkspace } from "@/components/coaching/rep-development/rep-development-workspace";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { canOpenRepDevelopmentTeam } from "@/lib/coaching/rep-development/access";
import { parseRepDevelopmentFilters } from "@/lib/coaching/rep-development/links";
import { getRepDevelopmentModuleLinks, getRepDevelopmentWorkspace } from "@/lib/coaching/rep-development/service";
import { repDevelopmentLead, repDevelopmentTitle } from "@/lib/coaching/rep-development/vocabulary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Rep Development in the admin shell — the CEO, the SFE Manager and the Super Admin read the whole
// company here. The District Managers fill the forms in the employee portal.

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

/** The year the viewer asked for, carried onto the portal twin. */
function preservedQuery(params: Record<string, string | string[] | undefined>) {
  const year = first(params.year)?.trim();
  return year ? `?${new URLSearchParams({ year }).toString()}` : "";
}

export default async function RepDevelopmentAdminPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  const params = await searchParams;
  const year = first(params.year);
  // The admin layout forwards a portal viewer before this runs (src/lib/navigation/portal-twins.ts);
  // this line is the page's own declaration of that twin.
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect(`/employee-portals/rep-development${preservedQuery(params)}`);
  }
  if (!canOpenRepDevelopmentTeam(access) || !(await canAccess(access, "rep_development", "read"))) {
    redirect("/admin/access");
  }

  const [data, links] = await Promise.all([getRepDevelopmentWorkspace(access, { year }), getRepDevelopmentModuleLinks(access)]);

  return (
    <div className="space-y-6">
      <AdminPageHero
        badges={
          <div className="flex flex-wrap gap-2">
            <AdminInsightChip>Field Coaching</AdminInsightChip>
            <AdminInsightChip tone="slate">Read only here</AdminInsightChip>
          </div>
        }
        description={repDevelopmentLead}
        eyebrow="Coaching"
        icon={<ClipboardList className="h-3.5 w-3.5" />}
        title={repDevelopmentTitle}
      />
      <RepDevelopmentWorkspace
        data={data}
        hrefBase="/coaching/rep-development"
        filters={parseRepDevelopmentFilters((key) => first(params[key]))}
        links={links}
        sort={first(params.sort) ?? null}
      />
    </div>
  );
}
