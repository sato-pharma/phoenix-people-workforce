import Link from "next/link";
import { AlertTriangle, ArrowLeft, UserX } from "lucide-react";
import { redirect } from "next/navigation";

import { Employee360View, type Employee360Subject } from "@/components/employee-360/employee-360-view";
import { Employee360IncentiveSection } from "@/components/employee-360/incentive-section";
import { PeriodFilter } from "@/components/employee-360/period-filter";
import { Card } from "@/components/ui/card";
import { guardSeatPage } from "@/lib/auth/seat-page-guard";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { buildEmployee360Scope, canViewEmployee360Subject } from "@/lib/employee-360/access";
import { getEmployee360Profile } from "@/lib/employee-360/deep-service";
import { loadEmployee360PersonnelRecords, startEmployee360Incentive } from "@/lib/employee-360/personnel-records";
import { sectionValue, startSection } from "@/lib/employee-360/section-read";
import { getEmployee360TeamHealth, type TeamHealthSummary } from "@/lib/employee-360/team-health";
import { getEmployee360TeamLifecycle, type TeamLifecycleSummary } from "@/lib/employee-360/team-lifecycle";
import { getTrainingManagerAnalytics, type TrainingManagerAnalytics } from "@/lib/employee-360/tm-analytics";
import { getPmMarketingRoi, type PmMarketingSummary } from "@/lib/employee-360/pm-marketing";
import { loadEmployee360CrmInsights, unreadCrmInsights, type Employee360CrmInsights } from "@/lib/employee-360/crm-insights";
import { resolvePeriod, type Employee360Comparison } from "@/lib/employee-360/period";
import { getEmployee360Summary } from "@/lib/employee-360/service";
import { resolveEmployee360RoleCategory } from "@/lib/employee-360/roles";
import { employeeExitDay, getEmployeeDirectoryRows, isActiveLifecycleStatus } from "@/lib/employees/employee-directory";
import { isExpenseAnalysisRole } from "@/lib/employees/job-function";
import { bridgeEmployeeLineToOfficial } from "@/lib/sales/access-scope";
import { hrIdsMatch } from "@/lib/hr-id";
import { isSkillsSurveyMember, isSkillsSurveySubject } from "@/lib/coaching/skills-survey/access";
import { getSkillsSurveyHistoryForMember } from "@/lib/coaching/skills-survey/service";
import { continuousServiceStartDate } from "@/lib/employees/continuous-service";

export const dynamic = "force-dynamic";

