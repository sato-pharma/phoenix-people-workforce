// The desk calendar's two date tools — "Count days" and "Add days" (owner, 9 Dec 2026, picked from
// "what can i add beside calendar and calc") — as plain arithmetic. No React and no browser, so the
// tabs in src/components/layout/desk-date-tools.tsx only draw what this file decides.
//
// The rules it keeps, the same as month-grid.ts beside it:
//   • Every date is a YYYY-MM-DD read into UTC fields and written back out of them. Nothing here
//     asks the browser for a zone, a locale or a local date, so the same two dates give the same
//     answer on every machine and on every side of midnight.
//   • A public holiday is counted off only when it falls on a WORKING day. A holiday on a Friday
//     is already a day off; counting it twice would take a working day away that was never there.
//   • Nothing is guessed: a date that does not exist, a negative amount or a range past the caps
//     returns null, and the tab says so instead of showing a number.

import type { DeskCalendarMonth } from "@/lib/desk-calendar/month-grid";

const DAY_MS = 86_400_000;

/**
 * Which days are the weekend. FRIDAY is the default because it is the company's own default
 * weekly-off policy (`defaultWeeklyOffPolicy` in src/lib/vacation/service.ts: Friday off, Saturday
 * working); Friday + Saturday is there for the office staff who are off both.
 */
export type DeskWeekend = "friday" | "friday-saturday";

export const DESK_WEEKEND_OPTIONS: ReadonlyArray<{ label: string; value: DeskWeekend }> = [
  { label: "Friday", value: "friday" },
  { label: "Friday + Saturday", value: "friday-saturday" },
];

/** UTC weekday numbers, Sunday = 0. */
const WEEKEND_DAYS: Record<DeskWeekend, ReadonlySet<number>> = {
  friday: new Set([5]),
  "friday-saturday": new Set([5, 6]),
};

/** The widest span either tool will work across: ten years of days. */
export const DESK_MAX_SPAN_DAYS = 3_660;
/** How many months of public holidays the tabs will fetch for one answer. */
export const DESK_HOLIDAY_MONTHS_CAP = 36;

export type DeskAddUnit = "days" | "workingDays" | "weeks" | "months";

export const DESK_ADD_UNITS: ReadonlyArray<{ label: string; value: DeskAddUnit }> = [
  { label: "Calendar days", value: "days" },
  { label: "Working days", value: "workingDays" },
  { label: "Weeks", value: "weeks" },
  { label: "Months", value: "months" },
];

/** The most of each unit "Add days" accepts — about ten years of each. */
const ADD_LIMITS: Record<DeskAddUnit, number> = {
  days: DESK_MAX_SPAN_DAYS,
  months: 120,
  weeks: 520,
  workingDays: 2_600,
};

/** One holiday as `GET /api/vacations/national-holidays` sends it. */
export type DeskHolidaySource = {
  durationDays?: number | null;
  endDate?: string | null;
  name: string;
  startDate: string;
};

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

/** A YYYY-MM-DD as UTC midnight in milliseconds; null for anything that is not a real date. */
export function deskDayMs(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return ms;
}

