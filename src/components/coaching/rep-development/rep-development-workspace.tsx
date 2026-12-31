// REP DEVELOPMENT — the list a manager or a company reader opens (owner, 9 Dec 2026, OF-0006's
// three forms): every Medical Rep he may read, and where each of the Field Coaching Report, the MR
// Competency Survey and the Performance Appraisal stands for the year. Under it, the Competency
// Survey's last page — the Team Training Needs Analysis — worked out from the District Manager
// ratings handed in so far.
//
// A server component: the year is a link. The reps' own list is the one client part (the finder, the
// filters and the order: rep-development-finder.tsx), and above it sit the doors onto the related
// modules. The Team TNA follows the list's filters (one holder for both: RepDevelopmentListScope).
// Above the list, two short lists of the Field Coaching Report's own (owner, 13 Dec 2026): the days a
// District Manager planned with a rep and still owes a report for — his next weekly plan waits for
// them — and the reports waiting for this viewer's acknowledgement (the Training Manager's, then the
// second line's; coaching-chain.ts).
// The Training Manager and the Super Admin also get a Settings tab beside the list
// (rep-development-settings.tsx); nobody else is sent it. The Training Manager and the managers above
// the District Managers get the Field coaching board as a tab too (field-coaching-board.tsx).
// Every table fits its own width — all columns when there is room, one card per row when
// there is not; never a sideways scroll.

import Link from "next/link";

import { SurveyPanel } from "@/components/coaching/skills-survey/skills-survey-parts";
import { phxButtonAccentClassName } from "@/components/ui/form-tokens";
import { repDevelopmentHref, type RepDevelopmentListFilters, type RepDevelopmentModuleLink } from "@/lib/coaching/rep-development/links";
import type { RepDevelopmentWorkspace as RepDevelopmentWorkspaceData } from "@/lib/coaching/rep-development/service";
import { teamTnaLabels } from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { RepDevelopmentListScope, RepDevelopmentRepList, RepDevelopmentTeamTna } from "./rep-development-finder";
import { ModuleLinks, formatFormDate } from "./rep-development-parts";
import { RepDevelopmentViews } from "./rep-development-settings";

export { repDevelopmentHref };

/** The year a list or a record is opened for, as links. */
export function YearLinks({
  years,
  year,
  baseHref,
  tab,
}: {
  years: readonly number[];
  year: number;
  baseHref: string;
  /** The open tab, kept in the address when the year changes. */
  tab?: string;
}) {
  if (years.length < 2) return null;
  // The latest year is the address with no query, so a shared link opens on this year.
  const latest = years[years.length - 1];
  return (
    <nav aria-label="Year" className="flex min-w-0 flex-wrap items-stretch border border-slate-200 bg-white">
      {years.map((entry) => {
        const active = entry === year;
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative px-4 py-2 text-phx-xs font-black tabular-nums tracking-wide transition",
              active ? "bg-orange-50 text-slate-900" : "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
            )}
            href={repDevelopmentHref(baseHref, { tab, year: entry === latest ? undefined : entry })}
            key={entry}
            scroll={false}
          >
            {active ? <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-orange-500" /> : null}
            {entry}
          </Link>
        );
      })}
    </nav>
  );
}

function withDate(href: string, date: string | null): string {
  return date ? `${href}${href.includes("?") ? "&" : "?"}date=${encodeURIComponent(date)}` : href;
}

