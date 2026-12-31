// THE FIELD COACHING REPORTS I WROTE (owner, 28 Dec 2026): what I have not submitted, what is pending and
// on whom, and what everybody acknowledged (src/lib/coaching/rep-development/my-reports.ts holds the rule).
// A server component. The table fits its own width; below 760px of room each report is a card.

import Link from "next/link";

import { SurveyPanel, surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import { phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-tokens";
import {
  myCoachingReportGroups,
  type MyCoachingReportGroup,
  type MyCoachingReportRow,
  type MyCoachingReports,
  type MyCoachingReportStep,
} from "@/lib/coaching/rep-development/my-reports";
import { cn } from "@/lib/utils";

import { formatFormDate } from "./rep-development-parts";

const groupTone: Record<MyCoachingReportGroup, string> = {
  acknowledged: "text-emerald-700",
  notSubmitted: "text-orange-700",
  pending: "text-amber-800",
};

function StepText({ step }: { step: MyCoachingReportStep }) {
  if (step.state === "done") {
    return (
      <>
        <span className="block font-bold text-emerald-700">Acknowledged</span>
        <span className="block tabular-nums text-slate-500">{formatFormDate(step.day)}</span>
      </>
    );
  }
  return step.state === "waiting" ? <span className="font-bold text-amber-800">Pending</span> : <span className="text-slate-500">Not yet</span>;
}

function StatusLine({ row }: { row: MyCoachingReportRow }) {
  return (
    <>
      <span className={cn("block break-words font-bold", groupTone[row.group])}>{row.statusLine}</span>
      {row.waitingDays !== null ? (
        <span className="block tabular-nums text-slate-500">
          {row.waitingDays === 0 ? "Since today" : `For ${row.waitingDays} ${row.waitingDays === 1 ? "day" : "days"}`}
        </span>
      ) : null}
    </>
  );
}

function OpenButton({ row }: { row: MyCoachingReportRow }) {
  return (
    <Link className={cn(row.group === "notSubmitted" ? phxButtonAccentClassName : phxButtonGhostClassName, "justify-center")} href={row.href}>
      {row.action}
    </Link>
  );
}

/** A draft or a report not started: nobody can acknowledge it yet, so it is one line with one button. */
function NotSubmittedList({ rows }: { rows: readonly MyCoachingReportRow[] }) {
  return (
    <ul className="divide-y divide-slate-200 border border-l-4 border-slate-200 border-l-orange-500">
      {rows.map((row) => (
        <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" key={row.key}>
          <div className="min-w-0 text-xs">
            <p className="break-words text-sm font-black text-slate-900">
              {row.repName} · {formatFormDate(row.visitDate)}
            </p>
            <StatusLine row={row} />
          </div>
          <span className="flex shrink-0 flex-col">
            <OpenButton row={row} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function SubmittedList({ rows }: { rows: readonly MyCoachingReportRow[] }) {
  return (
    <div className="@container min-w-0">
      <table className="hidden w-full table-fixed border-collapse text-xs @min-[760px]:table">
        <colgroup>
          <col className="w-[21%]" />
          <col className="w-[12%]" />
          <col className="w-[13%]" />
          <col className="w-[13%]" />
          <col className="w-[13%]" />
          <col className="w-[17%]" />
          <col className="w-[11%]" />
        </colgroup>
        <thead>
          <tr className={surveyHeadRow}>
            <th className={surveyHeadCell} scope="col">Visit</th>
            <th className={surveyHeadCell} scope="col">Submitted</th>
            {rows[0]?.steps.map((step) => (
              <th className={surveyHeadCell} key={step.label} scope="col">{step.label}</th>
            ))}
            <th className={surveyHeadCell} scope="col">Status</th>
            <th className={surveyHeadCell} scope="col">Report</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className={surveyBodyRow} key={row.key}>
              <td className={surveyBodyCell}>
                <span className="block font-black text-slate-900">{row.repName}</span>
                <span className="block tabular-nums text-slate-500">{formatFormDate(row.visitDate)}</span>
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{formatFormDate(row.submittedDay)}</td>
              {row.steps.map((step) => (
                <td className={surveyBodyCell} key={step.label}>
                  <StepText step={step} />
                </td>
              ))}
              <td className={surveyBodyCell}>
                <StatusLine row={row} />
              </td>
              <td className={surveyBodyCell}>
                <OpenButton row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-2 @min-[760px]:hidden">
        {rows.map((row) => (
          <li className="border border-slate-200 bg-white p-3 text-xs" key={row.key}>
            <p className="break-words text-sm font-black text-slate-900">{row.repName}</p>
            <p className="mt-0.5 text-slate-500">
              Visit {formatFormDate(row.visitDate)} · Submitted {formatFormDate(row.submittedDay)}
            </p>
            <div className="mt-2">
              <StatusLine row={row} />
            </div>
            <dl className="mt-3 grid grid-cols-1 divide-y divide-slate-100 border-y border-slate-100 @min-[460px]:grid-cols-3 @min-[460px]:divide-y-0">
              {row.steps.map((step) => (
                <div className="flex items-start justify-between gap-3 py-2 @min-[460px]:block" key={step.label}>
                  <dt className="text-slate-500">{step.label}</dt>
                  <dd className="text-right @min-[460px]:text-left">
                    <StepText step={step} />
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex flex-col">
              <OpenButton row={row} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MyCoachingReportsList({ data }: { data: MyCoachingReports }) {
  return (
    <div className="min-w-0 space-y-4">
      {myCoachingReportGroups.map((group) => {
        const rows = data.rows.filter((row) => row.group === group.key);
        return (
          <SurveyPanel key={group.key} title={`${group.title} · ${data.counts[group.key]}`}>
            {rows.length === 0 ? (
              <p className="text-sm text-slate-600">{group.empty}</p>
            ) : group.key === "notSubmitted" ? (
              <NotSubmittedList rows={rows} />
            ) : (
              <SubmittedList rows={rows} />
            )}
          </SurveyPanel>
        );
      })}
    </div>
  );
}
