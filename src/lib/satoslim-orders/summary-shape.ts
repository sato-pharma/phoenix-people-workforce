/**
 * The shape of phx_satoslim_orders_summary's answer, and the dates a page or email asks it for.
 * Pure: no server import, so the tests and the email builder can load it.
 */

/**
 * The period's LIVE orders (owner, 10 Dec 2026: "fix the system to what it should be doing"): an order Easy Orders holds
 * as canceled is left out of orders, units and value and counted apart in canceled / canceled_units, and an order Phoenix
 * made in place of a buyer's order counts on the buyer's own day. Every figure below except statuses follows the same rule.
 */
export type SatoslimTotals = {
  orders: number;
  units: number;
  value: number;
  shipping: number;
  low_quality: number;
  canceled: number;
  canceled_units: number;
};
export type SatoslimReturns = { orders: number; units: number; value: number; unmatched: number };
export type SatoslimDay = { day: string; orders: number; units: number; value: number };
export type SatoslimMonth = { month: string; orders: number; units: number; value: number };
export type SatoslimGroup = { orders: number; units: number; value: number };

export type SatoslimSummary = {
  totals: SatoslimTotals;
  returns: SatoslimReturns;
  days: SatoslimDay[];
  returnDays: Array<{ day: string; orders: number; units: number }>;
  months: SatoslimMonth[];
  governorates: Array<SatoslimGroup & { governorate: string }>;
  sources: Array<SatoslimGroup & { source: string }>;
  statuses: Array<{ status: string; orders: number; units: number }>;
  bundles: Array<{ units: number; orders: number }>;
};

const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);

export function parseSummary(raw: unknown): SatoslimSummary {
  const data = (raw ?? {}) as Record<string, unknown>;
  const list = (key: string) => (Array.isArray(data[key]) ? (data[key] as Array<Record<string, unknown>>) : []);
  const totals = (data.totals ?? {}) as Record<string, unknown>;
  const returns = (data.returns ?? {}) as Record<string, unknown>;
  return {
    totals: {
      orders: num(totals.orders),
      units: num(totals.units),
      value: num(totals.value),
      shipping: num(totals.shipping),
      low_quality: num(totals.low_quality),
      canceled: num(totals.canceled),
      canceled_units: num(totals.canceled_units),
    },
    returns: { orders: num(returns.orders), units: num(returns.units), value: num(returns.value), unmatched: num(returns.unmatched) },
    days: list("days").map((d) => ({ day: String(d.day), orders: num(d.orders), units: num(d.units), value: num(d.value) })),
    returnDays: list("return_days").map((d) => ({ day: String(d.day), orders: num(d.orders), units: num(d.units) })),
    months: list("months").map((m) => ({ month: String(m.month), orders: num(m.orders), units: num(m.units), value: num(m.value) })),
    governorates: list("governorates").map((g) => ({ governorate: String(g.governorate), orders: num(g.orders), units: num(g.units), value: num(g.value) })),
    sources: list("sources").map((s) => ({ source: String(s.source), orders: num(s.orders), units: num(s.units), value: num(s.value) })),
    statuses: list("statuses").map((s) => ({ status: String(s.status), orders: num(s.orders), units: num(s.units) })),
    bundles: list("bundles").map((b) => ({ units: num(b.units), orders: num(b.orders) })),
  };
}

/** The note under an Orders figure: what it counts, and the canceled orders it leaves out. */
export function liveOrdersNote(totals: SatoslimTotals): string {
  if (totals.canceled === 0) return "Live on the store, none canceled";
  return `Live on the store · ${totals.canceled === 1 ? "1 canceled order" : `${Math.round(totals.canceled).toLocaleString("en-US")} canceled orders`} left out`;
}

/** Today's date in Cairo as YYYY-MM-DD. */
export function cairoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A YYYY-MM-DD date moved by whole days (calendar arithmetic, no time zone involved). */
export function shiftDay(day: string, days: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** The first day of the month a YYYY-MM-DD date falls in. */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export const SATOSLIM_RANGES = ["today", "yesterday", "7d", "30d", "month", "last-month", "all"] as const;
export type SatoslimRange = (typeof SATOSLIM_RANGES)[number];

export const SATOSLIM_RANGE_LABELS: Record<SatoslimRange, string> = {
  today: "Today",
  yesterday: "Yesterday",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  month: "This month",
  "last-month": "Last month",
  all: "Since the store opened",
};

/** The first Cairo day of "Since the store opened": before the store's first order, so the range holds them all. */
export const SATOSLIM_STORE_FLOOR = "2025-01-01";

/** The Cairo date range [from, to] a range name stands for, on the given Cairo day. */
export function rangeDates(range: SatoslimRange, today: string): { from: string; to: string } {
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: shiftDay(today, -1), to: shiftDay(today, -1) };
    case "7d":
      return { from: shiftDay(today, -6), to: today };
    case "30d":
      return { from: shiftDay(today, -29), to: today };
    case "month":
      return { from: monthStart(today), to: today };
    case "last-month": {
      const lastDay = shiftDay(monthStart(today), -1);
      return { from: monthStart(lastDay), to: lastDay };
    }
    case "all":
      return { from: SATOSLIM_STORE_FLOOR, to: today };
  }
}

/** A strict YYYY-MM-DD calendar day (what a date box sends), or null for anything else — 2026-02-30 included. */
export function calendarDayOf(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const iso = date.toISOString().slice(0, 10);
  return iso === match[0] ? iso : null;
}

/** The period the dashboard shows: a named range, or the days the viewer chose ("custom"). */
export type SatoslimPeriod = { range: SatoslimRange | "custom"; from: string; to: string };

/**
 * The period a dashboard address asks for (owner, 10 Dec 2026: "make me able to tailor the period I want", e.g. 8 to
 * 9 December). ?from= or ?to= holding a real day is a chosen period, and it outranks ?range=: a missing end is today,
 * a missing start is the end itself, the two are swapped if given backwards, and both are held between the store's
 * floor and today (no day before the store opened and no day still to come holds an order). Otherwise the named
 * range, "This month" when none is named.
 */
export function satoslimPeriodOf(params: { range: string; from: string; to: string }, today: string): SatoslimPeriod {
  const askedFrom = calendarDayOf(params.from);
  const askedTo = calendarDayOf(params.to);
  if (askedFrom === null && askedTo === null) {
    const range = SATOSLIM_RANGES.includes(params.range as SatoslimRange) ? (params.range as SatoslimRange) : "month";
    return { range, ...rangeDates(range, today) };
  }
  let from = askedFrom ?? askedTo ?? today;
  let to = askedTo ?? (askedFrom !== null && askedFrom > today ? askedFrom : today);
  if (from > to) [from, to] = [to, from];
  const hold = (day: string) => (day < SATOSLIM_STORE_FLOOR ? SATOSLIM_STORE_FLOOR : day > today ? today : day);
  return { range: "custom", from: hold(from), to: hold(to) };
}

export function formatEgp(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")} EGP`;
}

export function formatCount(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}