/** UTC milliseconds back to YYYY-MM-DD. */
export function deskIsoOfMs(ms: number): string {
  const at = new Date(ms);
  return `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Every month from the earlier date's to the later date's, in order, both ends included. */
export function monthsInRange(fromIso: string, toIso: string): DeskCalendarMonth[] {
  const fromMs = deskDayMs(fromIso);
  const toMs = deskDayMs(toIso);
  if (fromMs === null || toMs === null) return [];
  const start = new Date(Math.min(fromMs, toMs));
  const end = new Date(Math.max(fromMs, toMs));
  const months: DeskCalendarMonth[] = [];
  let index = start.getUTCFullYear() * 12 + start.getUTCMonth();
  const last = end.getUTCFullYear() * 12 + end.getUTCMonth();
  for (; index <= last; index += 1) {
    months.push({ month: (index % 12) + 1, year: Math.floor(index / 12) });
  }
  return months;
}

/**
 * Every date a list of holidays covers, as YYYY-MM-DD → name. A holiday runs from its start to
 * its end date, or for `durationDays` days when it has no end. The same day arriving twice — a
 * holiday that spans two months comes back in both months' answers — is kept once, and two
 * different holidays on one day are named together.
 */
export function expandHolidayDates(holidays: readonly DeskHolidaySource[]): Map<string, string> {
  const dates = new Map<string, string>();
  for (const holiday of holidays) {
    const startMs = deskDayMs(holiday.startDate);
    if (startMs === null) continue;
    let endMs = holiday.endDate ? deskDayMs(holiday.endDate) : null;
    if (endMs === null) {
      const duration = Number(holiday.durationDays);
      const days = Number.isFinite(duration) && duration >= 1 ? Math.floor(duration) : 1;
      endMs = startMs + (days - 1) * DAY_MS;
    }
    // A broken row (an end before its start, or a month-long "holiday") is read as its first day.
    if (endMs < startMs || endMs - startMs > 31 * DAY_MS) endMs = startMs;
    const name = holiday.name.trim() || "Public holiday";
    for (let ms = startMs; ms <= endMs; ms += DAY_MS) {
      const iso = deskIsoOfMs(ms);
      const existing = dates.get(iso);
      if (!existing) dates.set(iso, name);
      else if (!existing.split(" / ").includes(name)) dates.set(iso, `${existing} / ${name}`);
    }
  }
  return dates;
}

export type DeskDayCount = {
  /** Every day counted, weekend and holidays included. */
  calendarDays: number;
  /** The public holidays that took a WORKING day off, in date order. */
  holidays: Array<{ iso: string; name: string }>;
  /** True when the second date was before the first; the count is the same, read the other way. */
  reversed: boolean;
  weekendDays: number;
  workingDays: number;
};

/**
 * How many days lie between two dates, and how many of them are working days.
 *
 * `inclusive` counts BOTH ends — 1 to 10 December is 10 days, the way a leave request is counted.
 * Without it the first day is left out — 1 to 10 December is 9 days, the way "how long until" is.
 */
export function countDaysBetween(input: {
  from: string;
  holidayDates?: ReadonlyMap<string, string>;
  inclusive: boolean;
  to: string;
  weekend: DeskWeekend;
}): DeskDayCount | null {
  const fromMs = deskDayMs(input.from);
  const toMs = deskDayMs(input.to);
  if (fromMs === null || toMs === null) return null;
  const reversed = toMs < fromMs;
  const startMs = Math.min(fromMs, toMs);
  const endMs = Math.max(fromMs, toMs);
  if ((endMs - startMs) / DAY_MS > DESK_MAX_SPAN_DAYS) return null;
  const weekend = WEEKEND_DAYS[input.weekend];
  const firstMs = input.inclusive ? startMs : startMs + DAY_MS;
  let calendarDays = 0;
  let weekendDays = 0;
  let workingDays = 0;
  const holidays: Array<{ iso: string; name: string }> = [];
  for (let ms = firstMs; ms <= endMs; ms += DAY_MS) {
    calendarDays += 1;
    if (weekend.has(new Date(ms).getUTCDay())) {
      weekendDays += 1;
      continue;
    }
    const iso = deskIsoOfMs(ms);
    const holiday = input.holidayDates?.get(iso);
    if (holiday) {
      holidays.push({ iso, name: holiday });
      continue;
    }
    workingDays += 1;
  }
  return { calendarDays, holidays, reversed, weekendDays, workingDays };
}

/**
 * The same span as years, months and days — "2 years 3 months 4 days" — counted the way a person
 * does it: whole months first from the earlier date, then the days left over. The first day is not
 * counted (1 to 10 December is 9 days), and the order of the two dates does not matter.
 */
export function deskDateDifference(fromIso: string, toIso: string): { days: number; months: number; years: number } | null {
  const fromMs = deskDayMs(fromIso);
  const toMs = deskDayMs(toIso);
  if (fromMs === null || toMs === null) return null;
  const start = new Date(Math.min(fromMs, toMs));
  const end = new Date(Math.max(fromMs, toMs));
  let months = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  let days = end.getUTCDate() - start.getUTCDate();
  if (days < 0) {
    months -= 1;
    // Borrow the month before the end date's: 31 January to 1 March is 1 month and 1 day.
    const borrowYear = end.getUTCMonth() === 0 ? end.getUTCFullYear() - 1 : end.getUTCFullYear();
    const borrowMonth = end.getUTCMonth() === 0 ? 12 : end.getUTCMonth();
    days += Math.max(daysInMonth(borrowYear, borrowMonth), start.getUTCDate());
  }
  return { days, months: months % 12, years: Math.floor(months / 12) };
}

/** "2 years 3 months 4 days"; the zero parts are left out, and "0 days" when they all are. */
export function deskDifferenceLabel(difference: { days: number; months: number; years: number }): string {
  const parts: string[] = [];
  if (difference.years) parts.push(`${difference.years} ${difference.years === 1 ? "year" : "years"}`);
  if (difference.months) parts.push(`${difference.months} ${difference.months === 1 ? "month" : "months"}`);
  if (difference.days) parts.push(`${difference.days} ${difference.days === 1 ? "day" : "days"}`);
  return parts.length ? parts.join(" ") : "0 days";
}

export type DeskAddResult = {
  /** True when the day of the month did not exist in the landing month: 31 January + 1 month. */
  clampedToMonthEnd: boolean;
  iso: string;
};

/** The most a unit accepts, so the tab can say it instead of quietly refusing. */
export function deskAddLimit(unit: DeskAddUnit): number {
  return ADD_LIMITS[unit];
}

/**
 * A date moved forward or back by a number of days, working days, weeks or months.
 *
 * WORKING DAYS step one day at a time and count only the days that are neither weekend nor a
 * public holiday, so 5 working days from a Thursday, Friday off, lands on the next Wednesday.
 * MONTHS keep the day of the month and stop at the month's last day when it has fewer: 31 January
 * plus one month is 28 (or 29) February, and the result says it was cut short.
 */
export function addToDate(input: {
  amount: number;
  direction: "add" | "subtract";
  holidayDates?: ReadonlyMap<string, string>;
  start: string;
  unit: DeskAddUnit;
  weekend: DeskWeekend;
}): DeskAddResult | null {
  const startMs = deskDayMs(input.start);
  if (startMs === null) return null;
  if (!Number.isInteger(input.amount) || input.amount < 0 || input.amount > ADD_LIMITS[input.unit]) return null;
  const sign = input.direction === "subtract" ? -1 : 1;

  if (input.unit === "days" || input.unit === "weeks") {
    const days = input.unit === "weeks" ? input.amount * 7 : input.amount;
    return { clampedToMonthEnd: false, iso: deskIsoOfMs(startMs + sign * days * DAY_MS) };
  }

  if (input.unit === "months") {
    const start = new Date(startMs);
    const index = start.getUTCFullYear() * 12 + start.getUTCMonth() + sign * input.amount;
    const year = Math.floor(index / 12);
    const month = (((index % 12) + 12) % 12) + 1;
    const lastDay = daysInMonth(year, month);
    const day = Math.min(start.getUTCDate(), lastDay);
    return {
      clampedToMonthEnd: start.getUTCDate() > lastDay,
      iso: `${pad(year, 4)}-${pad(month)}-${pad(day)}`,
    };
  }

  const weekend = WEEKEND_DAYS[input.weekend];
  let ms = startMs;
  let counted = 0;
  while (counted < input.amount) {
    ms += sign * DAY_MS;
    if (weekend.has(new Date(ms).getUTCDay())) continue;
    if (input.holidayDates?.has(deskIsoOfMs(ms))) continue;
    counted += 1;
  }
  return { clampedToMonthEnd: false, iso: deskIsoOfMs(ms) };
}

/**
 * The dates whose public holidays "Add days" needs before it can count working days: from the
 * start, in the direction of travel, far enough that even a run of weekends and holidays cannot
 * carry the answer past it. Seven calendar days for every five working days, plus a month.
 */
export function deskAddHolidayWindow(input: {
  amount: number;
  direction: "add" | "subtract";
  start: string;
}): { from: string; to: string } | null {
  const startMs = deskDayMs(input.start);
  if (startMs === null || !Number.isFinite(input.amount) || input.amount < 0) return null;
  const reach = Math.ceil((input.amount * 7) / 5) + 31;
  const otherMs = startMs + (input.direction === "subtract" ? -reach : reach) * DAY_MS;
  return { from: deskIsoOfMs(Math.min(startMs, otherMs)), to: deskIsoOfMs(Math.max(startMs, otherMs)) };
}
