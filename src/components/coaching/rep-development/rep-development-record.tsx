// ONE MEDICAL REP'S THREE FORMS — the Field Coaching Report, the MR Competency Survey and the
// Performance Appraisal as three tabs (owner, 9 Dec 2026). A server component: the tab and the year
// are links, so the address always says which form is open; the form under them is the client part.

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { repDevelopmentHref, type RepDevelopmentModuleLink } from "@/lib/coaching/rep-development/links";
import { repDevelopmentStepLine } from "@/lib/coaching/rep-development/next-step";
import { repDevelopmentClosedToRepsNotice } from "@/lib/coaching/rep-development/rollout";
import type { RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import { repDevelopmentTabOrder, repDevelopmentTabs, type RepDevelopmentTab } from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { CompetencySurveyForm } from "./competency-survey-form";
import { FieldCoachingReportForm } from "./field-coaching-report-form";
import { PerformanceAppraisalForm } from "./performance-appraisal-form";
import { RepSwitcher } from "./rep-development-finder";
import { ModuleLinks, StatusText } from "./rep-development-parts";
import { YearLinks } from "./rep-development-workspace";

export function RepDevelopmentRecordView({
  record,
  tab: askedTab,
  baseHref,
  listHref,
  links = [],
  variant,
}: {
  record: RepDevelopmentRecord;
  tab: RepDevelopmentTab;
  /** This rep's own address, e.g. /employee-portals/rep-development/CN-0013. */
  baseHref: string;
  /** The list's address. With it a manager gets the way to another rep; the rep himself has no list. */
  listHref?: string;
  /** This rep's doors onto the related modules (getRepDevelopmentModuleLinks). */
  links?: readonly RepDevelopmentModuleLink[];
  variant: "portal" | "admin";
}) {
  // While Rep Development is closed to reps the coaching door alone may be open (rollout.ts): the rep
  // is then shown the Field Coaching Report tab and nothing else, whatever the address asks for.
  const coachingOnly = record.viewer.isRep && !record.viewer.repsCanOpen;
  // The appraisal has no tab for a viewer it is closed to; the server sent nothing of it (service.ts), and
  // an address that still names it opens the Field Coaching Report.
  const tabs: readonly RepDevelopmentTab[] = coachingOnly
    ? ["coaching"]
    : repDevelopmentTabOrder.filter((key) => key !== "appraisal" || record.viewer.canOpenAppraisal);
  const tab: RepDevelopmentTab = tabs.includes(askedTab) ? askedTab : "coaching";
  const latestYear = record.years[record.years.length - 1] ?? record.year;
  const year = record.year === latestYear ? undefined : record.year;
  const latestReport = record.coaching.reports[0];

  return (
    <div className="min-w-0 space-y-4">
      {listHref && !record.viewer.isRep ? (
        <RepSwitcher currentHrId={record.rep.hrId} listHref={listHref} reps={record.reps} tab={tab} year={year} />
      ) : null}
      {/* The next step for this rep and whose it is; the link opens exactly that form (next-step.ts). */}
      {record.next ? (
        <div className="flex flex-col gap-3 border border-l-4 border-slate-200 border-l-orange-500 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0">
            <span className="block break-words text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500">
              Next step for {record.rep.name}
            </span>
            <span className="mt-0.5 block break-words text-sm font-bold text-slate-900">{repDevelopmentStepLine(record.next)}</span>
          </p>
          <Link
            className={cn(record.next.mine ? phxButtonAccentClassName : phxButtonGhostClassName, "shrink-0 justify-center")}
            href={repDevelopmentHref(baseHref, { report: record.next.report, tab: record.next.tab, year })}
            scroll={false}
          >
            Open it
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      ) : null}
      {/* Overdue by the days set on the Settings tab; never sent to the rep himself (service.ts). */}
      {record.coaching.overdue.overdue ? (
        <p className="border border-l-4 border-slate-200 border-l-rose-600 bg-white px-4 py-3 text-sm text-slate-700">
          <span className="font-bold text-rose-700">Field coaching overdue.</span>{" "}
          {record.coaching.overdue.daysSinceVisit === null
            ? `${record.rep.name} has had no field coaching visit yet.`
            : `${record.coaching.overdue.daysSinceVisit} ${record.coaching.overdue.daysSinceVisit === 1 ? "day" : "days"} since the last visit.`}
          {record.coaching.overdueDays !== null ? ` A visit is due every ${record.coaching.overdueDays} days.` : ""}
        </p>
      ) : null}
      <ModuleLinks links={links} title={`More about ${record.rep.name}`} />

      <div className="flex flex-col gap-3 border border-slate-200 bg-white lg:flex-row lg:items-stretch lg:justify-between">
        <nav aria-label="Forms" className={cn("grid", tabs.length === 1 ? "grid-cols-1" : tabs.length === 2 ? "grid-cols-2" : "grid-cols-3")}>
          {tabs.map((key) => {
            const active = key === tab;
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex flex-col items-center justify-center gap-0.5 px-2 py-3 text-center transition sm:px-6",
                  active ? "bg-orange-50 text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
                )}
                href={repDevelopmentHref(baseHref, { tab: key, year })}
                key={key}
                scroll={false}
              >
                {active ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-orange-500" /> : null}
                <span className="break-words text-phx-xs font-black uppercase tracking-wide">{repDevelopmentTabs[key]}</span>
                <span className="text-phx-2xs">
                  {key === "coaching" ? (
                    latestReport ? (
                      <StatusText status={latestReport.status} />
                    ) : (
                      <StatusText status="notStarted" />
                    )
                  ) : (
                    <StatusText status={key === "competency" ? record.competency.status : record.appraisal.status} />
                  )}
                </span>
              </Link>
            );
          })}
        </nav>
        {record.years.length > 1 ? (
          <div className="flex items-center border-t border-slate-200 px-3 py-2 lg:border-l lg:border-t-0">
            <YearLinks baseHref={baseHref} tab={tab} year={record.year} years={record.years} />
          </div>
        ) : null}
      </div>

      {/* Managers first, reps later (owner, 9 Dec 2026): say plainly that nothing shared reaches the rep yet.
          The Field Coaching Report is open to reps since 13 Dec 2026, so its tab carries no such note. */}
      {record.viewer.repsCanOpen === false && !record.viewer.isRep && tab !== "coaching" ? (
        <p className="border border-l-4 border-slate-200 border-l-slate-400 bg-white px-4 py-3 text-sm text-slate-700">
          {repDevelopmentClosedToRepsNotice}
        </p>
      ) : null}

      {!record.rep.active ? (
        <p className="border border-l-4 border-slate-200 border-l-slate-400 bg-white px-4 py-3 text-sm text-slate-700">
          {record.rep.name} is no longer active. The forms are kept to read.
        </p>
      ) : null}

      {/* The year is the key: opening another year starts each form from that year's own record. */}
      {tab === "coaching" && <FieldCoachingReportForm key={record.year} record={record} variant={variant} />}
      {tab === "competency" && <CompetencySurveyForm key={record.year} record={record} variant={variant} />}
      {tab === "appraisal" && <PerformanceAppraisalForm key={record.year} record={record} variant={variant} />}
    </div>
  );
}
