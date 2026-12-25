"use client";

/**
 * Phoenix CRM — WHICH DAYS the Customer potential dashboard shows (owner, 17 Dec 2026: "filter by day ot period",
 * then "day or multiplr day"): a ready period, the last two weeks to press one day or several, or a from and a to.
 * The rules of a press are `pressDay`; the choice lives in the page's address with the rest.
 *
 * THE DAYS ARE THE CHART: each one carries the customers filled on it as a bar, so he sees which day moved and presses
 * that one. A day with pharmacies linked and nobody filled keeps a thin line, never an empty square.
 */

import { useState } from "react";

import { countText, dayLabel, plural } from "@/components/phoenix-crm/format";
import { SmallLabel } from "@/components/phoenix-crm/potential-parts";
import { CrmButton, CrmChoice, CrmField, crmInputClassName } from "@/components/phoenix-crm/ui";
import { cn } from "@/lib/utils";
import {
  DAYS_TO_PRESS,
  daysBetween,
  EVERY_DAY,
  hasProgress,
  periodOf,
  periodText,
  POTENTIAL_PERIODS,
  pressDay,
  readPeriodChoice,
  shiftDay,
  type PotentialDays,
  type PotentialPeriodChoice,
  type PotentialPeriodKey,
} from "@/lib/phoenix-crm/potential-progress-rules";

function RangeFields({ from, onPick, to, today }: { from: string; onPick: (next: PotentialPeriodChoice) => void; to: string; today: string }) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  return (
    <form
      className="grid min-w-0 gap-3 sm:grid-cols-3"
      onSubmit={(event) => {
        event.preventDefault();
        onPick(readPeriodChoice({ period: "range", from: start, to: end, days: null }));
      }}
    >
      <CrmField htmlFor="customer-potential-from" label="From">
        <input className={`${crmInputClassName} appearance-none`} id="customer-potential-from" max={today} onChange={(event) => setStart(event.target.value)} required type="date" value={start} />
      </CrmField>
      <CrmField htmlFor="customer-potential-to" label="To">
        <input className={`${crmInputClassName} appearance-none`} id="customer-potential-to" max={today} onChange={(event) => setEnd(event.target.value)} required type="date" value={end} />
      </CrmField>
      <div className="flex min-w-0 items-end">
        <CrmButton className="w-full" type="submit" variant="primary">
          Show these days
        </CrmButton>
      </div>
    </form>
  );
}

export function PotentialPeriodPicker({
  choice,
  days,
  onPick,
  today,
}: {
  choice: PotentialPeriodChoice;
  /** What the choice of line, district and rep added on each day. */
  days: PotentialDays;
  onPick: (next: PotentialPeriodChoice) => void;
  today: string;
}) {
  const period = periodOf(choice, today);
  const picked = new Set(period ?? []);
  const strip = daysBetween(shiftDay(today, 1 - DAYS_TO_PRESS), today);
  const most = Math.max(1, ...strip.map((day) => days[day]?.filled ?? 0));
  const pick = (next: PotentialPeriodKey) =>
    onPick(next === "range" ? { ...EVERY_DAY, period: "range", from: period?.[0] ?? shiftDay(today, -6), to: period?.at(-1) ?? today } : { ...EVERY_DAY, period: next });

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <SmallLabel>Customers filled each day</SmallLabel>
          <p className="mt-1 break-words text-base font-black text-slate-950">{period ? periodText(period) : "Since the start"}</p>
        </div>
        <p className="text-xs font-semibold text-slate-500">Press one day or several</p>
      </div>
      <div aria-label="Press one day or several" className="grid grid-cols-7 gap-px border border-slate-200 bg-slate-200 md:grid-cols-[repeat(14,minmax(0,1fr))]" role="group">
        {strip.map((day, index) => {
          const [weekday, date, month] = dayLabel(day).split(" ");
          const on = picked.has(day);
          const lit = on || !period;
          const progress = days[day];
          const filled = progress?.filled ?? 0;
          return (
            <button
              aria-label={`${dayLabel(day)}, ${plural(filled, "customer", "customers")} filled, ${plural(progress?.links ?? 0, "pharmacy", "pharmacies")} linked`}
              aria-pressed={on}
              className={cn("flex min-w-0 flex-col text-center transition-colors", on ? "bg-orange-50 ring-2 ring-inset ring-orange-500" : "bg-white hover:bg-slate-50")}
              key={day}
              onClick={() => onPick(pressDay(choice, day, today))}
              type="button"
            >
              <span className="flex h-14 w-full flex-col justify-end border-b border-slate-200 px-1.5 pt-1.5 md:h-20 md:px-2.5">
                {filled > 0 ? <span className={cn("block text-xs font-black leading-4 tabular-nums", lit ? "text-slate-950" : "text-slate-500")}>{countText(filled)}</span> : null}
                <span
                  className={cn("mt-0.5 block w-full transition-[height] duration-500 ease-out motion-reduce:transition-none", lit ? (filled > 0 ? "bg-orange-500" : "bg-orange-200") : "bg-slate-300")}
                  style={{ height: filled > 0 ? `${Math.max(6, (filled / most) * 66)}%` : progress && hasProgress(progress) ? 3 : 0 }}
                />
              </span>
              <span className="block w-full px-0.5 py-1.5 text-xs font-semibold leading-4 text-slate-500">
                {weekday}
                <span className={cn("block text-base font-black leading-5 tabular-nums", on ? "text-orange-700" : "text-slate-900")}>{date}</span>
                {day === today ? <span className="font-black text-orange-700">Today</span> : index === 0 || date === "1" ? month : <span aria-hidden>&nbsp;</span>}
              </span>
            </button>
          );
        })}
      </div>
      <CrmChoice className="xl:grid-cols-6" label="Period" onChange={pick} options={POTENTIAL_PERIODS} value={choice.period === "days" ? null : choice.period} />
      {choice.period === "range" && choice.from && choice.to ? <RangeFields from={choice.from} key={`${choice.from} ${choice.to}`} onPick={onPick} to={choice.to} today={today} /> : null}
    </div>
  );
}
