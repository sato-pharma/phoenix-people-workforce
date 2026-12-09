// REP DEVELOPMENT — the list a manager or a company reader opens (owner, 9 Dec 2026, Salma Labib's
// three forms): every Medical Rep he may read, and where each of the Field Coaching Report, the MR
// Competency Survey and the Performance Appraisal stands for the year. Under it, the Competency
// Survey's last page — the Team Training Needs Analysis — worked out from the District Manager
// ratings handed in so far.
//
// A server component: the year is a link. The reps' own list is the one client part (the finder, the
// filters and the order: rep-development-finder.tsx), and above it sit the doors onto the related
// modules. Every table fits its own width — all columns when there is room, one card per row when
// there is not; never a sideways scroll.

import Link from "next/link";

import {
  CardField,
  SurveyPanel,
  surveyBodyCell,
  surveyBodyRow,
  surveyHeadCell,
  surveyHeadRow,
} from "@/components/coaching/skills-survey/skills-survey-parts";
import { formatScore } from "@/lib/coaching/rep-development/calculations";
import { repDevelopmentHref, type RepDevelopmentListFilters, type RepDevelopmentModuleLink } from "@/lib/coaching/rep-development/links";
import type { RepDevelopmentWorkspace as RepDevelopmentWorkspaceData } from "@/lib/coaching/rep-development/service";
import {
  competencies,
  competencyLabels,
  competencyTrainingOwner,
  teamTnaLabels,
  teamTnaPriorities,
  type TeamTnaPriority,
} from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { RepDevelopmentRepList } from "./rep-development-finder";
import { ModuleLinks, Score } from "./rep-development-parts";

export { repDevelopmentHref };

const tnaTone: Record<TeamTnaPriority, string> = {
  [teamTnaPriorities.high]: "text-rose-700",
  [teamTnaPriorities.medium]: "text-amber-800",
  [teamTnaPriorities.low]: "text-emerald-700",
  [teamTnaPriorities.noData]: "text-slate-400",
};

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
  const competencyName = new Map(competencies.map((entry) => [entry.id, entry.name]));

  return (
    <div className="min-w-0 space-y-4">
      <ModuleLinks links={links} />

      <SurveyPanel
        action={<YearLinks baseHref={hrefBase} year={data.year} years={data.years} />}
        lead={
          data.viewer.canFill
            ? "Every cell opens its own form: the coaching figure opens the latest report, and the last column is the next step for that rep."
            : "Where each Medical Representative's three forms stand. Every cell opens its own form, and the last column says what is waiting and on whom."
        }
        title={`Medical Representatives · ${data.year}`}
      >
        {data.reps.length === 0 ? (
          <p className="text-sm text-slate-600">No Medical Representative is in your team.</p>
        ) : (
          <RepDevelopmentRepList
            hrefBase={hrefBase}
            initialFilters={filters}
            initialSort={sort}
            key={data.year}
            latestYear={latestYear}
            reps={data.reps}
            year={data.year}
          />
        )}
      </SurveyPanel>

      <SurveyPanel lead={teamTnaLabels.lead} title={`${teamTnaLabels.heading} · ${data.year}`}>
        {data.teamTna.repsRated === 0 ? (
          <p className="text-sm text-slate-600">
            No District Manager has handed in a Competency Survey for {data.year} yet. The team&apos;s training needs appear here as they do.
          </p>
        ) : (
          <div className="@container min-w-0">
            <p className="mb-3 text-sm text-slate-600">
              {teamTnaLabels.repsRated}: <span className="font-black tabular-nums text-slate-900">{data.teamTna.repsRated}</span>
            </p>
            <table className="hidden w-full table-fixed border-collapse text-xs @min-[820px]:table">
              <colgroup>
                <col className="w-[34%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[12%]" />
                <col className="w-[10%]" />
                <col className="w-[10%]" />
                <col className="w-[14%]" />
              </colgroup>
              <thead>
                <tr className={surveyHeadRow}>
                  <th className={surveyHeadCell} scope="col">{competencyLabels.competency}</th>
                  <th className={surveyHeadCell} scope="col">{competencyLabels.target}</th>
                  <th className={surveyHeadCell} scope="col">{teamTnaLabels.teamAverage}</th>
                  <th className={surveyHeadCell} scope="col">{teamTnaLabels.belowTarget}</th>
                  <th className={surveyHeadCell} scope="col">{teamTnaLabels.percentBelow}</th>
                  <th className={surveyHeadCell} scope="col">{teamTnaLabels.priority}</th>
                  <th className={surveyHeadCell} scope="col">{teamTnaLabels.trainingOwner}</th>
                </tr>
              </thead>
              <tbody>
                {data.teamTna.rows.map((row) => (
                  <tr className={surveyBodyRow} key={row.id}>
                    <td className={surveyBodyCell}>
                      <span className="tabular-nums text-slate-400">{row.id}</span>{" "}
                      <span className="font-bold text-slate-900">{competencyName.get(row.id)}</span>
                    </td>
                    <td className={cn(surveyBodyCell, "tabular-nums")}>{row.target}</td>
                    <td className={cn(surveyBodyCell, "font-bold text-slate-900")}>
                      <Score value={row.teamAverage} />
                    </td>
                    <td className={cn(surveyBodyCell, "tabular-nums")}>
                      {row.belowTarget} of {row.repsRated}
                    </td>
                    <td className={cn(surveyBodyCell, "tabular-nums")}>
                      {row.percentBelow === null ? <span className="text-slate-400">-</span> : `${formatScore(row.percentBelow, 1)}%`}
                    </td>
                    <td className={cn(surveyBodyCell, "font-bold", tnaTone[row.priority])}>{row.priority}</td>
                    <td className={surveyBodyCell}>{competencyTrainingOwner(row.id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="space-y-2 @min-[820px]:hidden">
              {data.teamTna.rows.map((row) => (
                <li className="border border-slate-200 bg-white p-3 text-xs" key={row.id}>
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words text-sm font-black text-slate-900">
                      <span className="tabular-nums text-slate-400">{row.id}</span> {competencyName.get(row.id)}
                    </p>
                    <p className={cn("shrink-0 font-bold", tnaTone[row.priority])}>{row.priority}</p>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-2 @min-[460px]:grid-cols-4">
                    <CardField label={competencyLabels.target}>
                      <span className="tabular-nums">{row.target}</span>
                    </CardField>
                    <CardField label={teamTnaLabels.teamAverage}>
                      <Score value={row.teamAverage} />
                    </CardField>
                    <CardField label={teamTnaLabels.percentBelow}>
                      <span className="tabular-nums">
                        {row.percentBelow === null ? "-" : `${formatScore(row.percentBelow, 1)}%`} ({row.belowTarget} of {row.repsRated})
                      </span>
                    </CardField>
                    <CardField label={teamTnaLabels.trainingOwner}>{competencyTrainingOwner(row.id)}</CardField>
                  </dl>
                </li>
              ))}
            </ul>
          </div>
        )}
      </SurveyPanel>
    </div>
  );
}
