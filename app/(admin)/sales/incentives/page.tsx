import { redirect } from "next/navigation";

import { IncentiveBoardView } from "@/components/sales/incentives/incentive-board-view";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAuthenticatedPageAccess } from "@/lib/auth/page-access";
import { buildIncentiveBoard } from "@/lib/incentives/incentive-board-page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Incentives — every medical rep's incentive on one page: sales, target and achievement month by month, the
// semester so far, and the value in EGP, filtered by who earns one, line, area, brick and district manager
// (owner, 24 Dec 2026).
//
// Super Admin only: the EGP comes from each rep's salary. `buildIncentiveBoard` refuses every other role too.
export default async function AdminIncentivesPage({ searchParams }: { searchParams: Promise<{ semester?: string }> }) {
  const access = await resolveAuthenticatedPageAccess();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/incentive");
  }
  if (access.role !== "Super Admin") redirect("/overview");
  await assertPermission(access, "incentive", "read");

  const data = await buildIncentiveBoard(access, { semester: (await searchParams).semester ?? null });

  return (
    <div className="p-4 sm:p-6">
      <IncentiveBoardView data={data} key={data.semester} />
    </div>
  );
}
