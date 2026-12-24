import { redirect } from "next/navigation";

import { MarketWatchBody } from "@/components/market-watch/page-body";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Market Watch (owner, 2026-12-24): recall notices and the week of medicine news in Egypt. It opens for
 * the seats that hold Marketing Functions.
 */
export default async function EmployeePortalMarketWatchPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/admin/market-watch");
  }
  if (!(await canAccess(access, "marketing_functions", "read"))) {
    redirect("/employee-portals");
  }
  const params = await searchParams;

  return (
    <EmployeePortalPageShell
      badge="Marketing"
      description="Drug Authority recalls and fake-pack warnings, and weekly news on medicine prices, shortages and other companies in Egypt."
      title="Market Watch"
    >
      <MarketWatchBody access={access} basePath="/employee-portals/market-watch" params={params} />
    </EmployeePortalPageShell>
  );
}
