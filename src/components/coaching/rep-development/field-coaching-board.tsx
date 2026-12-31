"use client";

// THE FIELD COACHING BOARD (owner, 13 Dec 2026, part D — OF-0006 follows every District Manager's
// coaching). A tab beside the Rep Development list for the Training Manager and the managers above the
// District Managers (access.ts, canOpenFieldCoachingBoard). One month at a time, narrowed by line and
// by region:
//
//   per District Manager   (and a row for the Training Manager's own reports, Planned and Owed "Not asked")
//                          rep-days planned in his sent weekly plans, reports shared, days owed, where
//                          his shared reports wait (the rep, the Training Manager, the second line),
//                          the chains completed and his reports' average
//   per skill              the average of each of the twenty-five skills over the month's shared
//                          reports, weakest first, and who follows it up — "Medical / product
//                          knowledge" is the line's Product Manager's (the golden rule), every other
//                          skill the Training Manager's
//
// The figures are worked out on the server (board.ts, service.ts getFieldCoachingBoard) and read when
// the tab opens or a filter changes. Every table fits its own width: all columns when there is room,
// one card per row when there is not; never a sideways scroll.

import { useEffect, useMemo, useState, type ReactNode } from "react";

import { SurveyPanel, surveyBodyCell, surveyBodyRow, surveyHeadCell, surveyHeadRow } from "@/components/coaching/skills-survey/skills-survey-parts";
import { FormError, FormField, phxButtonGhostClassName, phxSelectClassName } from "@/components/ui/form-kit";
import type { FieldCoachingBoardRow, FieldCoachingBoardSkill } from "@/lib/coaching/rep-development/board";
import type { FieldCoachingBoardView } from "@/lib/coaching/rep-development/service";
import { fieldCoachingTitle } from "@/lib/coaching/rep-development/vocabulary";
import { cn } from "@/lib/utils";

import { Figure, FigureStrip, RailNote, Score, formatFormDate } from "./rep-development-parts";

const BOARD_API = "/api/coaching/rep-development/board";

/** The Excel file of the month on screen (owner, 20 Dec 2026): the board's own filters, read again on the server. */
function exportHref(view: Pick<FieldCoachingBoardView, "month" | "line" | "region">): string {
  const params = new URLSearchParams({ month: view.month });
  if (view.line) params.set("line", view.line);
  if (view.region) params.set("region", view.region);
  return `${BOARD_API}/export?${params.toString()}`;
}

type Filters = { month: string; line: string; region: string };
type BoardRead = { view: FieldCoachingBoardView } | { problem: string };

async function readBoard(filters: Filters): Promise<BoardRead> {
  const params = new URLSearchParams();
  if (filters.month) params.set("month", filters.month);
  if (filters.line) params.set("line", filters.line);
  if (filters.region) params.set("region", filters.region);
  try {
    const response = await fetch(`${BOARD_API}?${params.toString()}`, { cache: "no-store" });
    const body = (await response.json().catch(() => ({}))) as { data?: FieldCoachingBoardView; error?: string };
    if (!response.ok || !body.data) return { problem: body.error ?? "The Field coaching board could not be read." };
    return { view: body.data };
  } catch {
    return { problem: "The Field coaching board could not be read. Please try again." };
  }
}

function CardField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="break-words text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-500">{label}</dt>
      <dd className="mt-0.5 break-words font-bold text-slate-900">{children}</dd>
    </div>
  );
}

function Owed({ count }: { count: number }) {
  return <span className={cn("tabular-nums", count > 0 ? "font-black text-orange-700" : "text-slate-400")}>{count}</span>;
}

/** The Training Manager's own row: she plans no rep-days and owes no report, so neither is a 0. */
function NotAsked() {
  return <span className="text-slate-400">Not asked</span>;
}

