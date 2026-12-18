/**
 * Phoenix CRM — the DAILY PROGRESS of the Customer potential dashboard (owner, 17 Dec 2026): *"and filter by day ot
 * period no get daily progress"*, then *"day or multiplr day"*. One day, several days or a period is picked, and every line,
 * district and rep shows what was added in it: the pharmacies linked, the customers filled and their prescriptions.
 *
 * ONE DATE FOR ONE PIECE OF WORK, in Cairo. A pharmacy counts on the day it was put on the customer, a figure on the
 * day it was saved, and a customer ONCE: "filled" on the day of the first figure, "given pharmacies" on the day of the
 * first linked one. So the days always add up to the totals the dashboard shows with no period picked. What was taken
 * off a customer since is in no day, exactly as it is in no total.
 *
 * Pure — the screen's own component reads it.
 */

import { CAIRO_MONTHS } from "@/lib/format/cairo-datetime";
import type { PharmacySource } from "@/lib/phoenix-crm/customer-potential-rules";
import { weekdayOfIsoDay } from "@/lib/phoenix-crm/calendar";
import { PHOENIX_CRM_WEEKDAY_SHORT } from "@/lib/phoenix-crm/timings";

/** What was added on one Cairo day, or over several added up. */
export type PotentialProgress = {
  /** Pharmacies LINKED. A direct-order one waiting for its Sato code is in `waiting` and in no other figure. */
  links: number;
  waiting: number;
  /** Of the two above, the ones added by hand; the rest were chosen from the system's list (`pharmaciesFrom`). */
  byHand: number;
  /** Customers given their first linked pharmacy. */
  withPharmacies: number;
  /** Customers given their first figure. */
  filled: number;
  potential: Record<string, number>;
  totalRx: number;
};

/** Progress by Cairo day; a day with nothing on it is absent. */
export type PotentialDays = Record<string, PotentialProgress>;

export function emptyProgress(): PotentialProgress {
  return { links: 0, waiting: 0, byHand: 0, withPharmacies: 0, filled: 0, potential: {}, totalRx: 0 };
}

export function addProgress(into: PotentialProgress, source: PotentialProgress): void {
  into.links += source.links;
  into.waiting += source.waiting;
  into.byHand += source.byHand;
  into.withPharmacies += source.withPharmacies;
  into.filled += source.filled;
  into.totalRx += source.totalRx;
  for (const [family, rx] of Object.entries(source.potential)) into.potential[family] = (into.potential[family] ?? 0) + rx;
}

export function addDays(into: PotentialDays, source: PotentialDays): void {
  for (const [day, progress] of Object.entries(source)) addProgress((into[day] ??= emptyProgress()), progress);
}

/** Whether anybody did anything: a pharmacy put on a customer counts, linked yet or not, and so does a zero saved. */
export function hasProgress(progress: PotentialProgress): boolean {
  return progress.links > 0 || progress.waiting > 0 || progress.filled > 0 || Object.keys(progress.potential).length > 0;
}

/** The Cairo days picked, the earliest first, with or without a gap between them. */
export type PotentialPeriod = ReadonlyArray<string>;

export function progressIn(days: PotentialDays, period: PotentialPeriod): PotentialProgress {
  const sum = emptyProgress();
  for (const day of period) if (days[day]) addProgress(sum, days[day]);
  return sum;
}

/** Every day together: what stands today, since the days add up to the totals. */
export function everyDay(days: PotentialDays): PotentialProgress {
  return progressIn(days, Object.keys(days));
}

/** The pharmacies added, linked yet or not, by how they were added. */
export function pharmaciesFrom(progress: PotentialProgress): Record<PharmacySource, number> {
  return { system: progress.links + progress.waiting - progress.byHand, hand: progress.byHand };
}

/** How many days of the period had anything on them. */
export function daysWorked(days: PotentialDays, period: PotentialPeriod): number {
  return period.filter((day) => days[day] && hasProgress(days[day])).length;
}

/** "2026-12-17" back or forward by whole days. */
export function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export type PotentialDayRow = { day: string; progress: PotentialProgress };

/** Every day from one to the other, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(day);
  return days;
}

/** The days picked (every day up to today when none is), the latest first, a quiet day as zeros. None is listed before the first day anybody worked. */
export function dayRows(days: PotentialDays, period: PotentialPeriod | null, today: string): PotentialDayRow[] {
  const first = Object.keys(days).sort()[0];
  if (!first) return [];
  return (period ?? daysBetween(first, today))
    .filter((day) => day >= first)
    .map((day) => ({ day, progress: days[day] ?? emptyProgress() }))
    .reverse();
}

// ── The days picked ────────────────────────────────────────────────────────────────────────────
// The address keeps the WORD ("today"), never the date it meant, so a link kept from last week opens today's progress.

export type PotentialPeriodKey = "all" | "today" | "yesterday" | "week" | "month" | "range" | "days";

/** The choices on the screen. `days` is made by pressing the days themselves. */
export const POTENTIAL_PERIODS: ReadonlyArray<{ value: PotentialPeriodKey; label: string }> = [
  { value: "all", label: "Since the start" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "Last 7 days" },
  { value: "month", label: "This month" },
  { value: "range", label: "From and to" },
];

/** `from` and `to` go with "range", `days` with "days"; they are empty otherwise. */
export type PotentialPeriodChoice = { period: PotentialPeriodKey; from: string | null; to: string | null; days: string[] };

export const EVERY_DAY: PotentialPeriodChoice = { period: "all", from: null, to: null, days: [] };

/** The days offered to press, and the most one address holds. */
export const DAYS_TO_PRESS = 14;
const RANGE_MAX = 366;

