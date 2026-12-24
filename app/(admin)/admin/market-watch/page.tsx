import { redirect } from "next/navigation";

import {
  pageHeaderDescriptionClassName,
  pageHeaderKickerClassName,
  pageHeaderRailClassName,
  pageHeaderRuleClassName,
  pageHeaderTitleClassName,
} from "@/components/admin/admin-design-tokens";
import { MarketWatchBody } from "@/components/market-watch/page-body";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

type PageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The admin-shell twin of Market Watch (owner, 2026-12-24), for the CEO and the Super Admin. */
export default async function AdminMarketWatchPage({ searchParams }: PageProps) {
  const access = await resolveAccessContextFromPage();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/market-watch");
  }
  if (!(await canAccess(access, "marketing_functions", "read"))) {
    redirect("/overview");
  }
  const params = await searchParams;

  return (
    <div className="space-y-6 p-6 sm:p-8">
      <div className="relative pb-4">
        <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 ${pageHeaderRuleClassName}`} />
        <div className="relative min-w-0 space-y-1.5 pl-3.5">
          <span aria-hidden="true" className={pageHeaderRailClassName} />
          <p className={pageHeaderKickerClassName}>Marketing</p>
          <h1 className={pageHeaderTitleClassName}>Market Watch</h1>
          <p className={pageHeaderDescriptionClassName}>
            Drug Authority recalls and fake-pack warnings, and weekly news on medicine prices, shortages and other companies in Egypt.
          </p>
        </div>
      </div>

      <MarketWatchBody access={access} basePath="/admin/market-watch" params={params} />
    </div>
  );
}