/** "Rep 2 · Training Manager 1 · Second line 0", only the steps that hold something. */
function waitingText(row: Pick<FieldCoachingBoardRow, "waitingRep" | "waitingTrainingManager" | "waitingSecondLine">): string {
  const parts = [
    row.waitingRep ? `Rep ${row.waitingRep}` : "",
    row.waitingTrainingManager ? `Training Manager ${row.waitingTrainingManager}` : "",
    row.waitingSecondLine ? `Second line ${row.waitingSecondLine}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "None";
}

function sharedText(row: Pick<FieldCoachingBoardRow, "filed" | "notHeld" | "drafts">): string {
  const extra = [row.notHeld ? `${row.notHeld} did not take place` : "", row.drafts ? `${row.drafts} in draft` : ""].filter(Boolean);
  return extra.length ? `${row.filed} (${extra.join(", ")})` : String(row.filed);
}

function ManagersTable({ rows }: { rows: readonly FieldCoachingBoardRow[] }) {
  return (
    <div className="@container min-w-0">
      <table className="hidden w-full table-fixed border-collapse text-xs @min-[860px]:table">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[9.8%]" />
          <col className="w-[16%]" />
          <col className="w-[8%]" />
          <col className="w-[21%]" />
          <col className="w-[11.7%]" />
          <col className="w-[9.5%]" />
        </colgroup>
        <thead>
          <tr className={surveyHeadRow}>
            <th className={surveyHeadCell} scope="col">Written by</th>
            <th className={surveyHeadCell} scope="col">Planned rep-days</th>
            <th className={surveyHeadCell} scope="col">Reports shared</th>
            <th className={surveyHeadCell} scope="col">Owed</th>
            <th className={surveyHeadCell} scope="col">Waiting to acknowledge</th>
            <th className={surveyHeadCell} scope="col">Completed</th>
            <th className={surveyHeadCell} scope="col">Average</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className={surveyBodyRow} key={row.managerHrId}>
              <td className={surveyBodyCell}>
                <span className="block font-bold text-slate-900">{row.managerName}</span>
                {row.detail ? <span className="block text-slate-500">{row.detail}</span> : null}
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{row.trainingManager ? <NotAsked /> : row.planned}</td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{sharedText(row)}</td>
              <td className={surveyBodyCell}>{row.trainingManager ? <NotAsked /> : <Owed count={row.owed} />}</td>
              <td className={surveyBodyCell}>{waitingText(row)}</td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{row.completed}</td>
              <td className={cn(surveyBodyCell, "font-bold text-slate-900")}>
                <Score value={row.average} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-2 @min-[860px]:hidden">
        {rows.map((row) => (
          <li className="border border-slate-200 bg-white p-3 text-xs" key={row.managerHrId}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-black text-slate-900">{row.managerName}</p>
                {row.detail ? <p className="break-words text-slate-500">{row.detail}</p> : null}
              </div>
              <p className="shrink-0 text-right">
                <span className="block text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-500">Owed</span>
                <span className="text-base">{row.trainingManager ? <NotAsked /> : <Owed count={row.owed} />}</span>
              </p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 @min-[460px]:grid-cols-4">
              <CardField label="Planned rep-days">
                {row.trainingManager ? <NotAsked /> : <span className="tabular-nums">{row.planned}</span>}
              </CardField>
              <CardField label="Reports shared">
                <span className="tabular-nums">{sharedText(row)}</span>
              </CardField>
              <CardField label="Completed">
                <span className="tabular-nums">{row.completed}</span>
              </CardField>
              <CardField label="Average">
                <Score value={row.average} />
              </CardField>
              <div className="col-span-2 @min-[460px]:col-span-4">
                <CardField label="Waiting to acknowledge">{waitingText(row)}</CardField>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SkillsTable({ skills }: { skills: readonly FieldCoachingBoardSkill[] }) {
  return (
    <div className="@container min-w-0">
      <table className="hidden w-full table-fixed border-collapse text-xs @min-[760px]:table">
        <colgroup>
          <col className="w-[44%]" />
          <col className="w-[12%]" />
          <col className="w-[12%]" />
          <col className="w-[12%]" />
          <col className="w-[20%]" />
        </colgroup>
        <thead>
          <tr className={surveyHeadRow}>
            <th className={surveyHeadCell} scope="col">Skill</th>
            <th className={surveyHeadCell} scope="col">Average</th>
            <th className={surveyHeadCell} scope="col">Rated</th>
            <th className={surveyHeadCell} scope="col">N/O</th>
            <th className={surveyHeadCell} scope="col">Followed up by</th>
          </tr>
        </thead>
        <tbody>
          {skills.map((skill) => (
            <tr className={surveyBodyRow} key={skill.key}>
              <td className={surveyBodyCell}>
                <span className="block font-bold text-slate-900">{skill.name}</span>
                <span className="block text-slate-500">{skill.sectionName}</span>
              </td>
              <td className={cn(surveyBodyCell, "font-bold", skill.average !== null && skill.average < 2.5 ? "text-orange-700" : "text-slate-900")}>
                <Score value={skill.average} />
              </td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{skill.rated}</td>
              <td className={cn(surveyBodyCell, "tabular-nums")}>{skill.notObserved}</td>
              <td className={surveyBodyCell}>{skill.owner}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="space-y-2 @min-[760px]:hidden">
        {skills.map((skill) => (
          <li className="border border-slate-200 bg-white p-3 text-xs" key={skill.key}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="break-words text-sm font-black text-slate-900">{skill.name}</p>
                <p className="break-words text-slate-500">{skill.sectionName}</p>
              </div>
              <p className={cn("shrink-0 text-base font-black", skill.average !== null && skill.average < 2.5 ? "text-orange-700" : "text-slate-900")}>
                <Score value={skill.average} />
              </p>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2">
              <CardField label="Rated">
                <span className="tabular-nums">{skill.rated}</span>
              </CardField>
              <CardField label="N/O">
                <span className="tabular-nums">{skill.notObserved}</span>
              </CardField>
              <CardField label="Followed up by">{skill.owner}</CardField>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FieldCoachingBoard() {
  const [filters, setFilters] = useState<Filters>({ line: "", month: "", region: "" });
  const [read, setRead] = useState<BoardRead | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let open = true;
    void readBoard(filters).then((result) => {
      if (!open) return;
      setRead(result);
      setLoading(false);
    });
    return () => {
      open = false;
    };
  }, [filters, attempt]);

  const change = (next: Partial<Filters>) => {
    setLoading(true);
    setFilters((current) => ({ ...current, ...next }));
  };

  const view = read && "view" in read ? read.view : null;
  const skills = useMemo(
    () =>
      view
        ? [...view.skills].sort((left, right) => {
            if (left.average === null && right.average === null) return 0;
            if (left.average === null) return 1;
            if (right.average === null) return -1;
            return left.average - right.average;
          })
        : [],
    [view],
  );

  if (read && "problem" in read) {
    return (
      <SurveyPanel title="Field coaching">
        <FormError>{read.problem}</FormError>
        <button
          className={`${phxButtonGhostClassName} mt-3`}
          onClick={() => {
            setLoading(true);
            setRead(null);
            setAttempt((count) => count + 1);
          }}
          type="button"
        >
          Try again
        </button>
      </SurveyPanel>
    );
  }
  if (!view) {
    return (
      <SurveyPanel title="Field coaching">
        <p className="text-sm text-slate-600">Reading the month&apos;s coaching visits.</p>
      </SurveyPanel>
    );
  }

  const beforeRequired = `${view.month}-31` < view.requiredFrom;

  return (
    <div className="min-w-0 space-y-4">
      <SurveyPanel
        lead={`Every ${fieldCoachingTitle} of the month, per District Manager, and the Training Manager's own reports beside them: the days planned with a rep, the reports shared and still owed, and where each report waits to be acknowledged.`}
        title={`Field coaching · ${view.monthLabel}`}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField htmlFor="fcb-month" label="Month">
            <select className={phxSelectClassName} id="fcb-month" onChange={(event) => change({ month: event.target.value })} value={view.month}>
              {view.months.map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </select>
          </FormField>
          <FormField htmlFor="fcb-line" label="Line">
            <select className={phxSelectClassName} id="fcb-line" onChange={(event) => change({ line: event.target.value })} value={view.line ?? ""}>
              <option value="">Every line</option>
              {view.lines.map((line) => (
                <option key={line} value={line}>
                  {line}
                </option>
              ))}
            </select>
          </FormField>
          <FormField htmlFor="fcb-region" label="Region">
            <select className={phxSelectClassName} id="fcb-region" onChange={(event) => change({ region: event.target.value })} value={view.region ?? ""}>
              <option value="">Every region</option>
              {view.regions.map((region) => (
                <option key={region} value={region}>
                  {region}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          {loading ? <p className="text-xs font-semibold text-slate-500">Reading the month again.</p> : <span />}
          <a className={phxButtonGhostClassName} download href={exportHref(view)}>
            Download Excel
          </a>
        </div>
        <FigureStrip className="mt-4">
          <Figure label="Planned rep-days">{view.totals.planned}</Figure>
          <Figure label="Reports shared" note={view.totals.drafts ? `${view.totals.drafts} more in draft` : undefined}>
            {view.totals.filed}
          </Figure>
          <Figure label="Owed" note={beforeRequired ? `Owed from ${formatFormDate(view.requiredFrom)}` : undefined}>
            <span className={view.totals.owed > 0 ? "text-orange-700" : undefined}>{view.totals.owed}</span>
          </Figure>
          <Figure label="Waiting for the Training Manager">{view.totals.waitingTrainingManager}</Figure>
        </FigureStrip>
        <div className="mt-4">
          {view.rows.length === 0 ? (
            <p className="text-sm text-slate-600">No District Manager planned a day with a rep, and nobody wrote a report, in this view in {view.monthLabel}.</p>
          ) : (
            <ManagersTable rows={view.rows} />
          )}
        </div>
        {beforeRequired ? (
          <div className="mt-4">
            <RailNote>
              A planned day owes a report from {formatFormDate(view.requiredFrom)}. Earlier months show the reports written, and nothing as owed.
            </RailNote>
          </div>
        ) : null}
      </SurveyPanel>

      <SurveyPanel
        lead={`The average of each skill over the ${view.reportCount} shared ${view.reportCount === 1 ? "report" : "reports"} of ${view.monthLabel}, weakest first. Skills marked N/O are left out of the average. Medical and product knowledge is followed up by the line's Product Manager.`}
        title="Skills across the team"
      >
        {view.reportCount === 0 ? (
          <p className="text-sm text-slate-600">No report was shared in {view.monthLabel} yet.</p>
        ) : (
          <SkillsTable skills={skills} />
        )}
      </SurveyPanel>
    </div>
  );
}