/** A real calendar day, or null: "2026-02-31" is nobody's day. */
export function realDay(text: string | null | undefined): string | null {
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text ? text : null;
}

/** Anything that names no real day is "since the start". Days typed the wrong way round are turned round. */
export function readPeriodChoice(raw: { period: string | null; from: string | null; to: string | null; days: string | null }): PotentialPeriodChoice {
  if (raw.period === "days") {
    const days = [...new Set((raw.days ?? "").split(",").flatMap((text) => realDay(text.trim()) ?? []))].sort().slice(-DAYS_TO_PRESS);
    return days.length > 0 ? { ...EVERY_DAY, period: "days", days } : EVERY_DAY;
  }
  if (raw.period === "range") {
    const [from, to] = [realDay(raw.from) ?? realDay(raw.to), realDay(raw.to) ?? realDay(raw.from)].sort();
    return from && to ? { ...EVERY_DAY, period: "range", from, to } : EVERY_DAY;
  }
  return { ...EVERY_DAY, period: POTENTIAL_PERIODS.find((entry) => entry.value === raw.period)?.value ?? "all" };
}

/** The days a choice means today; null for "since the start". A day still to come is left out. */
export function periodOf(choice: PotentialPeriodChoice, today: string): PotentialPeriod | null {
  if (choice.period === "today") return [today];
  if (choice.period === "yesterday") return [shiftDay(today, -1)];
  if (choice.period === "week") return daysBetween(shiftDay(today, -6), today);
  if (choice.period === "month") return daysBetween(`${today.slice(0, 7)}-01`, today);
  if (choice.period === "days") return choice.days.filter((day) => day <= today);
  if (choice.period !== "range" || choice.from === null || choice.to === null) return null;
  const to = choice.to > today ? today : choice.to;
  const earliest = shiftDay(to, 1 - RANGE_MAX);
  return daysBetween(choice.from < earliest ? earliest : choice.from, to);
}

/** Days picked by hand; one day that has a word of its own is kept as the word. */
export function pickedDays(days: ReadonlyArray<string>, today: string): PotentialPeriodChoice {
  if (days.length === 0) return EVERY_DAY;
  if (days.length === 1 && days[0] === today) return { ...EVERY_DAY, period: "today" };
  if (days.length === 1 && days[0] === shiftDay(today, -1)) return { ...EVERY_DAY, period: "yesterday" };
  return { ...EVERY_DAY, period: "days", days: [...days].sort() };
}

export function oneDay(day: string, today: string): PotentialPeriodChoice {
  return pickedDays([day], today);
}

/**
 * Pressing a day. Beside days already pressed it is added, or taken off if it was one of them; out of a whole period
 * ("last 7 days") it is that one day, because a day pressed there is the day he wants to see.
 */
export function pressDay(choice: PotentialPeriodChoice, day: string, today: string): PotentialPeriodChoice {
  const pressed = choice.period === "today" || choice.period === "yesterday" || choice.period === "days" ? [...(periodOf(choice, today) ?? [])] : [];
  return pickedDays(pressed.includes(day) ? pressed.filter((entry) => entry !== day) : [...pressed, day], today);
}

/** Whether the days follow one another with no gap. */
export function isRun(period: PotentialPeriod): boolean {
  return period.length > 0 && daysBetween(period[0], period[period.length - 1]).length === period.length;
}

function dayText(day: string): string {
  return `${PHOENIX_CRM_WEEKDAY_SHORT[weekdayOfIsoDay(day)]} ${Number(day.slice(8))} ${CAIRO_MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** "Wed 16 Dec 2026" · "Tue 15 Dec to Thu 17 Dec 2026" · "Tue 15 Dec, Thu 17 Dec 2026". */
export function periodText(period: PotentialPeriod): string {
  const [first, last] = [period[0], period[period.length - 1]];
  if (!first || !last) return "No day";
  const withYear = (day: string) => `${dayText(day)} ${day.slice(0, 4)}`;
  const early = (day: string) => (day.slice(0, 4) === last.slice(0, 4) ? dayText(day) : withYear(day));
  if (first === last) return withYear(last);
  if (period.length > 2 && isRun(period)) return `${early(first)} to ${withYear(last)}`;
  return [...period.slice(0, -1).map(early), withYear(last)].join(", ");
}

export type ProgressOrder = "filled" | "links" | "hand" | "rx" | "behind";

export const PROGRESS_ORDERS: ReadonlyArray<{ value: ProgressOrder; label: string }> = [
  { value: "filled", label: "Most filled first" },
  { value: "links", label: "Most pharmacies linked first" },
  { value: "hand", label: "Most added by hand first" },
  { value: "rx", label: "Most prescriptions first" },
  { value: "behind", label: "Least progress first" },
];

/** By what was ADDED, so here the count decides and never a share. */
export function orderProgress<T extends { progress: PotentialProgress }>(rows: ReadonlyArray<T>, order: ProgressOrder, nameOf: (row: T) => string): T[] {
  const keys: Record<ProgressOrder, Array<(progress: PotentialProgress) => number>> = {
    filled: [(p) => -p.filled, (p) => -p.links, (p) => -p.waiting],
    links: [(p) => -p.links, (p) => -p.filled, (p) => -p.waiting],
    hand: [(p) => -p.byHand, (p) => -p.links],
    rx: [(p) => -p.totalRx, (p) => -p.filled],
    behind: [(p) => p.filled, (p) => p.links, (p) => p.waiting],
  };
  return [...rows].sort((left, right) => {
    for (const key of keys[order]) {
      const gap = key(left.progress) - key(right.progress);
      if (gap !== 0) return gap;
    }
    return nameOf(left).localeCompare(nameOf(right));
  });
}
