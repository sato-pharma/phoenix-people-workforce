"use client";

// Business Review — the answer, in the page's dark band.
//
// The old page opened with a title band that said nothing, then two rows of filters, two yellow notes, a
// download strip and six equal boxes before the first real answer. The band IS the answer now: how much of
// the target was reached, what is missing, how each month went, and the counts the tables below explain.
//
// It wears the portal's own command header (enterprise-shell.tsx: navy, the fine grid, the approved corner
// glow), so it is the same band every portal page opens with.

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import type { Slice } from "@/lib/business-review/types";
import { cn } from "@/lib/utils";

import { EARNS_AT, egp, MonthColumns, shortOf, type MonthColumn } from "./review-parts";

export function ReviewHero({
  actions,
  children,
  months,
  scope,
  totals,
  windowText,
}: {
  /** The download button. */
  actions?: ReactNode;
  /** `HeroFigure`s — the counts along the foot of the band. */
  children?: ReactNode;
  months: readonly MonthColumn[];
  /** Whose figures these are, in words. */
  scope: string;
  totals: Slice;
  windowText: string;
}) {
  const short = shortOf(totals);
  // Sales in a month with no target count in the value and in no percentage; said only when it happened.
  const ungraded = totals.target > 0 ? totals.sales - totals.graded : 0;
  return (
    <section className="employee-portal-command-header employee-portal-command-grid relative overflow-hidden border border-slate-800 bg-[#08111f] text-white shadow-[0_24px_70px_rgba(8,17,31,0.20)]">
      <div className="relative px-4 pb-6 pt-5 sm:px-6 lg:px-8 lg:pb-8 lg:pt-7">
        <div className="flex items-center justify-between gap-4 lg:items-start">
          <h1 className="min-w-0 text-2xl font-black leading-tight tracking-tight text-white lg:text-3xl">Business Review</h1>
          {actions}
        </div>
        <p className="mt-1.5 break-words text-sm font-semibold text-white/75 lg:-mt-1 lg:max-w-[70%] lg:text-base">{scope}</p>

        <div className="mt-5 grid gap-6 lg:mt-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-end lg:gap-14">
          <div className="min-w-0">
            <p className="text-sm font-bold text-white/75 lg:text-base">Ach %, {windowText}</p>
            <p className="mt-2 text-[4rem] font-black leading-[0.9] tracking-[-0.035em] tabular-nums lg:text-[6rem]">
              {totals.ach == null ? "—" : totals.ach.toFixed(1)}
              {totals.ach == null ? null : <span className="ml-1 text-[0.45em] tracking-normal text-white/75">%</span>}
            </p>
            {totals.ach == null ? (
              <p className="mt-4 max-w-prose text-sm font-semibold text-white/75">
                No target was set for these months, so nothing can be graded.
              </p>
            ) : (
              <div className="mt-6 max-w-xl">
                <div aria-hidden="true" className="relative h-3 bg-white/15">
                  <span
                    className={cn("absolute inset-y-0 left-0", totals.ach >= EARNS_AT ? "bg-emerald-500" : "bg-[#f97316]")}
                    style={{ width: `${Math.min(100, Math.max(0, totals.ach))}%` }}
                  />
                  {/* Drawn in the text colour: the dark theme turns a white fill or border into a dark surface. */}
                  <span className="absolute -inset-y-1.5 border-l-2 border-current text-white" style={{ left: `${EARNS_AT}%` }} />
                </div>
                <p aria-hidden="true" className="mt-2 text-right text-xs font-bold text-white/75 lg:text-sm" style={{ width: `${EARNS_AT}%` }}>
                  earns from 90%
                </p>
              </div>
            )}
            <p className="mt-3 text-base font-bold text-white lg:text-xl">
              {egp(totals.sales)} sold
              {totals.target > 0 ? <span className="font-semibold text-white/75"> of {egp(totals.target)}</span> : null}
            </p>
            {totals.target > 0 ? (
              <p className="mt-1 text-sm font-semibold text-white/75 lg:text-base">
                {short == null ? `${egp(totals.graded - totals.target)} over the target` : `${egp(short)} short of the target`}
              </p>
            ) : null}
            {Math.abs(ungraded) >= 1 ? (
              <p className="mt-1 text-sm font-semibold text-white/75">
                {egp(ungraded)} of the sales came in months with no target, so it is in no percentage.
              </p>
            ) : null}
          </div>

          {months.length > 1 ? (
            <figure className="min-w-0">
              <MonthColumns label="Month by month against target" months={months} night tall="h-32 lg:h-40" />
              <figcaption className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-1 text-xs font-semibold text-white/75 lg:text-sm">
                <span className="inline-flex items-center gap-2">
                  <i aria-hidden="true" className="inline-block h-3 w-3 border border-current text-white/60" />
                  target of the month
                </span>
                <span className="inline-flex items-center gap-2">
                  <i aria-hidden="true" className="inline-block h-3 w-3 bg-[#f97316]" />
                  sold
                </span>
                {months.some((month) => month.tone === "earning") ? (
                  <span className="inline-flex items-center gap-2">
                    <i aria-hidden="true" className="inline-block h-3 w-3 bg-emerald-500" />
                    sold, {EARNS_AT}% and over
                  </span>
                ) : null}
              </figcaption>
            </figure>
          ) : null}
        </div>
      </div>

      {children ? (
        <dl className="relative grid grid-cols-2 border-t border-white/15 lg:flex">{children}</dl>
      ) : null}
    </section>
  );
}

/** One count along the foot of the band. With `onOpen` it opens the list it counts. */
export function HeroFigure({ label, note, onOpen, value }: { label: string; note?: ReactNode; onOpen?: () => void; value: ReactNode }) {
  return (
    <div
      className={cn(
        // Five on a phone: the first across the band, the other four in pairs.
        "relative min-w-0 border-b border-r border-white/15 px-4 py-4 first:col-span-2 odd:border-r-0 sm:px-6 lg:flex-1 lg:border-b-0 lg:first:pl-8 lg:odd:border-r lg:last:border-r-0",
        onOpen && "transition hover:bg-white/[0.06]",
      )}
    >
      <dt className="flex items-start justify-between gap-2 text-sm font-bold text-white/75">
        <span className="min-w-0 break-words">{label}</span>
        {onOpen ? <ChevronRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-white/75" /> : null}
      </dt>
      <dd className="mt-1 break-words text-xl font-black leading-tight tabular-nums text-white lg:text-2xl">
        {onOpen ? (
          <button
            className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-4 focus-visible:after:outline-orange-400"
            onClick={onOpen}
            type="button"
          >
            {value}
            <span className="sr-only"> — show them</span>
          </button>
        ) : (
          value
        )}
      </dd>
      {note ? <dd className="mt-1 break-words text-xs font-semibold leading-snug text-white/70 lg:text-sm">{note}</dd> : null}
    </div>
  );
}
