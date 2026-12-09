// REP DEVELOPMENT — the list a manager or a company reader opens (owner, 9 Dec 2026, Salma Labib's
// three forms): every Medical Rep he may read, and where each of the Field Coaching Report, the MR
// Competency Survey and the Performance Appraisal stands for the year. Under it, the Competency
// Survey's last page — the Team Training Needs Analysis — worked out from the District Manager
// ratings handed in so far.
//
// A server component: nothing here holds state, the year is a link. Every table fits its own width —
// all columns when there is room, one card per row when there is not; never a sideways scroll.

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-kit";
import {
  CardField,
  SurveyPanel,
  surveyBodyCell,
  surveyBodyRow,
  surveyHeadCell,
  surveyHeadRow,
} from "@/components/coaching/skills-survey/skills-survey-parts";
import { formatScore } from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentRepRow, RepDevelopmentWorkspace as RepDevelopmentWorkspaceData } from "@/lib/coaching/rep-development/service";
import {
  competencies,
  competencyLabels,
  competencySurveyTitle,
  competencyTrainingOwner,
  fieldCoachingTitle,
  repDevelopmentTabs,
  teamTnaLabels,
  teamTnaPriorities,
  type TeamTnaPriority,
} from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { Score, StatusText, formatFormDate } from "./rep-development-parts";

const tnaTone: Record<TeamTnaPriority, string> = {
  [teamTnaPriorities.high]: "text-rose-700",
  [teamTnaPriorities.medium]: "text-amber-800",
  [teamTnaPriorities.low]: "text-emerald-700",
  [teamTnaPriorities.noData]: "text-slate-400",
};

/** An address with the tab and the year it carries; the first tab and the latest year are the bare address. */
export function repDevelopmentHref(baseHref: string, query: { tab?: string; year?: number }): string {
  const params = new URLSearchParams();
  if (query.tab && query.tab !== "coaching") params.set("tab", query.tab);
  if (query.year) params.set("year", String(query.year));
  const text = params.toString();
  return text ? `${baseHref}?${text}` : baseHref;
}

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

function CoachingCell({ rep }: { rep: RepDevelopmentRepRow }) {
  if (rep.coaching.count === 0) return <span className="text-slate-400">No report yet</span>;
  return (
    <>
      <p className="font-bold text-slate-900">
        {rep.coaching.count} {rep.coaching.count === 1 ? "report" : "reports"} · <Score value={rep.coaching.average} />
      </p>
      <p className="mt-0.5 text-slate-500">Last visit {formatFormDate(rep.coaching.lastVisitDate)}</p>
    </>
  );
}

function AppraisalCell({ rep }: { rep: RepDevelopmentRepRow }) {
  return (
    <>
      <StatusText status={rep.appraisal.status} />
      {rep.appraisal.finalRating !== null ? (
        <p className="mt-0.5 text-slate-600">
          <span className="font-bold tabular-nums text-slate-900">{formatScore(rep.appraisal.finalRating)}</span> {rep.appraisal.rating}
          {rep.appraisal.provisional ? " · provisional" : ""}
        </p>
      ) : null}
    </>
  );
}

export function RepDevelopmentWorkspace({ data, hrefBase }: { data: RepDevelopmentWorkspaceData; hrefBase: string }) {
  const latestYear = data.years[data.years.length - 1] ?? data.year;
  const yearQuery = data.year === latestYear ? "" : `?year=${data.year}`;
  const repHref = (rep: RepDevelopmentRepRow) => `${hrefBase}/${encodeURIComponent(rep.hrId)}${yearQuery}`;
  const competencyName = new Map(competencies.map((entry) => [entry.id, entry.name]));

  const action = (rep: RepDevelopmentRepRow) => (
    <Link className={cn(rep.canFill ? phxButtonAccentClassName : phxButtonGhostClassName, "w-full justify-center")} href={repHref(rep)}>
      Open
      <ChevronRight className="h-4 w-4" />
    </Link>
  );

  return (
    <div className="min-w-0 space-y-4">
      <SurveyPanel
        action={<YearLinks baseHref={hrefBase} year={data.year} years={data.years} />}
        lead={
          data.viewer.canFill
            ? "Open a Medical Representative to write a Field Coaching Report, rate the Competency Survey or write the appraisal."
            : "Where each Medical Representative's three forms stand. Open one to read it."
        }
        title={`Medical Representatives · ${data.year}`}
      >
        {data.reps.length === 0 ? (
          <p className="text-sm text-slate-600">No Medical Representative is in your team.</p>
        ) : (
          <div className="@container min-w-0">
            <table className="hidden w-full table-fixed border-collapse text-xs @min-[860px]:table">
              <colgroup>
                <col className="w-[26%]" />
                <col className="w-[20%]" />
                <col className="w-[20%]" />
                <col className="w-[22%]" />
                <col className="w-[12%]" />
              </colgroup>
              <thead>
                <tr className={surveyHeadRow}>
                  <th className={surveyHeadCell} scope="col">Medical Representative</th>
                  <th className={surveyHeadCell} scope="col">{fieldCoachingTitle}</th>
                  <th className={surveyHeadCell} scope="col">{competencySurveyTitle}</th>
                  <th className={surveyHeadCell} scope="col">{repDevelopmentTabs.appraisal}</th>
                  <th className={surveyHeadCell} scope="col">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.reps.map((rep) => (
                  <tr className={surveyBodyRow} key={rep.hrId}>
                    <td className={surveyBodyCell}>
                      <p className="font-bold text-slate-900">{rep.name}</p>
                      <p className="mt-0.5 text-slate-500">{[rep.lineName, rep.districtName, rep.managerName].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className={surveyBodyCell}>
                      <CoachingCell rep={rep} />
                    </td>
                    <td className={surveyBodyCell}>
                      <StatusText status={rep.competency} />
                    </td>
                    <td className={surveyBodyCell}>
                      <AppraisalCell rep={rep} />
                    </td>
                    <td className={surveyBodyCell}>{action(rep)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="space-y-2 @min-[860px]:hidden">
              {data.reps.map((rep) => (
                <li className="border border-slate-200 bg-white p-3 text-xs" key={rep.hrId}>
                  <p className="break-words text-sm font-black text-slate-900">{rep.name}</p>
                  <p className="mt-0.5 break-words text-slate-500">{[rep.lineName, rep.districtName, rep.managerName].filter(Boolean).join(" · ")}</p>
                  <dl className="mt-3 grid grid-cols-1 gap-2 @min-[460px]:grid-cols-3">
                    <CardField label={fieldCoachingTitle}>
                      <CoachingCell rep={rep} />
                    </CardField>
                    <CardField label={competencySurveyTitle}>
                      <StatusText status={rep.competency} />
                    </CardField>
                    <CardField label={repDevelopmentTabs.appraisal}>
                      <AppraisalCell rep={rep} />
                    </CardField>
                  </dl>
                  <div className="mt-3">{action(rep)}</div>
                </li>
              ))}
            </ul>
          </div>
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
