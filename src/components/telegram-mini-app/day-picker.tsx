"use client";

/**
 * The month the person taps their days on. A phone's own date box differs from phone to phone and cannot
 * show which days are off, so the days are drawn here: 44px cells, today marked, days off and past days
 * not tappable, the chosen run filled.
 */
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { nextRun, weekdayOf, type DayRun } from "@/components/telegram-mini-app/day-run";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function cellClassName(state: { chosen: boolean; inRun: boolean; off: boolean; open: boolean; past: boolean; today: boolean }): string {
  const base = "flex h-11 items-center justify-center border text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-orange-500/40";
  if (state.chosen) return `${base} border-orange-600 bg-orange-600 text-white`;
  if (state.inRun && state.off) return `${base} border-orange-200 bg-orange-50 text-slate-400`;
  if (state.inRun) return `${base} border-orange-300 bg-orange-100 text-orange-900`;
  if (state.off) return `${base} border-transparent bg-slate-100 ${state.past ? "text-slate-300" : "text-slate-500"}`;
  if (!state.open) return `${base} border-transparent bg-white text-slate-300`;
  return `${base} bg-white text-slate-900 hover:border-orange-500 ${state.today ? "border-slate-900" : "border-slate-200"}`;
}

export function DayPicker({
  isOff,
  label,
  max,
  min,
  onChange,
  run,
  single,
  today,
}: {
  /** A day off for this person: shown, never tappable, and inside a run it is not counted. Left out, every day can be tapped. */
  isOff?: (day: string) => boolean;
  label: string;
  max?: string | null;
  min: string;
  onChange: (run: DayRun) => void;
  run: DayRun | null;
  single: boolean;
  today: string;
}) {
  const opening = run?.start ?? (min > today ? min : today);
  const [shown, setShown] = useState({ month: Number(opening.slice(5, 7)), year: Number(opening.slice(0, 4)) });
  const first = iso(shown.year, shown.month, 1);
  const count = new Date(Date.UTC(shown.year, shown.month, 0)).getUTCDate();
  const last = iso(shown.year, shown.month, count);
  const step = (by: number) => {
    const index = shown.year * 12 + (shown.month - 1) + by;
    setShown({ month: (index % 12) + 1, year: Math.floor(index / 12) });
  };
  const arrow = "flex h-11 w-11 items-center justify-center border border-slate-300 bg-white text-slate-700 disabled:opacity-30";

  return (
    <div aria-label={label} role="group">
      <div className="flex items-center justify-between gap-2">
        <button aria-label="Month before" className={arrow} disabled={first <= min} onClick={() => step(-1)} type="button">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <p aria-live="polite" className="text-sm font-black text-slate-900">
          {MONTHS[shown.month - 1]} {shown.year}
        </p>
        <button aria-label="Month after" className={arrow} disabled={Boolean(max) && last >= (max as string)} onClick={() => step(1)} type="button">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center text-xs font-bold text-slate-500">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: weekdayOf(first) }, (_, index) => (
          <span key={`before-${index}`} />
        ))}
        {Array.from({ length: count }, (_, index) => {
          const day = iso(shown.year, shown.month, index + 1);
          const off = isOff?.(day) ?? false;
          const open = !off && day >= min && (!max || day <= max);
          const chosen = Boolean(run) && (day === run?.start || day === run?.end);
          const inRun = Boolean(run) && day > (run?.start ?? "") && day < (run?.end ?? "");
          return (
            <button
              aria-label={`${WEEKDAYS[weekdayOf(day)]} ${index + 1} ${MONTHS[shown.month - 1]}${off ? ", day off" : ""}`}
              aria-pressed={chosen || inRun}
              className={cellClassName({ chosen, inRun, off, open, past: day < min, today: day === today })}
              disabled={!open}
              key={day}
              onClick={() => onChange(nextRun(run, day, single))}
              type="button"
            >
              {index + 1}
            </button>
          );
        })}
      </div>
      {isOff ? <p className="mt-2 text-xs text-slate-500">Grey boxes are days off.</p> : null}
    </div>
  );
}
