import { redirect } from "next/navigation";

import {
  pageHeaderDescriptionClassName,
  pageHeaderKickerClassName,
  pageHeaderRailClassName,
  pageHeaderRuleClassName,
  pageHeaderTitleClassName,
} from "@/components/admin/admin-design-tokens";
import { MarketAwarenessWorkspace } from "@/components/market-awareness/market-awareness-workspace";
import { canAccess, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import {
  MARKET_AWARENESS_ACTIVITY_QUERY,
  marketAwarenessActivityHref,
  readActivityLink,
} from "@/lib/market-awareness/links";
import { canCreateActivity, seesEveryActivity } from "@/lib/market-awareness/scope";

export const dynamic = "force-dynamic";

/**
 * Only the request a notification link names crosses to the portal twin; matches
 * src/lib/navigation/portal-twins.ts (`carryQuery: ["activity"]`).
 */
function preservedQuery(activityId: string | null) {
  return marketAwarenessActivityHref("", activityId);
}

/**
 * The admin-shell half of Market Awareness. Owner answer 5: BOTH shells, on separate links — one
 * admin, one for employees. Same workspace component, so the two can never drift into two different
 * behaviours; the shell around it is what differs.
 */
export default async function AdminMarketAwarenessPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Inline for the same reason the portal page is: a nav entry's `permission` mirrors the gate the
  // page itself enforces, and the guard that keeps them honest reads this file.
  const access = await resolveAccessContextFromPage();
  // The request a notification link names, opened on arrival with its decision controls.
  const activityId = readActivityLink((await searchParams)[MARKET_AWARENESS_ACTIVITY_QUERY]);

  if (resolveNavigationMode(access) === "employee-portal") {
    // The literal path is what tests/portal-twin-forwarding.test.ts reads to keep the twin table honest.
    redirect(`/employee-portals/market-awareness${preservedQuery(activityId)}`);
  }
  if (!(await canAccess(access, "market_awareness", "read"))) {
    redirect("/overview");
  }

  return (
    <div className="space-y-6 p-6 sm:p-8">
      <div className="relative pb-4">
        <span aria-hidden="true" className={`absolute inset-x-0 bottom-0 ${pageHeaderRuleClassName}`} />
        <div className="relative min-w-0 space-y-1.5 pl-3.5">
          <span aria-hidden="true" className={pageHeaderRailClassName} />
          <p className={pageHeaderKickerClassName}>Marketing</p>
          <h1 className={pageHeaderTitleClassName}>Market Awareness</h1>
          <p className={pageHeaderDescriptionClassName}>
            Conferences, round tables and speaker programmes raised by the product managers, with the
            brick and area sales that follow them.
          </p>
        </div>
      </div>

      <MarketAwarenessWorkspace
        canCreate={canCreateActivity(access)}
        initialActivityId={activityId}
        seesAll={seesEveryActivity(access)}
      />
    </div>
  );
}
