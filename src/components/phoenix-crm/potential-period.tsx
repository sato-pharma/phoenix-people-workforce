"use client";

/**
 * Phoenix CRM — WHICH DAYS the Customer potential dashboard shows (owner, 17 Dec 2026: "filter by day ot period",
 * then "day or multiplr day"): a ready period, the last two weeks to press one day or several, or a from and a to.
 * The rules of a press are `pressDay`; the choice lives in the page's address with the rest.
 */

import { useState } from "react";

import { dayLabel } from "@/components/phoenix-crm/format";
import { CrmButton, CrmChoice, CrmField, crmInputClassName } from "@/components/phoenix-crm/ui";
import {
  DAYS_TO_PRESS,
  daysBetween,
  EVERY_DAY,
  periodOf,
  periodText,
  POTENTIAL_PERIODS,
  pressDay,
  readPeriodChoice,
  shiftDay,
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

export function PotentialPeriodPicker({ choice, onPick, today }: { choice: PotentialPeriodChoice; onPick: (next: PotentialPeriodChoice) => void; today: string }) {
  const period = periodOf(choice, today);
  const picked = new Set(period ?? []);
  const pick = (next: PotentialPeriodKey) =>
    onPick(next === "range" ? { ...EVERY_DAY, period: "range", from: period?.[0] ?? shiftDay(today, -6), to: period?.at(-1) ?? today } : { ...EVERY_DAY, period: next });

  return (
    <div className="grid min-w-0 gap-2">
      <p className="break-words text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">{period ? `Progress · ${periodText(period)}` : "Progress by day · press one day or several"}</p>
      <CrmChoice className="lg:grid-cols-6" label="Period" onChange={pick} options={POTENTIAL_PERIODS} value={choice.period === "days" ? null : choice.period} />
      <div aria-label="Press one day or several" className="grid grid-cols-7 gap-1 md:grid-cols-[repeat(14,minmax(0,1fr))]" role="group">
        {daysBetween(shiftDay(today, 1 - DAYS_TO_PRESS), today).map((day) => {
          const [weekday, date, month] = dayLabel(day).split(" ");
          const on = picked.has(day);
          return (
            <button
              aria-pressed={on}
              className={`min-h-11 min-w-0 rounded-none border px-0.5 py-1.5 text-center text-xs font-semibold leading-4 transition ${on ? "border-orange-500 bg-orange-50 text-orange-800" : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"}`}
              key={day}
              onClick={() => onPick(pressDay(choice, day, today))}
              type="button"
            >
              {weekday}
              <span className={`block text-sm font-black ${on ? "text-orange-800" : "text-slate-800"}`}>{date}</span>
              {month}
            </button>
          );
        })}
      </div>
      {choice.period === "range" && choice.from && choice.to ? <RangeFields from={choice.from} key={`${choice.from} ${choice.to}`} onPick={onPick} to={choice.to} today={today} /> : null}
    </div>
  );
}
