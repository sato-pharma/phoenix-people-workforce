import { redirect } from "next/navigation";

import { DmAssessmentView } from "@/components/sales/dm-assessment/dm-assessment-view.client";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAuthenticatedPageAccess } from "@/lib/auth/page-access";
import { downloadsOneClosingMonthOnly } from "@/lib/sales/closing-consolidated";
import { buildDmAssessmentPage } from "@/lib/sales/dm-assessment/service";
import { resolveVsTargetBound } from "@/lib/sales/vs-target-scope";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// DM Assessment — each district manager's double visits over their reps, and each rep's achievement,
// sales growth per brick and product, and customers per product, over any window, including the months
// before the rep was hired (owner, 28 Nov 2026).
//
// Admin-shell surface for company-wide sales viewers only: it names every DM and rep with their figures.
// Portal-shell roles go to their own scoped analytics, as /sales/rankings does.
export default async function AdminDmAssessmentPage({
  searchParams,
}: {
  searchParams: Promise<{ dm?: string; from?: string; to?: string }>;
}) {
  const access = await resolveAuthenticatedPageAccess();
  if (resolveNavigationMode(access) === "employee-portal") {
    redirect("/employee-portals/sales-vs-target");
  }
  await assertPermission(access, "sales", "read");
  const bound = await resolveVsTargetBound(access);
  if (bound.kind !== "company") {
    redirect("/sales/vs-target");
  }

  const params = await searchParams;
  const page = await buildDmAssessmentPage({ access, dm: params.dm ?? null, from: params.from ?? null, to: params.to ?? null });

  return (
    <div className="p-4 sm:p-6">
      <DmAssessmentView page={page} oneMonthDownloads={downloadsOneClosingMonthOnly(access.role)} />
    </div>
  );
}
