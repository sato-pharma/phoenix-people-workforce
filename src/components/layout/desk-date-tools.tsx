"use client";

import { useEffect, useMemo, useState } from "react";

import { deskPanelTone } from "@/components/layout/desk-panel-frame";
import { phxCheckInputClassName, phxFieldClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { deskCalendarLongDate } from "@/lib/desk-calendar/month-grid";
import {
  addToDate,
  countDaysBetween,
  DESK_ADD_UNITS,
  DESK_HOLIDAY_MONTHS_CAP,
  DESK_WEEKEND_OPTIONS,
  deskAddHolidayWindow,
  deskAddLimit,
  deskDateDifference,
  deskDifferenceLabel,
  expandHolidayDates,
  monthsInRange,
  type DeskAddUnit,
  type DeskHolidaySource,
  type DeskWeekend,
} from "@/lib/desk-calendar/working-days";
import { cn } from "@/lib/utils";

/**
 * The desk calendar's "Count days" and "Add days" tabs (owner, 9 Dec 2026). The arithmetic is
 * src/lib/desk-calendar/working-days.ts; this file asks for the public holidays and draws.
 *
 * PUBLIC HOLIDAYS come from the same list the Vacation Request form's National Holidays tab reads,
 * `GET /api/vacations/national-holidays`, one month per call. A month that cannot be read — the
 * holiday calendar unreachable, or no permission to read leave — is SAID under the answer. A count
 * that silently treated a holiday as a working day would be the wrong number with no warning.
 */

type MonthHolidays = { holidays: DeskHolidaySource[]; reachable: boolean };

/** One fetch per month per page load, shared by both tabs; a failed month is asked again next time. */
const monthCache = new Map<string, Promise<MonthHolidays>>();

function loadMonthHolidays(year: number, month: number): Promise<MonthHolidays> {
  const key = `${year}-${month}`;
  const cached = monthCache.get(key);
  if (cached) return cached;
  const request = fetch(`/api/vacations/national-holidays?year=${year}&month=${month}`, { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) throw new Error(`national holidays ${response.status}`);
      const body = (await response.json()) as { calendarReachable?: unknown; holidays?: unknown };
      const holidays = Array.isArray(body.holidays)
        ? body.holidays.filter(
            (row): row is DeskHolidaySource =>
              Boolean(row) && typeof row === "object" && typeof (row as DeskHolidaySource).startDate === "string" && typeof (row as DeskHolidaySource).name === "string",
          )
        : [];
      return { holidays, reachable: body.calendarReachable === true };
    });
  request.catch(() => monthCache.delete(key));
  monthCache.set(key, request);
  return request;
}

type HolidayAnswer = { dates: Map<string, string>; note: string | null };

const NO_HOLIDAYS: Map<string, string> = new Map();

/**
 * The public holidays between two dates, or the reason they are not all there. `loading` is true
 * until the months asked for have answered, so the tab can say "reading holidays" instead of
 * showing a count that will change under the reader.
 */
function useHolidayDates(from: string | null, to: string | null, active: boolean): HolidayAnswer & { loading: boolean } {
  const months = useMemo(() => (from && to ? monthsInRange(from, to) : []), [from, to]);
  const key = months.map((month) => `${month.year}-${month.month}`).join(",");
  const overCap = months.length > DESK_HOLIDAY_MONTHS_CAP;
  const [answer, setAnswer] = useState<{ key: string; value: HolidayAnswer } | null>(null);

  useEffect(() => {
    if (!active || !key || overCap) return;
    let cancelled = false;
    Promise.allSettled(months.map((month) => loadMonthHolidays(month.year, month.month))).then((results) => {
      if (cancelled) return;
      const holidays: DeskHolidaySource[] = [];
      let failed = 0;
      let unreachable = 0;
      for (const result of results) {
        if (result.status === "rejected") {
          failed += 1;
          continue;
        }
        if (!result.value.reachable) unreachable += 1;
        holidays.push(...result.value.holidays);
      }
      let note: string | null = null;
      if (failed === results.length) note = "Public holidays could not be read, so none are taken off — weekends only.";
      else if (failed > 0) note = "Some months' public holidays could not be read; holidays in those months are not taken off.";
      else if (unreachable > 0) note = "The public holiday calendar did not answer for every month; only the company's own days off are taken off there.";
      setAnswer({ key, value: { dates: expandHolidayDates(holidays), note } });
    });
    return () => {
      cancelled = true;
    };
  }, [active, key, months, overCap]);

  if (overCap) {
    return { dates: NO_HOLIDAYS, loading: false, note: "This spans more than three years, so public holidays are not taken off — weekends only." };
  }
  if (!key) return { dates: NO_HOLIDAYS, loading: false, note: null };
  if (!answer || answer.key !== key) return { dates: NO_HOLIDAYS, loading: true, note: null };
  return { ...answer.value, loading: false };
}

