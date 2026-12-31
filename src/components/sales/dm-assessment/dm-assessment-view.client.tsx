"use client";

// DM Assessment — the screen. Every figure arrives computed (src/lib/sales/dm-assessment); this file
// only lays it out, in the Rankings explorer's identity: the light command band with its orange top
// rule, white section cards, square edges. Desktop gets tables (`table-fixed` + `<colgroup>`, never a
// horizontal scroll); a phone gets the same rows as cards. Names only — never an HR id or a code.

import { Fragment, useState, type ReactNode } from "react";
import { CalendarCheck, CalendarRange, Footprints, Grid3x3, MapPin, Store, Target, TrendingUp, Users } from "lucide-react";

import {
  achievementTone,
  BandStat,
  CommandBand,
  formatEgp,
  formatNumber,
  formatPct,
  formatPeriod,
  GrowthPill,
  LABEL_CLASS,
  ProportionBar,
  ACTUAL_COLOR,
  SectionCard,
  TABLE_HEAD_CLASS,
  TABLE_ROW_CLASS,
} from "@/components/sales/target-visuals";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { AM_NOT_ASKED, AM_NOT_ASKED_REASON } from "@/lib/crm/pm-only-rep";
import { BRICK_SALES_CAVEAT } from "@/lib/phoenix-crm/brick-report";
import type {
  AchievementFigure,
  CustomerPivot,
  DmAssessmentPage,
  DmAssessmentPayload,
  GrowthRow,
  OwnVisitLane,
  PlanLane,
  RepAssessment,
} from "@/lib/sales/dm-assessment/types";
import { cn } from "@/lib/utils";

const ACTION = "/sales/dm-assessment";
const EXPORT_ACTION = "/api/sales/dm-assessment/export";

// ── A table on a desktop, cards on a phone ───────────────────────────────────

type Column<T> = {
  label: string;
  /** A share of the table's width, e.g. "28%". */
  width: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
};

