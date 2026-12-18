import { redirect } from "next/navigation";
import { CalendarCheck2 } from "lucide-react";

import { AdminPageHero } from "@/components/admin/admin-design-system";
import { YounisScreen } from "@/components/younis/younis-screen";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { resolveFieldActivityAccess } from "@/lib/field-activity/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Younis, the ADMIN half (owner, 18 Dec 2026) — one rep's month: every doctor against every day, the frequency
 * against the grade and the days between the visits, on screen and as Excel. The SFE Manager, the CEO and the
 * Super Admin read it here; the field managers read the portal half, which shares every part that decides
 * anything. Hiding the link is UX; this gate and the export route's are the boundary.
 */
export default async function YounisPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) redirect("/login");
  if (resolveNavigationMode(access) === "employee-portal") redirect("/employee-portals/younis");
  if (!(await canAccess(access, "double_visit_analytics", "read"))) redirect("/admin");
  const resolved = await resolveFieldActivityAccess(access);
  if (!resolved) redirect("/admin");

  return (
    <div className="space-y-5">
      <AdminPageHero
        description="One rep's month: every doctor against every day, the visits against the grade and the days between them, on screen and as Excel."
        eyebrow="CRM"
        icon={<CalendarCheck2 className="h-3.5 w-3.5" />}
        title="Younis"
      />
      <YounisScreen access={resolved} basePath="/admin/younis" params={await searchParams} />
    </div>
  );
}
