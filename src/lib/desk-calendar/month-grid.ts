// The topbar desk calendar's arithmetic: which days a month's page shows, what "today" is in
// Cairo, and how a date is written out. No React and no browser in here, so the panel
// (src/components/layout/calendar-panel.tsx) only draws what this file decides.
//
// Two rules it keeps, both learned elsewhere in this app:
//   • "Today" is Cairo's date, read through the offset table that ships with the code
//     (cairo-zone.ts), never asked of the browser — an engine built before Egypt's 2023 return to
//     daylight saving is an hour out for half the year, and near midnight that is the wrong day.
//   • Every label is built from digits and the name lists below, never from `Intl`, so the same
//     date reads the same on every machine.

import { cairoWallClock } from "@/lib/format/cairo-zone";

/** A month's page. `month` is 1–12, the way a person says it. */
export type DeskCalendarMonth = { month: number; year: number };

export type DeskCalendarDay = {
  day: number;
  /** False for the grey days of the month before and the month after that fill the page out. */
  inMonth: boolean;
  /** YYYY-MM-DD. */
  iso: string;
};

/** Sunday first, as every other month grid in the app is drawn. */
export const DESK_CALENDAR_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** Six weeks, always: a page that grew and shrank with the month would move under the cursor. */
export const DESK_CALENDAR_CELLS = 42;

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function isoOf(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Reads the three numbers out of a YYYY-MM-DD; null for anything else, a real date or not. */
function partsOfIso(iso: string): { day: number; month: number; year: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { day, month, year };
}

/** Today's date in Cairo, whatever zone the browser is in. */
export function deskCalendarTodayIso(now: Date = new Date()): string {
  const wall = cairoWallClock(now);
  return isoOf(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate());
}

/** The month a date sits in; null if the text is not a real date. */
export function deskCalendarMonthOf(iso: string): DeskCalendarMonth | null {
  const parts = partsOfIso(iso);
  return parts ? { month: parts.month, year: parts.year } : null;
}

/** Steps a page forward or back by whole months; twelve is a year. */
export function shiftDeskCalendarMonth(from: DeskCalendarMonth, months: number): DeskCalendarMonth {
  const index = from.year * 12 + (from.month - 1) + months;
  return { month: (((index % 12) + 12) % 12) + 1, year: Math.floor(index / 12) };
}

/** The 42 days one page shows, Sunday first, starting in the month before where it has to. */
export function buildDeskCalendarDays(page: DeskCalendarMonth): DeskCalendarDay[] {
  const first = Date.UTC(page.year, page.month - 1, 1);
  const leading = new Date(first).getUTCDay();
  const days: DeskCalendarDay[] = [];
  for (let cell = 0; cell < DESK_CALENDAR_CELLS; cell += 1) {
    const at = new Date(first + (cell - leading) * 86_400_000);
    const year = at.getUTCFullYear();
    const month = at.getUTCMonth() + 1;
    const day = at.getUTCDate();
    days.push({ day, inMonth: year === page.year && month === page.month, iso: isoOf(year, month, day) });
  }
  return days;
}

/** "December 2026". */
export function deskCalendarMonthTitle(page: DeskCalendarMonth): string {
  return `${MONTH_NAMES[page.month - 1]} ${page.year}`;
}

/** "Wednesday 9 December 2026" — the weekday is the reason anyone opens a calendar. */
export function deskCalendarLongDate(iso: string): string {
  const parts = partsOfIso(iso);
  if (!parts) return iso;
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return `${WEEKDAY_NAMES[weekday]} ${parts.day} ${MONTH_NAMES[parts.month - 1]} ${parts.year}`;
}

/** "9 December 2026" — for a date that is a fact on a record, where the weekday is noise. */
export function deskCalendarShortDate(iso: string): string {
  const parts = partsOfIso(iso);
  if (!parts) return iso;
  return `${parts.day} ${MONTH_NAMES[parts.month - 1]} ${parts.year}`;
}