function WeekendChoice({
  isAdminMode,
  onChange,
  value,
}: {
  isAdminMode: boolean;
  onChange: (next: DeskWeekend) => void;
  value: DeskWeekend;
}) {
  const tone = deskPanelTone(isAdminMode);
  return (
    <div>
      <p className={tone.label}>Weekend</p>
      <div className={cn("grid grid-cols-2 border", tone.border)} role="radiogroup" aria-label="Weekend">
        {DESK_WEEKEND_OPTIONS.map((option) => (
          <button
            aria-checked={value === option.value}
            className={cn("h-7 px-1 text-[11px] font-bold leading-none", value === option.value ? tone.segmentOn : tone.segmentOff)}
            key={option.value}
            onClick={() => onChange(option.value)}
            role="radio"
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ResultRow({ isAdminMode, label, strong, value }: { isAdminMode: boolean; label: string; strong?: boolean; value: string }) {
  const tone = deskPanelTone(isAdminMode);
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5">
      <dt className={cn("text-[12px] leading-tight", strong ? cn("font-black", tone.title) : tone.muted)}>{label}</dt>
      <dd className={cn("text-right tabular-nums leading-tight", strong ? cn("text-[18px] font-black", tone.accentText) : cn("text-[13px] font-bold", tone.title))}>{value}</dd>
    </div>
  );
}

function Note({ children, isAdminMode }: { children: string; isAdminMode: boolean }) {
  return (
    <p className={cn("mt-1.5 border-l-2 pl-2 text-[11px] leading-snug", isAdminMode ? "border-[#F8B56B] text-[#D4DDE8]" : "border-phx-accent text-phx-ink-soft")}>
      {children}
    </p>
  );
}

/** "Count days": how many days, and how many working days, lie between two dates. */
export function DeskCountDays({
  active,
  initialIso,
  isAdminMode,
  onWeekendChange,
  weekend,
}: {
  active: boolean;
  initialIso: string;
  isAdminMode: boolean;
  onWeekendChange: (next: DeskWeekend) => void;
  weekend: DeskWeekend;
}) {
  const tone = deskPanelTone(isAdminMode);
  const [from, setFrom] = useState(initialIso);
  const [to, setTo] = useState(initialIso);
  const [inclusive, setInclusive] = useState(true);
  const holidays = useHolidayDates(from || null, to || null, active);

  const count = useMemo(
    () => countDaysBetween({ from, holidayDates: holidays.dates, inclusive, to, weekend }),
    [from, holidays.dates, inclusive, to, weekend],
  );
  const difference = useMemo(() => deskDateDifference(from, to), [from, to]);

  return (
    <div className="space-y-2 px-2 pb-2 pt-2">
      <div className="grid grid-cols-2 gap-2">
        <label className="block min-w-0">
          <span className={tone.label}>From</span>
          <input className={cn(phxFieldClassName, tone.field)} onChange={(event) => setFrom(event.target.value)} type="date" value={from} />
        </label>
        <label className="block min-w-0">
          <span className={tone.label}>To</span>
          <input className={cn(phxFieldClassName, tone.field)} onChange={(event) => setTo(event.target.value)} type="date" value={to} />
        </label>
      </div>
      <label className={cn("flex items-center gap-2 text-[12px] font-semibold leading-tight", tone.title)}>
        <input checked={inclusive} className={phxCheckInputClassName} onChange={(event) => setInclusive(event.target.checked)} type="checkbox" />
        Count the first day too
      </label>
      <WeekendChoice isAdminMode={isAdminMode} onChange={onWeekendChange} value={weekend} />

      <div className={cn("border-t pt-1.5", tone.border)}>
        {count ? (
          <>
            <dl>
              <ResultRow isAdminMode={isAdminMode} label="Calendar days" value={String(count.calendarDays)} />
              <ResultRow isAdminMode={isAdminMode} label="Weekend days" value={String(count.weekendDays)} />
              <ResultRow isAdminMode={isAdminMode} label="Public holidays" value={holidays.loading ? "…reading" : String(count.holidays.length)} />
              <ResultRow isAdminMode={isAdminMode} label="Working days" strong value={holidays.loading ? "…" : String(count.workingDays)} />
            </dl>
            {count.holidays.length > 0 && !holidays.loading ? (
              <ul className={cn("mt-1 space-y-0.5 text-[11px] leading-snug", tone.muted)}>
                {count.holidays.map((holiday) => (
                  <li key={holiday.iso}>
                    {deskCalendarLongDate(holiday.iso)}: {holiday.name}
                  </li>
                ))}
              </ul>
            ) : null}
            {difference ? (
              <p className={cn("mt-1 text-[11px] leading-snug", tone.muted)}>
                From one date to the other is {deskDifferenceLabel(difference)}
                {count.reversed ? " (the second date is the earlier one)" : ""}.
              </p>
            ) : null}
            {holidays.note ? <Note isAdminMode={isAdminMode}>{holidays.note}</Note> : null}
          </>
        ) : (
          <Note isAdminMode={isAdminMode}>
            {from && to ? "Pick two dates no more than ten years apart." : "Pick both dates."}
          </Note>
        )}
      </div>
    </div>
  );
}

/** "Add days": a date moved forward or back by days, working days, weeks or months. */
export function DeskAddDays({
  active,
  initialIso,
  isAdminMode,
  onWeekendChange,
  weekend,
}: {
  active: boolean;
  initialIso: string;
  isAdminMode: boolean;
  onWeekendChange: (next: DeskWeekend) => void;
  weekend: DeskWeekend;
}) {
  const tone = deskPanelTone(isAdminMode);
  const [start, setStart] = useState(initialIso);
  const [amountText, setAmountText] = useState("30");
  const [unit, setUnit] = useState<DeskAddUnit>("days");
  const [direction, setDirection] = useState<"add" | "subtract">("add");

  const amount = /^\d{1,5}$/.test(amountText.trim()) ? Number(amountText.trim()) : Number.NaN;
  const needsHolidays = unit === "workingDays";
  const holidayWindow = needsHolidays ? deskAddHolidayWindow({ amount, direction, start }) : null;
  const holidays = useHolidayDates(holidayWindow?.from ?? null, holidayWindow?.to ?? null, active && needsHolidays);

  const result = useMemo(
    () => addToDate({ amount, direction, holidayDates: holidays.dates, start, unit, weekend }),
    [amount, direction, holidays.dates, start, unit, weekend],
  );
  const limit = deskAddLimit(unit);
  const unitLabel = DESK_ADD_UNITS.find((option) => option.value === unit)?.label.toLowerCase() ?? unit;

  return (
    <div className="space-y-2 px-2 pb-2 pt-2">
      <label className="block">
        <span className={tone.label}>Start date</span>
        <input className={cn(phxFieldClassName, tone.field)} onChange={(event) => setStart(event.target.value)} type="date" value={start} />
      </label>
      <div className={cn("grid grid-cols-2 border", tone.border)} role="radiogroup" aria-label="Add or subtract">
        {(["add", "subtract"] as const).map((option) => (
          <button
            aria-checked={direction === option}
            className={cn("h-7 text-[11px] font-bold leading-none", direction === option ? tone.segmentOn : tone.segmentOff)}
            key={option}
            onClick={() => setDirection(option)}
            role="radio"
            type="button"
          >
            {option === "add" ? "Add" : "Subtract"}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-2">
        <label className="block min-w-0">
          <span className={tone.label}>How many</span>
          <input
            className={cn(phxFieldClassName, tone.field)}
            inputMode="numeric"
            max={limit}
            min={0}
            onChange={(event) => setAmountText(event.target.value)}
            type="number"
            value={amountText}
          />
        </label>
        <label className="block min-w-0">
          <span className={tone.label}>Of</span>
          <select className={cn(phxSelectClassName, tone.field)} onChange={(event) => setUnit(event.target.value as DeskAddUnit)} value={unit}>
            {DESK_ADD_UNITS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {needsHolidays ? <WeekendChoice isAdminMode={isAdminMode} onChange={onWeekendChange} value={weekend} /> : null}

      <div className={cn("border-t pt-1.5", tone.border)}>
        {result ? (
          <>
            <p className={cn("text-[10px] font-bold uppercase leading-none tracking-[0.08em]", tone.muted)}>Lands on</p>
            <p className={cn("mt-1 text-[15px] font-black leading-tight", tone.accentText)}>
              {needsHolidays && holidays.loading ? "…reading public holidays" : deskCalendarLongDate(result.iso)}
            </p>
            {result.clampedToMonthEnd ? (
              <Note isAdminMode={isAdminMode}>That month is shorter, so it stops on its last day.</Note>
            ) : null}
            {needsHolidays ? (
              <p className={cn("mt-1 text-[11px] leading-snug", tone.muted)}>
                Skips {weekend === "friday" ? "Fridays" : "Fridays and Saturdays"} and public holidays.
              </p>
            ) : null}
            {needsHolidays && holidays.note ? <Note isAdminMode={isAdminMode}>{holidays.note}</Note> : null}
          </>
        ) : (
          <Note isAdminMode={isAdminMode}>
            {start ? `Enter a whole number of ${unitLabel} from 0 to ${limit}.` : "Pick a start date."}
          </Note>
        )}
      </div>
    </div>
  );
}
