"use client";

import { useMemo } from "react";
import { CheckCircle2 } from "lucide-react";

import { UPRIGHT_NAME } from "@/components/ui/upright-name";
import type { SalesDistributorEntry } from "@/lib/sales/distributor-registry";
import type { SourceOfSalesUploadBatch } from "@/lib/sales/monthly-distributor-import";
import { buildMonthlyUploadChecklist, checklistColumnBreak, type ChecklistCell, type ChecklistMark, type ChecklistRow } from "@/lib/sales/monthly-upload-checklist";
import { periodProseLabel } from "@/lib/sales/periods";
import { cn } from "@/lib/utils";

// The weekly checklist's own marks and colours (weekly-upload-workspace.tsx, MonthCompletenessTracker).
const MARK: Record<ChecklistMark, { className: string; sign: string }> = {
  in: { className: "border-emerald-200 bg-emerald-50 text-emerald-700", sign: "✓" },
  later: { className: "border-phx-line bg-white text-phx-line-strong", sign: "–" },
  none: { className: "border-phx-paper-2 bg-phx-paper text-phx-line-strong", sign: "·" },
  waiting: { className: "border-amber-200 bg-amber-50 text-amber-700", sign: "!" },
};

function Mark({ cell }: { cell: ChecklistCell }) {
  return (
    <span
      aria-label={cell.title}
      className={`inline-flex h-5 w-7 items-center justify-center border text-phx-xs font-black ${MARK[cell.mark].className}`}
      role="img"
      title={cell.title}
    >
      {MARK[cell.mark].sign}
    </span>
  );
}

/** The table's widths in percent: the name, and what its months share. */
const NAME_AND_MONTHS = { months: 60, name: 40 };

const monthName = (period: string) => periodProseLabel(period).split(" ")[0];

function ChecklistTable({ headOnlyWhenWide, periods, rows }: { headOnlyWhenWide?: boolean; periods: string[]; rows: ChecklistRow[] }) {
  const monthWidth = NAME_AND_MONTHS.months / periods.length;
  return (
    <div className="@container/table self-start">
      <table className="w-full table-fixed text-sm">
        <colgroup>
          <col style={{ width: `${NAME_AND_MONTHS.name}%` }} />
          {periods.map((period) => (
            <col key={period} style={{ width: `${monthWidth}%` }} />
          ))}
        </colgroup>
        <thead className={headOnlyWhenWide ? "hidden @[48rem]/halves:table-header-group" : undefined}>
          <tr className="text-left text-phx-sm font-black uppercase tracking-wide text-phx-ink-faint">
            <th className="px-2 py-1">Distributor</th>
            {/* A month is written whole: up its column, and flat from 42rem, where the column is wider than "September". */}
            {periods.map((period) => (
              <th className="px-0 py-1.5 text-center align-bottom" key={period}>
                <span className={cn(UPRIGHT_NAME, "@[42rem]/table:rotate-0 @[42rem]/table:[writing-mode:horizontal-tb]")}>{monthName(period)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className={cn(!row.file && "border-t border-phx-paper-2")} key={row.key}>
              <td className={cn("break-words py-1 pr-2", row.file ? "pl-6 font-medium text-phx-ink-soft" : "pl-2 font-bold text-phx-ink")}>{row.file ?? row.name}</td>
              {row.cells.map((cell) => (
                <td className="px-0 py-1 text-center" key={cell.period}><Mark cell={cell} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Always open at the head of Sales Upload, whichever of the three ways is picked: a green check beside
 * each distributor whose sheet is uploaded and validated. A reminder only; it never blocks an upload.
 */
export function MonthlyUploadChecklist({ batches, distributors, today }: {
  batches: SourceOfSalesUploadBatch[];
  distributors: SalesDistributorEntry[];
  today: string;
}) {
  const { distributors: companies, done, expected, month, periods, rows } = useMemo(
    () => buildMonthlyUploadChecklist({ batches, distributors, today }),
    [batches, distributors, today],
  );
  if (rows.length === 0) return null;
  const allIn = done >= expected;
  const half = checklistColumnBreak(rows);
  return (
    <section aria-label="Monthly sheets checklist" className="rounded-[6px] border border-phx-line bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-phx-xs font-black uppercase tracking-[0.16em] text-phx-ink">Monthly sheets — {periodProseLabel(month)}</span>
          {allIn ? (
            <span className="inline-flex items-center gap-1 bg-emerald-50 px-2 py-0.5 text-phx-xs font-black text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" /> All sheets in
            </span>
          ) : null}
        </div>
        <span className="text-sm font-black tabular-nums text-phx-ink">{companies} {companies === 1 ? "distributor" : "distributors"} · {done} / {expected} sheets</span>
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden bg-phx-paper-2">
        <div className={`h-full ${allIn ? "bg-emerald-500" : "bg-phx-accent"}`} style={{ width: `${expected > 0 ? Math.floor((done / expected) * 100) : 0}%` }} />
      </div>

      {/* Desktop and tablet: one table, or two halves side by side where the card is wide enough. */}
      <div className="mt-4 hidden md:block">
        <div className="@container/halves">
          <div className="grid @[48rem]/halves:grid-cols-2 @[48rem]/halves:gap-x-6">
            <ChecklistTable periods={periods} rows={rows.slice(0, half)} />
            <ChecklistTable headOnlyWhenWide periods={periods} rows={rows.slice(half)} />
          </div>
        </div>
      </div>

      {/* Phones: one card per distributor, its six marks under the name, and its other files set in below it. */}
      <div className="mt-4 space-y-1.5 md:hidden">
        {rows.map((row) => (
          <div className={cn("border border-phx-line bg-white px-3 py-2", row.file && "ml-4")} key={`card-${row.key}`}>
            <p className={cn("break-words text-sm", row.file ? "font-medium text-phx-ink-soft" : "font-bold text-phx-ink")}>{row.file ?? row.name}</p>
            <div className="mt-1 grid grid-cols-3 gap-x-1 gap-y-2">
              {row.cells.map((cell) => (
                <span className="flex flex-col items-center gap-0.5" key={cell.period}>
                  <span className="text-phx-sm font-black text-phx-ink-faint">{monthName(cell.period)}</span>
                  <Mark cell={cell} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-phx-sm font-bold uppercase tracking-wide text-phx-ink-faint">
        <span><span className="text-emerald-600">✓</span> uploaded and validated</span>
        <span><span className="text-amber-600">!</span> not in yet</span>
        <span><span className="text-phx-line-strong">–</span> not due yet</span>
        <span><span className="text-phx-line-strong">·</span> not expected</span>
      </div>
    </section>
  );
}
