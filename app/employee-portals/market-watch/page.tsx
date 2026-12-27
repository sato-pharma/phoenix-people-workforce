import { redirect } from "next/navigation";

import { MarketWatchBody } from "@/components/market-watch/page-body";
import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Market Watch (owner, 2026-12-24): what happened to our medicines and their competitors, product by product. It opens
 * for the seats that hold Marketing Functions; a Product and a Group Product Manager see their own products only.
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
      description="Prices, recalls, shortages and safety warnings for our medicines and their competitors, product by product."
      title="Market Watch"
    >
      <MarketWatchBody access={access} basePath="/employee-portals/market-watch" params={params} />
    </EmployeePortalPageShell>
  );
}
