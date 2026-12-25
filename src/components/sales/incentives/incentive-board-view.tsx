"use client";

// ─────────────────────────────────────────────────────────────────────────────
// Incentives — the board (owner, 24 Dec 2026).
//
// Two tables: the lines, from the published closing, and the reps, each worked out as on their own Incentive
// tab. They are never added to each other (src/lib/incentives/incentive-board.ts says why).
//
// 🔒 Square edges, and it fits the screen: both tables are `table-fixed` with a percentage colgroup and no
// min-width, and below the width their columns need they become cards. The switch is the panel's own width
// (`@container`), never the viewport's. Names wrap and money is printed in full: nothing is cut or rounded
// to K and M, because these figures are checked against a payment. The reps' box is `overflow-visible!` because
// globals.css makes every box round a table its own scroller, and a pinned heading inside one never moves.
//
// Every filter is answered in the browser from the one payload, so the board moves as it is typed.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useMemo, useState, useTransition, type CSSProperties } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, BarChart3, RotateCcw, Users } from "lucide-react";

import {
  AchievementMeter,
  SURFACE_CLASS,
  SectionCard,
  TABLE_HEAD_CLASS,
  TABLE_ROW_CLASS,
  chipClass,
  formatNumber,
  formatPct,
} from "@/components/sales/target-visuals";
import { phxButtonGhostClassName, phxFieldClassName, phxLabelClassName, phxLabelTextClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  DEFAULT_BOARD_SORT,
  EMPTY_BOARD_FILTERS,
  closingInView,
  earnsIncentive,
  repsInView,
  sortReps,
  sumClosing,
  type BoardFilters,
  type BoardMonth,
  type BoardRep,
  type BoardShow,
  type BoardSort,
  type ClosingFigure,
  type ClosingSummary,
  type IncentiveBoardData,
} from "@/lib/incentives/incentive-board";
import { useSeason } from "@/components/layout/season-provider";
import { wornPhoto } from "@/lib/employees/season-photos";
import { cn } from "@/lib/utils";

const SHOW_LABELS: Record<BoardShow, string> = {
  all: "All reps",
  earning: "Earning an incentive",
  not_earning: "Not earning yet",
};
const SHOWS = Object.keys(SHOW_LABELS) as BoardShow[];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return `${parts[0]?.[0] ?? "?"}${parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : ""}`.toUpperCase();
}