function FitTable<T>({
  columns,
  rows,
  rowKey,
  rowClassName,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  rowClassName?: (row: T) => string | undefined;
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-4 py-6 text-sm text-slate-500">{empty}</p>;
  const [first, ...rest] = columns;
  return (
    <>
      <table className="hidden w-full table-fixed text-sm md:table">
        <colgroup>
          {columns.map((column) => (
            <col key={column.label} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead className={TABLE_HEAD_CLASS}>
          <tr>
            {columns.map((column) => (
              <th key={column.label} className={cn("px-3 py-2.5 align-bottom", column.align === "right" ? "text-right" : "text-left")}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cn(TABLE_ROW_CLASS, rowClassName?.(row))}>
              {columns.map((column) => (
                <td
                  key={column.label}
                  className={cn("break-words px-3 py-2.5 align-top", column.align === "right" ? "text-right tabular-nums" : "text-left")}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-slate-100 md:hidden">
        {rows.map((row) => (
          <li key={rowKey(row)} className={cn("px-4 py-3", rowClassName?.(row))}>
            <div className="break-words font-bold text-slate-900">{first.render(row)}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
              {rest.map((column) => (
                <div key={column.label} className="min-w-0">
                  <dt className={LABEL_CLASS}>{column.label}</dt>
                  <dd className="break-words tabular-nums text-slate-800">{column.render(row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function Achv({ figure }: { figure: AchievementFigure | null }) {
  if (!figure) return <span className="text-slate-400">—</span>;
  return (
    <span className="inline-flex flex-col items-end">
      <span className={cn("font-black", achievementTone(figure.pct))}>{formatPct(figure.pct)}</span>
      <span className="text-phx-xs text-slate-500">
        {formatEgp(figure.actual)} of {formatEgp(figure.target)}
      </span>
    </span>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2 Sep 2026" — spelled here, never by the browser's ICU, so the server and the page agree. */
function dateLabel(iso: string | null): string {
  if (!iso) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

// ── The filter ───────────────────────────────────────────────────────────────

function Filter({ page, dm, from, to, exportHref }: { page: DmAssessmentPage; dm: string; from: string; to: string; exportHref?: string }) {
  return (
    <form method="get" action={ACTION} className="flex w-full flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-[2_1_16rem] flex-col gap-1">
        <span className={LABEL_CLASS}>District manager</span>
        <select name="dm" defaultValue={dm} className={phxSelectClassName}>
          {page.options.map((option) => (
            <option key={option.seatId} value={option.seatId}>
              {option.lineLabel} · {option.regionName} · {option.dmName}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
        <span className={LABEL_CLASS}>From</span>
        <select name="from" defaultValue={from} className={phxSelectClassName}>
          {page.availableMonths.map((period) => (
            <option key={period} value={period}>
              {formatPeriod(period)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
        <span className={LABEL_CLASS}>To</span>
        <select name="to" defaultValue={to} className={phxSelectClassName}>
          {page.availableMonths.map((period) => (
            <option key={period} value={period}>
              {formatPeriod(period)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={phxButtonAccentClassName}>
          Show
        </button>
        <a href={ACTION} className={phxButtonGhostClassName}>
          Reset
        </a>
        {exportHref ? (
          // The file of the window on screen, not of an unsubmitted choice in the selects.
          <a href={exportHref} className={phxButtonGhostClassName}>
            Export Excel
          </a>
        ) : (
          <span className="text-sm font-bold text-slate-600">To export, pick one month: the same From and To.</span>
        )}
      </div>
    </form>
  );
}

// ── Sections ─────────────────────────────────────────────────────────────────

function DoubleVisitsSection({ payload }: { payload: DmAssessmentPayload }) {
  const dv = payload.doubleVisits;
  const max = Math.max(1, ...payload.reps.map((rep) => rep.doubleVisits.visits));
  return (
    <SectionCard
      title="Double visits by rep"
      subtitle={`${payload.visitWindow ? `${dateLabel(payload.visitWindow.from)} – ${dateLabel(payload.visitWindow.to)} · ` : ""}${formatNumber(dv.totalVisits)} double visits on ${formatNumber(dv.activeDays)} days · ${dv.repsVisited} of ${dv.teamReps} reps visited`}
      icon={Footprints}
    >
      <FitTable
        columns={[
          { label: "Rep", width: "26%", render: (rep: RepAssessment) => rep.name },
          { label: "Area", width: "20%", render: (rep) => rep.areaNames.join(" · ") || "—" },
          { label: "Visits", width: "10%", align: "right", render: (rep) => formatNumber(rep.doubleVisits.visits) },
          { label: "Days", width: "9%", align: "right", render: (rep) => formatNumber(rep.doubleVisits.days) },
          {
            label: "Share",
            width: "19%",
            render: (rep) => (
              <span className="flex flex-col gap-1">
                <span className="tabular-nums text-slate-700">{formatPct(rep.doubleVisits.share)}</span>
                <ProportionBar fraction={rep.doubleVisits.visits / max} color={ACTUAL_COLOR} />
              </span>
            ),
          },
          { label: "Last visit", width: "16%", align: "right", render: (rep) => dateLabel(rep.doubleVisits.lastDate) },
        ]}
        rows={payload.reps.filter((rep) => rep.hrId)}
        rowKey={(rep) => rep.seatId}
        rowClassName={(rep) => (rep.doubleVisits.visits === 0 ? "bg-red-50/40" : undefined)}
        empty="No rep is on this district's roster."
      />
      {dv.outsideRoster.length > 0 ? (
        <p className="border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
          Also visited, not on this roster today:{" "}
          {dv.outsideRoster.map((entry) => `${entry.name} (${formatNumber(entry.visits)})`).join(" · ")}
        </p>
      ) : null}
    </SectionCard>
  );
}

/** One lane of a rep's own visits: the count, then his rate a working day and its share of the target. */
function OwnLane({ lane }: { lane: OwnVisitLane }) {
  if (lane.notAsked)
    return (
      <span className="inline-flex flex-col items-end">
        <span className="font-black tabular-nums text-slate-900">{formatNumber(lane.visits)}</span>
        <span className="text-phx-xs text-slate-500">
          {AM_NOT_ASKED}, {AM_NOT_ASKED_REASON}
        </span>
      </span>
    );
  const attainment = lane.attainmentPct == null ? null : lane.attainmentPct / 100;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="font-black tabular-nums text-slate-900">{formatNumber(lane.visits)}</span>
      <span className="text-phx-xs text-slate-500">
        {lane.rate == null ? "no working day yet" : `${lane.rate.toFixed(2)} a day of ${lane.target}`}{" "}
        <span className={achievementTone(attainment)}>{formatPct(attainment)}</span>
      </span>
    </span>
  );
}

/** One lane of a rep's plan against actual: kept of planned and its share, then the misses and the off-plan visits. */
function PlanLaneCell({ lane }: { lane: PlanLane }) {
  if (lane.planned === 0 && lane.onLeave === 0 && lane.offPlan === 0) return <span className="text-slate-400">Nothing planned</span>;
  const kept = lane.keptPct == null ? null : lane.keptPct / 100;
  const extras = [
    `${formatNumber(lane.missed)} missed`,
    lane.waiting > 0 ? `${formatNumber(lane.waiting)} waiting` : null,
    lane.onLeave > 0 ? `${formatNumber(lane.onLeave)} on leave` : null,
    `${formatNumber(lane.offPlan)} off plan`,
  ].filter(Boolean);
  return (
    <span className="inline-flex flex-col items-end">
      <span className="tabular-nums text-slate-900">
        <span className="font-black">{formatNumber(lane.kept)}</span> of {formatNumber(lane.planned)}{" "}
        <span className={achievementTone(kept)}>{formatPct(kept)}</span>
      </span>
      <span className="text-phx-xs text-slate-500">{extras.join(" · ")}</span>
    </span>
  );
}

/**
 * 🔴 EACH REP'S PLAN AGAINST ACTUAL (owner, 30 Nov 2026: "Plan vs actual") — Phoenix CRM's own report,
 * from the day the rep started through yesterday. AM and PM apart, never added; an off-plan visit never
 * enters the kept share.
 */
function OwnPlanSection({ payload }: { payload: DmAssessmentPayload }) {
  const reps = payload.reps.filter((rep) => rep.hrId);
  return (
    <SectionCard
      title="Each rep's plan against actual"
      subtitle="Planned customers visited on their planned day, from the window or the rep's hire date to yesterday — Phoenix CRM's sent plans only. AM and PM apart."
      icon={CalendarCheck}
    >
      {!payload.ownPlanRead ? (
        <p className="px-4 py-6 text-sm text-slate-500">The plans could not be read just now; the sales and visits are unaffected.</p>
      ) : (
        <>
          <FitTable
            columns={[
              { label: "Rep", width: "24%", render: (rep: RepAssessment) => rep.name },
              { label: "From", width: "14%", render: (rep) => dateLabel(rep.ownPlan?.from ?? null) },
              {
                label: "Plan days",
                width: "12%",
                align: "right",
                render: (rep) => (rep.ownPlan ? (rep.ownPlan.planDays > 0 ? formatNumber(rep.ownPlan.planDays) : "No plan sent") : "—"),
              },
              { label: "AM kept", width: "25%", align: "right", render: (rep) => (rep.ownPlan ? <PlanLaneCell lane={rep.ownPlan.am} /> : "—") },
              { label: "PM kept", width: "25%", align: "right", render: (rep) => (rep.ownPlan ? <PlanLaneCell lane={rep.ownPlan.pm} /> : "—") },
            ]}
            rows={reps}
            rowKey={(rep) => rep.seatId}
            empty="No rep is on this district's roster."
          />
          <p className="border-t border-slate-100 px-4 py-3 text-phx-xs text-slate-500">
            A visit still waiting on a decision is neither kept nor missed. A customer dropped or handed to another rep leaves the plan from that day.
            {payload.ownPlanLeaveRead ? " A day of approved leave is neither kept nor missed." : " Approved leave could not be read, so a leave day may read as missed."}
          </p>
        </>
      )}
    </SectionCard>
  );
}

/**
 * 🔴 THE VISITS THE REP MADE HIMSELF (owner, 30 Nov 2026) — never the visits made in his area by whoever
 * held it before. AM · PM · Pharmacies are three columns apart, the call rate AM against 2 and PM
 * against 10, never added or averaged (the CRM golden rules).
 */
function OwnVisitsSection({ payload }: { payload: DmAssessmentPayload }) {
  const reps = payload.reps.filter((rep) => rep.hrId);
  return (
    <SectionCard
      title="Each rep's own visits"
      subtitle="Visits the rep logged in person, from the window or the rep's hire month to today — never the area's visits by anyone else. The call rate runs to yesterday."
      icon={MapPin}
    >
      {!payload.ownVisitsRead ? (
        <p className="px-4 py-6 text-sm text-slate-500">The reps&apos; own visits could not be read just now; the sales below are unaffected.</p>
      ) : (
        <>
          <FitTable
            columns={[
              { label: "Rep", width: "24%", render: (rep: RepAssessment) => rep.name },
              { label: "Counted from", width: "14%", render: (rep) => dateLabel(rep.ownVisits?.from ?? null) },
              { label: "AM", width: "17%", align: "right", render: (rep) => (rep.ownVisits ? <OwnLane lane={rep.ownVisits.am} /> : "—") },
              { label: "PM", width: "17%", align: "right", render: (rep) => (rep.ownVisits ? <OwnLane lane={rep.ownVisits.pm} /> : "—") },
              { label: "Pharmacies", width: "13%", align: "right", render: (rep) => (rep.ownVisits ? formatNumber(rep.ownVisits.pharmacies) : "—") },
              {
                label: "Not validated yet",
                width: "15%",
                align: "right",
                render: (rep) => (rep.ownVisits ? formatNumber(rep.ownVisits.awaitingValidation) : "—"),
              },
            ]}
            rows={reps}
            rowKey={(rep) => rep.seatId}
            empty="No rep is on this district's roster."
          />
          <p className="border-t border-slate-100 px-4 py-3 text-phx-xs text-slate-500">
            A visit to a customer not validated yet scores nothing until the customer is validated.
            {payload.ownVisitsHolidaysComplete ? "" : " A holiday month could not be read, so a rate may count a holiday as a working day."}
          </p>
        </>
      )}
    </SectionCard>
  );
}

/**
 * 🔴 The window holds ONLY unpublished months: there is no sale to show, and a sales figure prints "not
 * published", never EGP 0 (the closing rule: unpublished sales appear nowhere, and never as a zero).
 */
function salesWithheldOnly(payload: DmAssessmentPayload): boolean {
  return payload.months.length === 0 && payload.withheldMonths.length > 0;
}

function NotPublishedNote({ payload }: { payload: DmAssessmentPayload }) {
  return (
    <p className="px-4 py-6 text-sm text-slate-500">
      Not published — the {payload.withheldMonths.map(formatPeriod).join(" · ")} closing is not published yet, so no sale of it shows here.
    </p>
  );
}

function AchievementSection({ payload }: { payload: DmAssessmentPayload }) {
  if (salesWithheldOnly(payload)) {
    return (
      <SectionCard title="Achievement by rep" subtitle="The closing's own actual ÷ target, summed over the window" icon={Target}>
        <NotPublishedNote payload={payload} />
      </SectionCard>
    );
  }
  return (
    <SectionCard title="Achievement by rep" subtitle="The closing's own actual ÷ target, summed over the window" icon={Target}>
      <FitTable
        columns={[
          { label: "Rep", width: "24%", render: (rep: RepAssessment) => rep.name },
          { label: "Hired", width: "14%", render: (rep) => dateLabel(rep.hireDate) },
          { label: "Whole window", width: "21%", align: "right", render: (rep) => <Achv figure={rep.achievement.window} /> },
          { label: "Before hire", width: "20%", align: "right", render: (rep) => <Achv figure={rep.achievement.beforeHire} /> },
          { label: "Since hire", width: "21%", align: "right", render: (rep) => <Achv figure={rep.achievement.sinceHire} /> },
        ]}
        rows={payload.reps}
        rowKey={(rep) => rep.seatId}
        empty="No rep is on this district's roster."
      />
    </SectionCard>
  );
}

function GrowthTable({ rows, empty }: { rows: GrowthRow[]; empty: string }) {
  return (
    <FitTable
      columns={[
        { label: "Product", width: "26%", render: (row: GrowthRow) => row.productName },
        { label: "Before · a month", width: "19%", align: "right", render: (row) => formatEgp(row.beforeValue) },
        { label: "After · a month", width: "19%", align: "right", render: (row) => formatEgp(row.afterValue) },
        { label: "Growth", width: "17%", align: "right", render: (row) => <GrowthPill value={row.growth} /> },
        {
          label: "Units a month",
          width: "19%",
          align: "right",
          render: (row) => `${formatNumber(row.beforeUnits)} → ${formatNumber(row.afterUnits)}`,
        },
      ]}
      rows={rows}
      rowKey={(row) => row.productCode}
      empty={empty}
    />
  );
}

function RepDetail({ rep }: { rep: RepAssessment }) {
  const g = rep.growth;
  return (
    <details className={cn("group border border-slate-200 bg-white")}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 hover:bg-orange-50/40">
        <span className="min-w-0">
          <span className="block break-words text-phx-md font-black text-slate-900">{rep.name}</span>
          <span className="block break-words text-phx-xs text-slate-500">
            {rep.areaNames.join(" · ") || "No area"}
            {rep.hireDate ? ` · hired ${dateLabel(rep.hireDate)}` : ""}
            {rep.monthsBeforeHire > 0 ? ` · ${rep.monthsBeforeHire} month${rep.monthsBeforeHire === 1 ? "" : "s"} before hire in this window` : ""}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-3 text-sm">
          <span className={cn("font-black", achievementTone(rep.achievement.window.pct))}>{formatPct(rep.achievement.window.pct)}</span>
          <GrowthPill value={g.total.growth} />
          <span className="text-phx-xs font-bold uppercase tracking-[0.12em] text-orange-600 group-open:hidden">Open</span>
          <span className="hidden text-phx-xs font-bold uppercase tracking-[0.12em] text-slate-500 group-open:inline">Close</span>
        </span>
      </summary>

      <div className="space-y-5 border-t border-slate-100 py-4">
        <div>
          <p className={cn(LABEL_CLASS, "px-4 pb-2")}>Achievement month by month</p>
          <FitTable
            columns={[
              { label: "Month", width: "14%", render: (m: RepAssessment["achievement"]["months"][number]) => formatPeriod(m.period) },
              { label: "Area the closing reported", width: "26%", render: (m) => m.areaLabel || "—" },
              { label: "Rep that month", width: "22%", render: (m) => m.repThen },
              { label: "Actual", width: "13%", align: "right", render: (m) => formatEgp(m.actual) },
              { label: "Target", width: "13%", align: "right", render: (m) => formatEgp(m.target) },
              {
                label: "Ach.",
                width: "12%",
                align: "right",
                render: (m) => <span className={cn("font-black", achievementTone(m.pct))}>{formatPct(m.pct)}</span>,
              },
            ]}
            rows={rep.achievement.months}
            rowKey={(m) => m.period}
            rowClassName={(m) => (m.beforeHire ? "bg-slate-50" : undefined)}
            empty="No month of this window is counted."
          />
          {rep.monthsBeforeHire > 0 ? <p className="px-4 pt-2 text-phx-xs text-slate-500">Grey months are before the rep was hired.</p> : null}
        </div>

        <div>
          <p className={cn(LABEL_CLASS, "px-4 pb-1")}>Sales growth by product</p>
          <p className="px-4 pb-2 text-phx-xs text-slate-500">
            {g.basis === "none" ? "Too few months to compare." : `${g.beforeLabel} against ${g.afterLabel}, a month's average each.`}
          </p>
          {g.basis === "none" ? null : <GrowthTable rows={g.products} empty="No product sold in these areas in this window." />}
        </div>

        <div>
          <p className={cn(LABEL_CLASS, "px-4 pb-1")}>Sales growth by brick and product</p>
          <p className="px-4 pb-2 text-phx-xs text-slate-500">{BRICK_SALES_CAVEAT}</p>
          {rep.bricks.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-500">No brick is mapped to these areas.</p>
          ) : (
            <ul className="divide-y divide-slate-100 border-y border-slate-100">
              {rep.bricks.map((brick) => (
                <li key={brick.brickId}>
                  <details className="group/brick">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-orange-50/40">
                      <span className="min-w-0 break-words font-bold text-slate-800">
                        {brick.brickName}
                        {brick.movedDistrict ? (
                          <span className="ml-2 border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-phx-xs font-black uppercase tracking-[0.1em] text-amber-700">
                            Was under another district
                          </span>
                        ) : null}
                      </span>
                      <span className="flex flex-wrap items-center gap-3 text-sm tabular-nums text-slate-600">
                        {g.basis === "none" ? null : (
                          <>
                            <span>
                              {formatEgp(brick.beforeValue)} → {formatEgp(brick.afterValue)}
                            </span>
                            <GrowthPill value={brick.growth} />
                          </>
                        )}
                      </span>
                    </summary>
                    <div className="space-y-3 bg-slate-50/60 pb-3 pt-1">
                      <div className="flex flex-wrap gap-1.5 px-4">
                        {brick.months.map((month) => (
                          <span
                            key={month.period}
                            className={cn(
                              "border px-2 py-1 text-phx-xs",
                              month.beforeHire ? "border-slate-200 bg-slate-100 text-slate-600" : "border-slate-200 bg-white text-slate-800",
                            )}
                          >
                            <span className="font-bold">{formatPeriod(month.period)}</span> · {formatEgp(month.value)}
                            {month.region ? ` · ${month.region}` : ""}
                            {month.bookedArea ? ` · ${month.bookedArea}` : ""}
                          </span>
                        ))}
                      </div>
                      {g.basis === "none" ? null : <GrowthTable rows={brick.products} empty="Nothing sold on this brick in this window." />}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}

// ── Count of customer — the owner's pivot ────────────────────────────────────

/** A brick's month with no buyer is blank, as in his pivot; an area or a total shows its 0. */
const countCell = (value: number, blankZero: boolean) => (value === 0 && blankZero ? "" : formatNumber(value));

function MonthHead({ period }: { period: string }) {
  const [year, month] = period.split("-");
  return (
    <>
      <span className="block">{MONTHS[Number(month) - 1] ?? period}</span>
      <span className="block text-phx-xs font-semibold opacity-80">{year}</span>
    </>
  );
}

function CustomerPivotTable({ pivot, months }: { pivot: CustomerPivot; months: string[] }) {
  const labelWidth = months.length > 8 ? 24 : 30;
  const totalWidth = 9;
  const monthWidth = (100 - labelWidth - totalWidth) / Math.max(1, months.length);
  const cell = "px-2 py-2 text-right tabular-nums";
  return (
    <>
      <table className="hidden w-full table-fixed border-collapse text-sm md:table">
        <colgroup>
          <col style={{ width: `${labelWidth}%` }} />
          {months.map((period) => (
            <col key={period} style={{ width: `${monthWidth}%` }} />
          ))}
          <col style={{ width: `${totalWidth}%` }} />
        </colgroup>
        <thead className={TABLE_HEAD_CLASS}>
          <tr>
            <th className="px-3 py-2.5 text-left align-bottom">Row labels</th>
            {months.map((period) => (
              <th key={period} className="px-2 py-2.5 text-right align-bottom">
                <MonthHead period={period} />
              </th>
            ))}
            <th className="px-2 py-2.5 text-right align-bottom">Grand total</th>
          </tr>
        </thead>
        <tbody>
          {pivot.areas.map((area) => (
            <Fragment key={`${area.label}§${area.repName}`}>
              <tr className="border-t border-slate-300 bg-slate-100 font-bold text-slate-900">
                <td className="break-words px-3 py-2">
                  {area.label}
                  <span className="block text-phx-xs font-semibold text-slate-500">{area.repName}</span>
                </td>
                {area.counts.map((value, index) => (
                  <td key={months[index]} className={cell}>
                    {countCell(value, false)}
                  </td>
                ))}
                <td className={cell}>{formatNumber(area.total)}</td>
              </tr>
              {area.bricks.map((brick) => (
                <tr key={brick.brickName} className="border-t border-slate-100 text-slate-800">
                  <td className="break-words py-1.5 pl-7 pr-3" dir="auto">
                    {brick.brickName}
                  </td>
                  {brick.counts.map((value, index) => (
                    <td key={months[index]} className={cn(cell, "py-1.5")}>
                      {countCell(value, true)}
                    </td>
                  ))}
                  <td className={cn(cell, "py-1.5 font-semibold")}>{formatNumber(brick.total)}</td>
                </tr>
              ))}
            </Fragment>
          ))}
          <tr className="border-t-2 border-slate-900 font-black text-slate-900">
            <td className="px-3 py-2.5">Grand total</td>
            {pivot.counts.map((value, index) => (
              <td key={months[index]} className={cn(cell, "py-2.5")}>
                {formatNumber(value)}
              </td>
            ))}
            <td className={cn(cell, "py-2.5")}>{formatNumber(pivot.total)}</td>
          </tr>
        </tbody>
      </table>

      <ul className="divide-y divide-slate-200 md:hidden">
        {pivot.areas.map((area) => (
          <li key={`${area.label}§${area.repName}`} className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3 bg-slate-100 px-2 py-1.5">
              <span className="min-w-0 break-words font-bold text-slate-900">
                {area.label}
                <span className="block text-phx-xs font-semibold text-slate-500">{area.repName}</span>
              </span>
              <span className="font-black tabular-nums text-slate-900">{formatNumber(area.total)}</span>
            </div>
            <p className="mt-1 px-2 text-phx-xs tabular-nums text-slate-600">
              {months.map((period, index) => `${MONTHS[Number(period.slice(5, 7)) - 1]} ${area.counts[index]}`).join(" · ")}
            </p>
            {area.bricks.length > 0 ? (
              <ul className="mt-2 space-y-1.5 px-2">
                {area.bricks.map((brick) => (
                  <li key={brick.brickName} className="text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words text-slate-800" dir="auto">
                        {brick.brickName}
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">{formatNumber(brick.total)}</span>
                    </div>
                    <p className="text-phx-xs tabular-nums text-slate-500">
                      {months
                        .map((period, index) => (brick.counts[index] ? `${MONTHS[Number(period.slice(5, 7)) - 1]} ${brick.counts[index]}` : null))
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
        <li className="flex items-baseline justify-between gap-3 px-4 py-3 font-black text-slate-900">
          <span>Grand total</span>
          <span className="tabular-nums">{formatNumber(pivot.total)}</span>
        </li>
      </ul>
    </>
  );
}

function CustomerCountSection({ payload }: { payload: DmAssessmentPayload }) {
  const pivots = payload.customerPivots;
  const [selected, setSelected] = useState(pivots[0]?.productCode ?? "");
  const pivot = pivots.find((entry) => entry.productCode === selected) ?? pivots[0];
  return (
    <SectionCard
      title={pivot ? `Count of customer for ${pivot.productName}` : "Count of customer"}
      subtitle="Every pharmacy invoice line of the closing, per brick and month, returns included. Totals add the months, as a pivot does."
      icon={Store}
    >
      {salesWithheldOnly(payload) ? (
        <NotPublishedNote payload={payload} />
      ) : pivot ? (
        <>
          <div className="flex flex-wrap gap-2 px-4 pb-3 pt-1">
            {pivots.map((entry) => (
              <button
                key={entry.productCode}
                type="button"
                onClick={() => setSelected(entry.productCode)}
                aria-pressed={entry.productCode === pivot.productCode}
                className={entry.productCode === pivot.productCode ? phxButtonAccentClassName : phxButtonGhostClassName}
              >
                {entry.productName}
              </button>
            ))}
          </div>
          <CustomerPivotTable pivot={pivot} months={payload.months} />
        </>
      ) : (
        <p className="px-4 py-6 text-sm text-slate-500">No pharmacy on these reps&apos; bricks bought in this window.</p>
      )}
    </SectionCard>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export function DmAssessmentView({
  page,
  oneMonthDownloads = false,
}: {
  page: DmAssessmentPage;
  /** This reader downloads one month at a time (`downloadsOneClosingMonthOnly`); the route refuses a longer window. */
  oneMonthDownloads?: boolean;
}) {
  if (!page.ok) {
    return (
      <div className="space-y-5">
        <CommandBand kicker="Sales · District managers" title="DM Assessment" subtitle={page.message} />
      </div>
    );
  }
  const { payload } = page;
  const { dm, team } = payload;
  const span = payload.months.length > 0 ? `${formatPeriod(payload.months[0])} – ${formatPeriod(payload.months[payload.months.length - 1])}` : "No sales month published";
  const visitSpan = payload.visitWindow ? `visits ${dateLabel(payload.visitWindow.from)} – ${dateLabel(payload.visitWindow.to)}` : null;
  return (
    <div className="space-y-5">
      <CommandBand
        kicker="Sales · District managers"
        title="DM Assessment"
        subtitle={`${dm.dmName} · ${dm.regionName} · ${dm.lineLabel} · sales ${span}${visitSpan ? ` · ${visitSpan}` : ""}`}
        stats={
          <>
            {salesWithheldOnly(payload) ? (
              <BandStat label="Team achievement" value={<span className="text-slate-500">Not published</span>} note={`${payload.withheldMonths.map(formatPeriod).join(" · ")} closing`} />
            ) : (
              <BandStat
                label="Team achievement"
                value={<span className={achievementTone(team.achievement.pct)}>{formatPct(team.achievement.pct)}</span>}
                note={`${formatEgp(team.achievement.actual)} of ${formatEgp(team.achievement.target)}`}
              />
            )}
            <BandStat label="Double visits" value={formatNumber(payload.doubleVisits.totalVisits)} note={`${formatNumber(payload.doubleVisits.activeDays)} days in the field`} />
            <BandStat
              label="Reps visited"
              value={`${payload.doubleVisits.repsVisited} / ${payload.doubleVisits.teamReps}`}
              note={payload.doubleVisits.coveragePct == null ? "No rep on the roster" : `${formatPct(payload.doubleVisits.coveragePct)} of the team`}
              tone="sky"
            />
            <BandStat label="Seats" value={`${team.reps}`} note={team.vacantSeats > 0 ? `${team.vacantSeats} vacant` : "None vacant"} tone="amber" />
          </>
        }
        footer={
          <Filter
            page={page}
            dm={dm.seatId}
            from={payload.from}
            to={payload.to}
            exportHref={
              oneMonthDownloads && payload.from !== payload.to
                ? undefined
                : `${EXPORT_ACTION}?${new URLSearchParams({ dm: dm.seatId, from: payload.from, to: payload.to }).toString()}`
            }
          />
        }
      />

      {payload.withheldMonths.length > 0 ? (
        <p className="border-l-[3px] border-l-sky-600 bg-white px-4 py-3 text-sm text-slate-600">
          <CalendarRange className="mr-1.5 inline h-4 w-4 align-[-3px] text-sky-700" />
          Closing not published: {payload.withheldMonths.map(formatPeriod).join(" · ")}. Its sales, achievement and customers show once the
          closing is published; its double visits are counted below.
        </p>
      ) : null}

      {payload.skippedMonths.length > 0 ? (
        <p className="border-l-[3px] border-l-amber-500 bg-white px-4 py-3 text-sm text-slate-600">
          <CalendarRange className="mr-1.5 inline h-4 w-4 align-[-3px] text-amber-600" />
          Not counted: {payload.skippedMonths.map((entry) => `${formatPeriod(entry.period)} (${entry.reason.toLowerCase()})`).join(" · ")}
        </p>
      ) : null}

      <DoubleVisitsSection payload={payload} />
      <OwnVisitsSection payload={payload} />
      <OwnPlanSection payload={payload} />
      <AchievementSection payload={payload} />
      <CustomerCountSection payload={payload} />

      <SectionCard
        title="Each rep — sales and bricks"
        subtitle="Open a rep for the months, each product’s growth and every brick’s history"
        icon={Users}
      >
        {salesWithheldOnly(payload) ? (
          <NotPublishedNote payload={payload} />
        ) : (
          <div className="space-y-2 p-3">
            {payload.reps.map((rep) => (
              <RepDetail key={rep.seatId} rep={rep} />
            ))}
          </div>
        )}
      </SectionCard>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-phx-xs text-slate-500">
        <span className="inline-flex items-center gap-1">
          <TrendingUp className="h-3.5 w-3.5" /> Growth compares the monthly average before and after the rep was hired; with no month before hire in the window, the earlier half against the later half.
        </span>
        <span className="inline-flex items-center gap-1">
          <Grid3x3 className="h-3.5 w-3.5" /> A brick is listed wherever the closing booked it, even under another district.
        </span>
        <span className="inline-flex items-center gap-1">
          <Store className="h-3.5 w-3.5" /> Direct orders are left out of brick sales and customers: before Aug 2026 they carry no brick.
        </span>
      </p>
    </div>
  );
}