export default async function Employee360DetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ hrId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { hrId } = await params;
  const sp = await searchParams;
  const period = resolvePeriod(sp);
  const access = await resolveAccessContextFromPage();
  guardSeatPage(access, "/employee-360/[hrId]");

  const rows = await getEmployeeDirectoryRows({ includeInactive: true });
  const target = rows.find((row) => hrIdsMatch(row.hrId, hrId));

  if (!target) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Card className="border-slate-200/80 bg-white p-6 text-center shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
          <span className="mx-auto flex h-12 w-12 items-center justify-center bg-slate-100 text-slate-400">
            <UserX className="h-5 w-5" />
          </span>
          <h1 className="mt-3 text-lg font-black text-slate-900">Employee not found</h1>
          <p className="mt-1 text-sm text-slate-500">No employee record matches this link.</p>
          <Link href="/employee-360" className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-orange-600 hover:underline">
            <ArrowLeft className="h-4 w-4" />
            Back to Employee 360
          </Link>
        </Card>
      </div>
    );
  }

  // 360-specific scope gate (self / team / hierarchy / line / reps / company),
  // separate from the global canSeeEmployee used by payroll/directory.
  const scope = await buildEmployee360Scope(rows, access);
  if (!canViewEmployee360Subject(access, target, scope)) {
    redirect("/employee-360");
  }

  // Employee 360 covers only the six field-force role families. A person outside
  // that scope (HR, Finance, CEO, admin, office…) has no tailored report — show a
  // clear out-of-scope state instead of a half-empty generic one.
  const roleCategory = resolveEmployee360RoleCategory(target.jobTitle ?? target.positionTitle);
  if (!roleCategory) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Card className="border-slate-200/80 bg-white p-6 text-center shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
          <span className="mx-auto flex h-12 w-12 items-center justify-center bg-slate-100 text-slate-400">
            <UserX className="h-5 w-5" />
          </span>
          <h1 className="mt-3 text-lg font-black text-slate-900">{target.displayName || target.fullName}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {target.jobTitle || "This role"} isn’t covered by Employee 360. The report is scoped to the field force — Medical
            Reps, District / Regional / National Sales Managers, Product &amp; Group Product Managers, and Training Managers.
          </p>
          <Link href="/employee-360" className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-orange-600 hover:underline">
            <ArrowLeft className="h-4 w-4" />
            Back to Employee 360
          </Link>
        </Card>
      </div>
    );
  }

  const subject: Employee360Subject = {
    hrId: target.hrId,
    displayName: target.displayName || target.fullName,
    jobTitle: target.jobTitle,
    // Canonical line spelling — collapses the duplicate "Anti Inf" / "Anti infective" master rows.
    lineName: bridgeEmployeeLineToOfficial(target.lineName),
    areaName: target.areaName,
    regionName: target.regionName,
    managerName: target.managerName,
    employmentStatus: target.employmentStatus,
    // A re-hired person's tenure counts from their first record's first day (continuous-service.ts).
    hireDate: continuousServiceStartDate(target.hrId, target.hireDate) ?? target.hireDate,
    // Tenure stops on the day they left, never keeps counting on a closed record.
    leftOn: isActiveLifecycleStatus(target.employmentStatus) ? null : employeeExitDay(target),
  };

  // Expense analysis is a MANAGER view (DM / RM / NSM / TM / PM / GPM) — an explicit
  // allowlist, not "anyone who isn't a Medical Rep" (HR/Finance/CEO/admin titles
  // must not see or fetch this section either). Job-function classification (not
  // the security role parser) is the right, sanctioned source here.
  const showExpenses = isExpenseAnalysisRole(target.jobTitle ?? target.positionTitle);

  const nameByHrId = new Map<string, string>(
    rows.map((row) => [row.hrId.trim().toLowerCase(), row.displayName || row.fullName]),
  );

  // Team roll-up: subject + ALL descendants in the org tree. A manager's sales are
  // the sum of their whole team's sales/target (DM = their reps, NSM = the line).
  const childrenByManager = new Map<string, string[]>();
  for (const row of rows) {
    const mgr = row.managerHrId ? row.managerHrId.trim().toLowerCase() : null;
    if (!mgr) continue;
    const list = childrenByManager.get(mgr) ?? [];
    list.push(row.hrId);
    childrenByManager.set(mgr, list);
  }
  const teamHrIds: string[] = [target.hrId];
  const seenTeam = new Set<string>([target.hrId.trim().toLowerCase()]);
  const queue = [target.hrId.trim().toLowerCase()];
  // Ends by itself: `seenTeam` admits each person once, so no fixed cap on the team is needed (one silently cut it).
  while (queue.length) {
    const current = queue.shift() as string;
    for (const child of childrenByManager.get(current) ?? []) {
      const key = child.trim().toLowerCase();
      if (seenTeam.has(key)) continue;
      seenTeam.add(key);
      teamHrIds.push(child);
      queue.push(key);
    }
  }

  const isFieldManager =
    roleCategory === "district-manager" ||
    roleCategory === "regional-manager" ||
    roleCategory === "national-sales-manager";
  const window360 = { from: period.current.from, to: period.current.to };

  // THE SECTIONS START WITH THE PROFILE (25 Dec 2026), as they already do on the portal's [hrId]: only Team
  // Health reads anything out of it. Same reads, same arguments — only the start time moved.
  const teamLifecycleRead = isFieldManager
    ? startSection(() => getEmployee360TeamLifecycle({ subjectHrId: target.hrId, teamHrIds, employees: rows, window: window360 }))
    : null;
  const tmAnalyticsRead =
    roleCategory === "training-manager"
      ? startSection(() => getTrainingManagerAnalytics({ tmHrId: target.hrId, employees: rows, window: window360 }))
      : null;
  const pmMarketingRead =
    roleCategory === "product-manager"
      ? startSection(() => getPmMarketingRoi(target.hrId, access, new Date().toISOString()))
      : null;
  // Phoenix CRM: plan compliance and visit frequency by grade, read in the subject's own scope.
  const crmInsightsRead = startSection(() =>
    loadEmployee360CrmInsights({
      viewerAccess: access,
      subjectHrId: target.hrId,
      category: roleCategory,
      from: period.current.from,
      to: period.current.to,
    }),
  );
  // The Team Coaching Skills Survey (owner, 2026-10-31) — managers only. Never read when the viewer is
  // the person rated, and the service refuses that case again on its own.
  const skillsSurveyRead =
    isSkillsSurveyMember(target) && !isSkillsSurveySubject(access, target.hrId)
      ? startSection(() => getSkillsSurveyHistoryForMember(access, target.hrId))
      : null;
  const incentive = startEmployee360Incentive({ access, target, scope });
  // Never rejects: each section inside it fails on its own and is named on the page.
  const personnelRead = loadEmployee360PersonnelRecords({ access, target, scope, incentive });

  let summary: Awaited<ReturnType<typeof getEmployee360Profile>> | null = null;
  let previous: Awaited<ReturnType<typeof getEmployee360Summary>> | null = null;
  let error: string | null = null;
  try {
    const [cur, prev] = await Promise.all([
      getEmployee360Profile(target.hrId, nameByHrId, period.current, teamHrIds, showExpenses, access.role, roleCategory, access.hrId),
      getEmployee360Summary(target.hrId, period.previous, { hrId: access.hrId, role: access.role }),
    ]);
    summary = cur;
    previous = prev;
  } catch (loadError) {
    error = loadError instanceof Error ? loadError.message : "Failed to load profile data.";
  }

  const backAndFilter = (
    <div className="mx-auto max-w-5xl space-y-3 px-4 pt-4 sm:px-6">
      <Link
        href="/employee-360"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 transition hover:text-orange-600"
      >
        <ArrowLeft className="h-4 w-4" />
        All employees
      </Link>
      <PeriodFilter hrId={subject.hrId} activeKey={period.key} from={period.current.from} to={period.current.to} />
    </div>
  );

  if (!summary) {
    return (
      <div>
        {backAndFilter}
        <div className="mx-auto max-w-3xl p-6">
          <Card className="border-red-200 bg-red-50/60 p-6 shadow-[0_10px_30px_rgba(15,23,42,0.05)]">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-red-100 text-red-600 ring-1 ring-inset ring-red-200">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base font-black text-slate-900">{subject.displayName}</h1>
                <p className="mt-1 text-sm text-red-700">{error ?? "This record could not be opened. Reload the page to try again."}</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    );
  }

  const profile = summary;
  const [teamHealthResult, teamLifecycleResult, tmAnalyticsResult, pmMarketingResult, crmInsightsResult, skillsSurveyResult, personnel] =
    await Promise.all([
      // Team Health — coaching coverage of a field manager's own reps (DM/RM/NSM), from the profile's double
      // visits. PMs have no reps; Training Managers get their own richer analysis.
      isFieldManager
        ? startSection(() =>
            getEmployee360TeamHealth({
              teamHrIds,
              employees: rows,
              window: window360,
              dvRepHrIds: (profile.leadership?.byRep ?? []).filter((r) => r.doubleVisits > 0).map((r) => r.hrId),
            }),
          )
        : null,
      // Team Compliance — weekly plans, field discipline & probation of the manager's reps.
      teamLifecycleRead,
      // Training Manager god-mode analytics — coverage/neglect/concentration + verdict.
      tmAnalyticsRead,
      // PM / Group PM: ROI on the marketing requests they submitted.
      pmMarketingRead,
      crmInsightsRead,
      skillsSurveyRead,
      personnelRead,
    ]);

  // A section whose read fails says so on the page; it never silently disappears.
  const unreadSections: string[] = [];
  if (teamHealthResult && !teamHealthResult.ok) unreadSections.push("Team Development");
  if (teamLifecycleResult && !teamLifecycleResult.ok) unreadSections.push("Team Compliance");
  if (tmAnalyticsResult && !tmAnalyticsResult.ok) unreadSections.push("Training-Manager Effectiveness");
  if (pmMarketingResult && !pmMarketingResult.ok) unreadSections.push("Marketing ROI");
  if (skillsSurveyResult && !skillsSurveyResult.ok) unreadSections.push("Team Coaching Skills Survey");
  const teamHealth: TeamHealthSummary | null = sectionValue(teamHealthResult);
  const teamLifecycle: TeamLifecycleSummary | null = sectionValue(teamLifecycleResult);
  const tmAnalytics: TrainingManagerAnalytics | null = sectionValue(tmAnalyticsResult);
  const pmMarketing: PmMarketingSummary | null = sectionValue(pmMarketingResult);
  const crmInsights: Employee360CrmInsights = crmInsightsResult.ok ? crmInsightsResult.value : unreadCrmInsights(roleCategory);
  const skillsSurveyHistory = sectionValue(skillsSurveyResult);

  const comparison: Employee360Comparison | null = previous
    ? {
        previousLabel: period.previous.label,
        productiveVisits: { cur: summary.productiveVisits, prev: previous.productiveVisits },
        visitsPerActiveDay: { cur: summary.visitsPerActiveDay, prev: previous.visitsPerActiveDay },
        distinctCustomers: { cur: summary.distinctCustomers, prev: previous.distinctCustomers },
        campaignShare: { cur: summary.campaignShare, prev: previous.campaignShare },
        checkinCoverage: { cur: summary.checkinCoverage, prev: previous.checkinCoverage },
        checkinCount: { cur: summary.checkinCount, prev: previous.checkinCount },
      }
    : null;

  return (
    <div>
      {backAndFilter}
      <Employee360View
        // Passed explicitly because it is load-bearing: this route renders the view with NO shell,
        // so the subject name IS the page heading and must stay an <h1>.
        chrome="admin"
        subject={subject}
        summary={summary}
        comparison={comparison}
        showExpenses={showExpenses}
        category={roleCategory}
        teamHealth={teamHealth}
        teamLifecycle={teamLifecycle}
        tmAnalytics={tmAnalytics}
        pmMarketing={pmMarketing}
        crmInsights={crmInsights}
        skillsSurvey={
          skillsSurveyHistory
            ? { history: skillsSurveyHistory, memberHref: `/coaching/skills-survey/${encodeURIComponent(target.hrId)}` }
            : null
        }
        unreadSections={unreadSections}
        personnel={personnel}
        incentiveSection={
          personnel.incentiveSignIn ? (
            <Employee360IncentiveSection access={access} incentive={incentive} target={target} />
          ) : null
        }
      />
    </div>
  );
}