function Avatar({ rep }: { rep: Pick<BoardRep, "hasPhoto" | "hrId" | "name"> }) {
  const [failed, setFailed] = useState(false);
  const season = useSeason();
  if (!rep.hasPhoto || failed) {
    return (
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center border border-slate-200 bg-slate-100 text-phx-sm font-black text-slate-500">
        {initialsOf(rep.name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- the photo endpoint streams bytes; next/image would proxy a private route.
    <img
      alt=""
      className="h-9 w-9 shrink-0 border border-slate-200 object-cover"
      loading="lazy"
      onError={() => setFailed(true)}
      src={wornPhoto(`/api/employees/${encodeURIComponent(rep.hrId)}/photo`, season)}
    />
  );
}

/** Achievement over its bar, then the sales, then the target they are measured against. */
function Figure({ align = "right", value }: { align?: "left" | "right"; value: ClosingFigure }) {
  return (
    <div className={align === "right" ? "text-right" : "text-left"}>
      <AchievementMeter align={align} value={value.achievement} />
      <p className="mt-1 text-phx-sm font-bold tabular-nums text-slate-800">{formatNumber(value.sales)}</p>
      <p className="text-phx-xs tabular-nums text-slate-500">{value.target > 0 ? `of ${formatNumber(value.target)}` : "No target"}</p>
    </div>
  );
}

/** A month whose closing is not published: the target it brings to the semester, and the sales left empty. */
function OpenMonth({ align = "right", target }: { align?: "left" | "right"; target: number }) {
  return (
    <div className={align === "right" ? "text-right" : "text-left"}>
      <AchievementMeter align={align} value={null} />
      <p className="mt-1 text-phx-xs font-bold leading-[18px] text-slate-500">Not published</p>
      <p className="text-phx-xs tabular-nums text-slate-500">{target > 0 ? `of ${formatNumber(target)}` : "No target"}</p>
    </div>
  );
}

/** A month with no row at all is a dash, never a zero. */
function ClosingMonth({ align, summary, period }: { align?: "left" | "right"; period: string; summary: ClosingSummary }) {
  const month = summary.months.get(period);
  if (!month) return <p className={cn("text-phx-sm text-slate-400", align === "left" ? "text-left" : "text-right")}>—</p>;
  if (month.published === "none") return <OpenMonth align={align} target={month.target} />;
  return (
    <>
      <Figure align={align} value={month} />
      {month.published === "some" ? (
        <p className={cn("mt-0.5 text-phx-xs leading-tight text-amber-700", align === "left" ? "text-left" : "text-right")}>Not every line is published</p>
      ) : null}
    </>
  );
}

/** One rep's month. A month the rep did not work says so in words: a bare 0% would accuse them of it. */
function RepMonth({ align = "right", month }: { align?: "left" | "right"; month: BoardMonth }) {
  if (month.state === "own") return <Figure align={align} value={month} />;
  if (month.state === "open") return <OpenMonth align={align} target={month.target} />;
  const side = align === "right" ? "text-right" : "text-left";
  if (month.state === "none") return <p className={cn("text-phx-xs text-slate-400", side)}>—</p>;
  return (
    <div className={side}>
      <p className="text-phx-xs font-bold leading-tight text-slate-500">Not in this seat</p>
      <p className="mt-1 text-phx-xs leading-tight tabular-nums text-slate-500">Target {formatNumber(month.target)} still counts</p>
    </div>
  );
}

function SemesterFigure({ align = "right", monthLabels, rep }: { align?: "left" | "right"; monthLabels: ReadonlyMap<string, string>; rep: BoardRep }) {
  const sato = rep.incentive?.split;
  // The semester is only as whole as its targets: a month with none is named, or the percentage reads too high.
  const untargeted = rep.months.filter((month) => month.state !== "none" && !(month.target > 0)).map((month) => monthLabels.get(month.period));
  return (
    <div className={align === "right" ? "text-right" : "text-left"}>
      <Figure align={align} value={rep} />
      {sato ? <p className="mt-0.5 text-phx-xs font-bold tabular-nums text-slate-600">Sato {formatPct(sato.satoAchievement)}</p> : null}
      {untargeted.length > 0 ? <p className="mt-0.5 text-phx-xs leading-tight text-amber-700">No target set for {untargeted.join(", ")}</p> : null}
    </div>
  );
}

function IncentiveFigure({ align = "right", rep }: { align?: "left" | "right"; rep: BoardRep }) {
  const side = align === "right" ? "text-right" : "text-left";
  const { incentive } = rep;
  if (!incentive) return <p className={cn("text-phx-sm font-bold text-slate-500", side)}>{rep.incentiveMissing}</p>;
  const earning = incentive.payoutEgp > 0;
  const { split } = incentive;
  return (
    <div className={side}>
      <p className={cn("text-phx-md font-black tabular-nums", earning ? "text-emerald-700" : "text-slate-500")}>EGP {formatNumber(incentive.payoutEgp)}</p>
      <p className="mt-0.5 text-phx-xs leading-tight tabular-nums text-slate-500">
        {earning ? `${incentive.payoutPercentage.toFixed(1)}% of ${formatNumber(incentive.fullAmount)}` : "Under 90%"}
      </p>
      {earning && split ? (
        <p className="mt-0.5 text-phx-xs leading-tight tabular-nums text-slate-500">
          Sato half {formatNumber(split.satoHalf)}, total half {formatNumber(split.totalHalf)}
        </p>
      ) : null}
      {split?.satoHalfWithheld ? <p className="mt-0.5 text-phx-xs leading-tight text-amber-700">Sato half not paid: total is under 80%</p> : null}
      {rep.salaryNote ? <p className="mt-0.5 text-phx-xs leading-tight text-slate-500">{rep.salaryNote}</p> : null}
    </div>
  );
}

function RepName({ rep, showLine }: { rep: BoardRep; showLine: boolean }) {
  return (
    <span className="flex items-start gap-3">
      <Avatar rep={rep} />
      <span className="min-w-0">
        <span className="block break-words font-bold leading-tight text-slate-900">{rep.name}</span>
        <span className="mt-0.5 block break-words text-phx-xs leading-snug text-slate-600">
          {[showLine ? rep.lineLabel : "", rep.areaNames.join(", ") || "No area"].filter(Boolean).join(" · ")}
        </span>
        <span className="block break-words text-phx-xs leading-snug text-slate-500">{rep.managerLabel}</span>
      </span>
    </span>
  );
}

/** Name, then an equal share per month, then the semester and (reps) the incentive. */
function Columns({ incentive, months, name }: { incentive: boolean; months: number; name: number }) {
  const last = incentive ? 27 : 15;
  const month = months > 0 ? (100 - name - last) / months : 0;
  return (
    <colgroup>
      <col style={{ width: `${name}%` }} />
      {Array.from({ length: months }, (_, index) => (
        <col key={index} style={{ width: `${month}%` }} />
      ))}
      <col style={{ width: incentive ? "13%" : "15%" }} />
      {incentive ? <col style={{ width: "14%" }} /> : null}
    </colgroup>
  );
}

function MonthCards({ children }: { children: React.ReactNode }) {
  return <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-4 @min-[520px]:grid-cols-3">{children}</div>;
}

function Labelled({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="min-w-0">
      <p className={cn("mb-1", phxLabelTextClassName)}>{label}</p>
      {children}
    </div>
  );
}

function LinesTable({ data, rows }: { data: IncentiveBoardData; rows: Array<{ label: string; summary: ClosingSummary; total?: boolean }> }) {
  return (
    <div className="@container">
      <div className="hidden @min-[900px]:block">
        <table className="w-full table-fixed text-left text-sm">
          <Columns incentive={false} months={data.months.length} name={16} />
          <thead className={TABLE_HEAD_CLASS}>
            <tr>
              <th className="px-3 py-2">Line</th>
              {data.months.map((month) => (
                <th className="px-3 py-2" key={month.period}>
                  {month.label}
                </th>
              ))}
              <th className="px-3 py-2">Semester so far</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr className={cn(TABLE_ROW_CLASS, row.total && "border-t-2 border-t-slate-300 bg-slate-50")} key={row.label}>
                <th className="break-words px-3 py-3 align-top font-black text-slate-900" scope="row">
                  {row.label}
                </th>
                {data.months.map((month) => (
                  <td className="px-3 py-3 align-top" key={month.period}>
                    <ClosingMonth period={month.period} summary={row.summary} />
                  </td>
                ))}
                <td className="border-l border-slate-200 px-3 py-3 align-top">
                  <Figure value={row.summary} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-slate-200 @min-[900px]:hidden">
        {rows.map((row) => (
          <li className={cn("px-4 py-4", row.total && "bg-slate-50")} key={row.label}>
            <p className="break-words font-black text-slate-900">{row.label}</p>
            <div className="mt-2">
              <Labelled label="Semester so far">
                <Figure align="left" value={row.summary} />
              </Labelled>
            </div>
            <MonthCards>
              {data.months.map((month) => (
                <Labelled key={month.period} label={month.label}>
                  <ClosingMonth align="left" period={month.period} summary={row.summary} />
                </Labelled>
              ))}
            </MonthCards>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The admin shell draws every table heading centred on black, so the sorted one is a light orange. */
function SortHeader({ label, onSort, sort, sortKey }: { label: string; onSort: (key: string) => void; sort: BoardSort; sortKey: string }) {
  const active = sort.key === sortKey;
  const Icon = sort.direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      className={cn(
        "inline-flex w-full items-center justify-center gap-0.5 text-center font-black uppercase tracking-[0.02em] transition-colors hover:text-orange-300 focus-visible:outline-2 focus-visible:outline-orange-500",
        active && "text-orange-400",
      )}
      onClick={() => onSort(sortKey)}
      type="button"
    >
      {label}
      {active ? <Icon aria-hidden className="h-3 w-3 shrink-0" /> : null}
    </button>
  );
}

/**
 * How far down the reps' headings pin: just under the shell's own bar, which sits outside the zoomed <main> and
 * grows with the rows a person arranges in it, so it is measured (as on the recruitment workspace).
 */
function useHeadTop(): CSSProperties {
  const [bar, setBar] = useState(0);
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".phx-navrow-scope > .sticky");
    if (!shell) return;
    const observer = new ResizeObserver(() => setBar(shell.offsetHeight));
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);
  return { "--board-head-top": `calc(${bar}px / var(--phx-scale-applied, 1))` } as CSSProperties;
}

function RepsTable({ data, onSort, reps, showLine, sort }: { data: IncentiveBoardData; onSort: (key: string) => void; reps: BoardRep[]; showLine: boolean; sort: BoardSort }) {
  const headTop = useHeadTop();
  const ariaSort = (key: string) => (sort.key === key ? (sort.direction === "asc" ? ("ascending" as const) : ("descending" as const)) : undefined);
  const monthOf = (rep: BoardRep, period: string) => rep.months.find((month) => month.period === period);
  const monthLabels = new Map(data.months.map((month) => [month.period, month.label]));
  const choices = [
    { key: "achievement", label: "Semester achievement" },
    { key: "incentive", label: "Incentive" },
    { key: "name", label: "Name" },
    ...data.months.map((month) => ({ key: month.period, label: `${month.label} achievement` })),
  ];
  return (
    <div className="@container" style={headTop}>
      <div className="border-b border-slate-100 px-4 py-3 @min-[1100px]:hidden">
        <label className="block">
          <span className={phxLabelClassName}>Sort by</span>
          <select className={phxSelectClassName} onChange={(event) => onSort(event.target.value)} value={sort.key}>
            {choices.map((choice) => (
              <option key={choice.key} value={choice.key}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="hidden overflow-visible! @min-[1100px]:block">
        <table className="w-full table-fixed text-left text-sm">
          <Columns incentive months={data.months.length} name={22} />
          <thead className={cn(TABLE_HEAD_CLASS, "sticky top-[var(--board-head-top,0px)] z-10")}>
            <tr>
              <th aria-sort={ariaSort("name")} className="px-1 py-2">
                <SortHeader label="Rep" onSort={onSort} sort={sort} sortKey="name" />
              </th>
              {data.months.map((month) => (
                <th aria-sort={ariaSort(month.period)} className="px-1 py-2" key={month.period}>
                  <SortHeader label={month.label} onSort={onSort} sort={sort} sortKey={month.period} />
                </th>
              ))}
              <th aria-sort={ariaSort("achievement")} className="px-1 py-2">
                <SortHeader label="Semester so far" onSort={onSort} sort={sort} sortKey="achievement" />
              </th>
              <th aria-sort={ariaSort("incentive")} className="px-1 py-2">
                <SortHeader label="Incentive" onSort={onSort} sort={sort} sortKey="incentive" />
              </th>
            </tr>
          </thead>
          <tbody>
            {reps.map((rep) => (
              <tr className={TABLE_ROW_CLASS} key={rep.hrId}>
                <td className={cn("border-l-[3px] px-3 py-3 align-top", earnsIncentive(rep) ? "border-l-emerald-500" : "border-l-transparent")}>
                  <RepName rep={rep} showLine={showLine} />
                </td>
                {data.months.map(({ period }) => {
                  const month = monthOf(rep, period);
                  return (
                    <td className="px-2 py-3 align-top" key={period}>
                      {month ? <RepMonth month={month} /> : null}
                    </td>
                  );
                })}
                <td className="border-l border-slate-200 px-3 py-3 align-top">
                  <SemesterFigure monthLabels={monthLabels} rep={rep} />
                </td>
                <td className="border-l border-slate-200 px-3 py-3 align-top">
                  <IncentiveFigure rep={rep} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-slate-200 @min-[1100px]:hidden">
        {reps.map((rep) => (
          <li className={cn("border-l-[3px] px-4 py-4", earnsIncentive(rep) ? "border-l-emerald-500" : "border-l-transparent")} key={rep.hrId}>
            <RepName rep={rep} showLine={showLine} />
            <div className="mt-3 grid grid-cols-2 gap-x-5 border-y border-slate-100 bg-slate-50/60 py-3">
              <Labelled label="Semester so far">
                <SemesterFigure align="left" monthLabels={monthLabels} rep={rep} />
              </Labelled>
              <Labelled label="Incentive">
                <IncentiveFigure align="left" rep={rep} />
              </Labelled>
            </div>
            <MonthCards>
              {data.months.map(({ label, period }) => {
                const month = monthOf(rep, period);
                return (
                  <Labelled key={period} label={label}>
                    {month ? <RepMonth align="left" month={month} /> : null}
                  </Labelled>
                );
              })}
            </MonthCards>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function IncentiveBoardView({ data }: { data: IncentiveBoardData }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [filters, setFilters] = useState<BoardFilters>(EMPTY_BOARD_FILTERS);
  const [sort, setSort] = useState<BoardSort>(DEFAULT_BOARD_SORT);

  // A line narrows what the other lists offer, so a choice from another line would leave an empty board.
  const setLine = (line: string) => setFilters((now) => ({ ...now, area: "", brick: "", line, manager: "" }));
  const set = (next: Partial<BoardFilters>) => setFilters((now) => ({ ...now, ...next }));
  const onSort = (key: string) =>
    setSort((now) =>
      now.key === key
        ? { direction: now.direction === "asc" ? "desc" : "asc", key }
        : { direction: key === "name" ? "asc" : "desc", key },
    );

  const inLine = (pairs: readonly string[]) => !filters.line || pairs.some((pair) => pair.startsWith(`${filters.line}|`));
  const managers = data.managers.filter((option) => !filters.line || option.lineCodes.includes(filters.line));
  const areas = data.areas.filter((option) => inLine(option.pairs));
  const bricks = data.bricks.filter((option) => inLine(option.pairs));

  const reps = useMemo(() => sortReps(repsInView(data, filters), sort), [data, filters, sort]);
  const counts = useMemo(() => {
    const all = repsInView(data, { ...filters, show: "all" });
    const earning = all.filter(earnsIncentive).length;
    return { all: all.length, earning, not_earning: all.length - earning } satisfies Record<BoardShow, number>;
  }, [data, filters]);
  const lineRows = useMemo(() => {
    const cells = closingInView(data, filters);
    const rows: Array<{ label: string; summary: ClosingSummary; total?: boolean }> = data.lines
      .map((line) => ({ cells: cells.filter((cell) => cell.lineCode === line.value), label: line.label }))
      .filter((line) => line.cells.length > 0)
      .map((line) => ({ label: line.label, summary: sumClosing(line.cells) }));
    return rows.length > 1 ? [...rows, { label: "All lines", summary: sumClosing(cells), total: true }] : rows;
  }, [data, filters]);

  const labelOf = (options: ReadonlyArray<{ label: string; value: string }>, value: string) => options.find((option) => option.value === value)?.label;
  const place = [labelOf(data.managers, filters.manager), labelOf(data.areas, filters.area), filters.brick ? `the area of ${labelOf(data.bricks, filters.brick)}` : null].filter(Boolean);
  const totalIncentive = reps.reduce((sum, rep) => sum + (rep.incentive?.payoutEgp ?? 0), 0);
  const filtered = JSON.stringify(filters) !== JSON.stringify(EMPTY_BOARD_FILTERS);

  return (
    <div className={cn("space-y-4 transition-opacity", pending && "opacity-60")}>
      <section className={cn(SURFACE_CLASS, "border-t-[3px] border-t-orange-500")}>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 px-5 py-5 sm:px-7 sm:py-6">
          <div className="min-w-0 flex-1 basis-80">
            <p className="text-phx-xs font-black uppercase tracking-[0.24em] text-orange-600">Commercial Performance</p>
            <h1 className="mt-1 text-3xl font-black leading-tight tracking-tight text-slate-900 sm:text-[2.2rem]">Incentives</h1>
            <p className="mt-2 text-sm text-slate-600">
              {data.semesterLabel}
              {data.pendingMonths.length > 0 ? "" : " · Every month is published"}
              {data.semesterFinished ? "" : " · On today's salaries"}
            </p>
            {data.pendingMonths.length > 0 ? (
              <p className="mt-1 text-sm text-slate-600">
                Measured on the whole semester&apos;s target. {data.pendingMonths.join(", ")}{" "}
                {data.pendingMonths.length === 1 ? "is not published yet: its target counts and its sales stay empty." : "are not published yet: their targets count and their sales stay empty."}
              </p>
            ) : null}
          </div>
          <dl className="flex flex-wrap items-end gap-x-6 gap-y-3">
            {[
              { label: "Reps", tone: "text-slate-900", value: formatNumber(reps.length) },
              { label: "Earning", tone: "text-emerald-700", value: formatNumber(reps.filter(earnsIncentive).length) },
              { label: "Incentive so far", tone: "text-slate-900", value: `EGP ${formatNumber(totalIncentive)}` },
            ].map((figure, index) => (
              <div className={cn(index > 0 && "sm:border-l sm:border-slate-200 sm:pl-6")} key={figure.label}>
                <dt className="text-phx-sm font-black uppercase tracking-[0.14em] text-slate-500">{figure.label}</dt>
                <dd className={cn("mt-0.5 text-2xl font-black leading-none tabular-nums", figure.tone)}>{figure.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className={cn(SURFACE_CLASS, "px-4 py-1 sm:px-5")}>
        <div className="divide-y divide-slate-100 [&>*]:py-3">
          {data.semesterOptions.length > 1 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={phxLabelTextClassName}>Semester</span>
              {data.semesterOptions.map((option) => (
                <button
                  aria-pressed={option.value === data.semester}
                  className={chipClass(option.value === data.semester)}
                  key={option.value}
                  onClick={() => startTransition(() => router.replace(`${pathname}?semester=${option.value}`, { scroll: false }))}
                  type="button"
                >
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <span className={phxLabelTextClassName}>Show</span>
            {SHOWS.map((show) => (
              <button aria-pressed={filters.show === show} className={chipClass(filters.show === show)} key={show} onClick={() => set({ show })} type="button">
                {SHOW_LABELS[show]} ({counts[show]})
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={phxLabelTextClassName}>Line</span>
            {[{ label: "All lines", value: "" }, ...data.lines].map((line) => (
              <button aria-pressed={filters.line === line.value} className={chipClass(filters.line === line.value)} key={line.value} onClick={() => setLine(line.value)} type="button">
                {line.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { all: "All district managers", key: "manager" as const, label: "District manager", options: managers },
              { all: "All areas", key: "area" as const, label: "Area", options: areas },
              { all: "All bricks", key: "brick" as const, label: "Brick", options: bricks },
            ].map((filter) => (
              <div key={filter.key}>
                <span className={phxLabelClassName}>{filter.label}</span>
                <SearchableSelect
                  aria-label={filter.label}
                  className={phxSelectClassName}
                  maxResults={1000}
                  onValueChange={(value) => set({ [filter.key]: value })}
                  value={filters[filter.key]}
                  wrapValue
                >
                  <option value="">{filter.all}</option>
                  {filter.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SearchableSelect>
              </div>
            ))}
            <label className="block">
              <span className={phxLabelClassName}>Rep</span>
              <input className={phxFieldClassName} onChange={(event) => set({ query: event.target.value })} placeholder="Search a name" type="search" value={filters.query} />
            </label>
          </div>
          {filtered ? (
            <div>
              <button className={phxButtonGhostClassName} onClick={() => setFilters(EMPTY_BOARD_FILTERS)} type="button">
                <RotateCcw aria-hidden className="h-3.5 w-3.5" />
                Clear filters
              </button>
            </div>
          ) : null}
        </div>
      </section>

      <SectionCard
        icon={BarChart3}
        subtitle="Published Monthly Closing: every sale, with vacant areas and direct orders, over the whole semester's target. EGP."
        title={place.length > 0 ? `Achievement by line: ${place.join(", ")}` : "Achievement by line"}
      >
        {lineRows.length > 0 ? (
          <LinesTable data={data} rows={lineRows} />
        ) : (
          <p className="px-4 py-6 text-center text-sm text-slate-600">No sales or target for this choice.</p>
        )}
      </SectionCard>

      <SectionCard
        icon={Users}
        subtitle="Each rep's own sales against the whole semester's target, as on their Incentive tab. EGP."
        title={`Reps (${reps.length} of ${data.reps.length})`}
      >
        {reps.length > 0 ? (
          <RepsTable data={data} onSort={onSort} reps={reps} showLine={!filters.line} sort={sort} />
        ) : (
          <p className="px-4 py-6 text-center text-sm text-slate-600">No rep matches these filters.</p>
        )}
      </SectionCard>
      {data.formerReps > 0 ? (
        <p className="px-1 text-phx-sm leading-relaxed text-slate-600">
          {data.formerReps === 1 ? "1 person who is" : `${data.formerReps} people who are`} not reps today also sold this semester. Their sales are in the line figures, not in the list of reps.
        </p>
      ) : null}
    </div>
  );
}
