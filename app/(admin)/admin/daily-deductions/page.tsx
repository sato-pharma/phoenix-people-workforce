import { redirect } from "next/navigation";

import { PremiumHero } from "@/components/ui/premium-hero";
import { ApprovalTabs } from "@/components/approval-charts/approval-tabs";
import { DailyDeductionsDayReview } from "@/components/admin/daily-deductions-day-review";
import { DailyDeductionsWorkspace } from "@/components/admin/daily-deductions-workspace";
import { guardSeatPage } from "@/lib/auth/seat-page-guard";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { loadHeadOfficeEmployeeCompacts } from "@/lib/daily-deductions/head-office.ts";
import { cairoTodayIso, resolveDefaultRange } from "@/lib/daily-deductions/range.ts";
import { parseDailyDeductionViewFilters } from "@/lib/daily-deductions/view-filters.ts";

export const dynamic = "force-dynamic";

// WHO MAY OPEN THIS PAGE — a role by NAME or not at all, never canAccess(deductions:read), which
// would also hand back the month Deductions screen the Finance Manager stays revoked from. Only the
// Super Admin may compute and release; CEO, HR Operations and the Finance Manager READ (owner,
// 2026-11-07, asked whether the Finance Manager should see this page: "Open the page read-only").
// Read-only is enforced on the server — /compute asserts deductions:create plus Super Admin, and
// /release, /withdraw, /supersede and POST /publish assert deductions:approve plus Super Admin.
const VIEW_ROLES = new Set(["Super Admin", "CEO", "HR Operations", "Finance Manager"]);

export default async function AdminDailyDeductionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const access = await resolveAccessContextFromPage();
  guardSeatPage(access, "/admin/daily-deductions");
  if (!VIEW_ROLES.has(access.role)) {
    redirect("/employee-portals");
  }

  // The default window is the open Head Office pay cycle: from its 22nd through
  // today (Cairo). The picker can widen or narrow it.
  const today = cairoTodayIso();
  const { from, to } = resolveDefaultRange(today);

  // The two view filters (owner, 2026-11-17) start from the address, so a refresh or a shared link keeps
  // them. The Head Office list is read here, on the server; null means it could not be read, and the
  // screen then says the filter is not applied rather than guessing.
  const initialFilters = parseDailyDeductionViewFilters(await searchParams);
  const headOffice = await loadHeadOfficeEmployeeCompacts();

  return (
    <div className="space-y-6">
      <PremiumHero
        kicker="Deductions"
        title="Daily Deductions"
        subtitle="Count deductions day by day over any date range, then release them one at a time, per employee, or together — for the payroll sheet you finalize before month-end. Reuses the Fingerprint, Phoenix CRM, Vacation, No-records and Weekly-plan detection of the month-final module (days before 6 Nov 2026 read the iReports360 archive), counting only days that have fully elapsed. Each released employee is emailed the amount, the reason and the days. Releasing here feeds no salary run; payroll takes its figures from the Deductions screen."
      />
      <ApprovalTabs chart="daily_deductions" className="space-y-6" label="Deductions">
        {/* Deduct a day by hand (owner, 2026-11-23): choose a person and a day, read the day, push it with a
            comment. Super Admin only — the route refuses every other seat as well. */}
        {access.role === "Super Admin" ? <DailyDeductionsDayReview today={today} /> : null}
        <DailyDeductionsWorkspace
          canPublish={access.role === "Super Admin"}
          defaultFrom={from}
          defaultTo={to}
          headOfficeCompacts={headOffice ? [...headOffice].sort() : null}
          initialFilters={initialFilters}
        />
      </ApprovalTabs>
    </div>
  );
}