/** The owed days and the reports awaiting this viewer, each a line with one button. Nothing when both are empty. */
function CoachingDuties({ data, hrefBase }: { data: RepDevelopmentWorkspaceData; hrefBase: string }) {
  if (data.owed.length === 0 && data.awaitingYou.length === 0) return null;
  const repHref = (hrId: string) => `${hrefBase}/${encodeURIComponent(hrId)}`;
  return (
    <div className="space-y-4">
      {data.owed.length > 0 ? (
        <SurveyPanel
          lead="A day counts once the Medical Representative records a double visit with you. Write the report for each of those days, and choose a reason for each planned day without one, before you can send next week's plan."
          title="Owed before your next weekly plan"
        >
          <ul className="divide-y divide-slate-200 border border-l-4 border-slate-200 border-l-orange-500">
            {data.owed.map((day) => (
              <li
                key={`${day.repHrId}:${day.date}:${day.kind}`}
                className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="break-words text-sm font-black text-slate-900">
                    {day.label} · {day.repName}
                    {day.offPlan ? (
                      <span className="ml-2 border border-orange-300 px-1.5 py-0.5 text-phx-2xs font-black uppercase tracking-[0.14em] text-orange-700">
                        Not in your plan
                      </span>
                    ) : null}
                    {day.draftReportId ? <span className="ml-2 text-xs font-bold text-slate-500">Draft started</span> : null}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-slate-600">{day.kindLabel}</p>
                </div>
                <Link
                  className={cn(phxButtonAccentClassName, "shrink-0 justify-center")}
                  href={
                    day.kind === "report"
                      ? withDate(
                          repDevelopmentHref(repHref(day.repHrId), { report: day.draftReportId ?? "new", tab: "coaching" }),
                          day.draftReportId ? null : day.date,
                        )
                      : repDevelopmentHref(repHref(day.repHrId), { tab: "coaching" })
                  }
                >
                  {day.kind !== "report" ? "Choose why" : day.draftReportId ? "Finish the report" : "Write the report"}
                </Link>
              </li>
            ))}
          </ul>
        </SurveyPanel>
      ) : null}
      {data.awaitingYou.length > 0 ? (
        <SurveyPanel
          lead="Field Coaching Reports the Medical Representative has acknowledged, waiting for your acknowledgement."
          title="Waiting for your acknowledgement"
        >
          <ul className="divide-y divide-slate-200 border border-l-4 border-slate-200 border-l-orange-500">
            {data.awaitingYou.map((item) => (
              <li key={item.reportId} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="break-words text-sm font-black text-slate-900">
                    {item.repName} · {formatFormDate(item.visitDate)}
                  </p>
                  <p className="mt-0.5 break-words text-xs text-slate-600">
                    {item.coachName} · {item.waitingFor === "trainingManager" ? "Training Manager acknowledgement" : "Second line acknowledgement"}
                  </p>
                </div>
                <Link
                  className={cn(phxButtonAccentClassName, "shrink-0 justify-center")}
                  href={repDevelopmentHref(repHref(item.repHrId), { report: item.reportId, tab: "coaching", year: Number(item.visitDate.slice(0, 4)) })}
                >
                  Read and acknowledge
                </Link>
              </li>
            ))}
          </ul>
        </SurveyPanel>
      ) : null}
    </div>
  );
}

export function RepDevelopmentWorkspace({
  data,
  hrefBase,
  links = [],
  filters = {},
  sort = null,
}: {
  data: RepDevelopmentWorkspaceData;
  hrefBase: string;
  /** The related modules this viewer is offered (getRepDevelopmentModuleLinks). */
  links?: readonly RepDevelopmentModuleLink[];
  /** The filters and the order the address carries. */
  filters?: RepDevelopmentListFilters;
  sort?: string | null;
}) {
  const latestYear = data.years[data.years.length - 1] ?? data.year;
  const appraisalOpen = data.viewer.canOpenAppraisal;
  // An old link may still filter on the appraisal: a viewer it is closed to has no box to take that filter off.
  const shownFilters: RepDevelopmentListFilters = appraisalOpen ? filters : { ...filters, appraisal: undefined };

  const list = (
    <div className="min-w-0 space-y-4">
      <CoachingDuties data={data} hrefBase={hrefBase} />
      <ModuleLinks links={links} />

      <RepDevelopmentListScope initialFilters={shownFilters} initialSort={sort} key={data.year}>
        <SurveyPanel
          action={<YearLinks baseHref={hrefBase} year={data.year} years={data.years} />}
          lead={
            data.viewer.canFill
              ? "Every cell opens its own form: the coaching figure opens the latest report, and the last column is the next step for that rep."
              : `Where each Medical Representative's ${appraisalOpen ? "three" : "two"} forms stand. Every cell opens its own form, and the last column says what is waiting and on whom.`
          }
          title={`Medical Representatives · ${data.year}`}
        >
          {data.reps.length === 0 ? (
            <p className="text-sm text-slate-600">No Medical Representative is in your team.</p>
          ) : (
            <RepDevelopmentRepList
              appraisalOpen={appraisalOpen}
              hrefBase={hrefBase}
              latestYear={latestYear}
              overdueDays={data.overdueDays}
              reps={data.reps}
              year={data.year}
            />
          )}
        </SurveyPanel>

        <SurveyPanel lead={teamTnaLabels.lead} title={`${teamTnaLabels.heading} · ${data.year}`}>
          <RepDevelopmentTeamTna reps={data.reps} year={data.year} />
        </SurveyPanel>
      </RepDevelopmentListScope>
    </div>
  );

  // The tabs are for whoever opens this list, and a rep never does: both pages send a rep to their own record.
  return (
    <RepDevelopmentViews board={data.viewer.canOpenBoard} settings={data.viewer.canChangeSettings}>
      {list}
    </RepDevelopmentViews>
  );
}
