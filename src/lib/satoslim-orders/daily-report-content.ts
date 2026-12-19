/**
 * The words and figures of the Satoslim daily email (owner, 6 Dec 2026: "a daily email to the CEO, CC Ahmad
 * Al-Marawi, CC Hussam Rida, of the daily orders and the murtajat"). Pure: no server import, so the tests load it.
 *
 * Sent at 08:30 Cairo about YESTERDAY, with the month so far beside it. Returns come from the agency's daily
 * sheet loaded on the Satoslim page — Easy Orders itself records none — so a day with no returns says so in
 * words that also cover "the sheet was not loaded", never as a bare zero.
 */

import { formatCount, formatEgp, liveOrdersNote, monthStart, type SatoslimSummary, shiftDay } from "./summary-shape";

export type DailyReportRow = { label: string; value: string };

/** One of the four headline figures at the top of the email (src/emails/satoslim-daily-email.ts). */
export type DailyReportFigure = { label: string; value: string; note: string };

/** One zebra table of the email: its columns, its rows and, where it adds up, its total line. */
export type DailyReportTable = {
  title: string;
  columns: Array<{ label: string; width: string; align: "left" | "right" }>;
  rows: string[][];
  total?: string[];
};

export type DailyReportContent = {
  subject: string;
  summary: string;
  periodLabel: string;
  amount: string;
  /** The line under the wordmark: "Daily online orders report", "Weekly …" or "Monthly …". */
  reportName: string;
  rows: DailyReportRow[];
  /** Yesterday's four headline figures: orders, units, sales value, returns (owner, 10 Dec 2026: the Satoslim identity). */
  figures: DailyReportFigure[];
  /** The zebra tables, in reading order; a day with no orders keeps only the month so far. */
  tables: DailyReportTable[];
};

/** The first `keep` groups, and the rest folded into one "Other …" line, so a long tail never runs the email long. */
function headAndRest<T extends { orders: number; units: number; value: number }>(
  groups: T[],
  keep: number,
): { head: T[]; rest: { count: number; orders: number; units: number; value: number } | null } {
  const head = groups.slice(0, keep);
  const tail = groups.slice(keep);
  if (tail.length === 0) return { head, rest: null };
  return {
    head,
    rest: tail.reduce((sum, g) => ({ count: sum.count + 1, orders: sum.orders + g.orders, units: sum.units + g.units, value: sum.value + g.value }), {
      count: 0,
      orders: 0,
      units: 0,
      value: 0,
    }),
  };
}

const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "");

function reportFigures(yesterday: SatoslimSummary, noun: "day" | "week" | "month" = "day"): DailyReportFigure[] {
  const t = yesterday.totals;
  const r = yesterday.returns;
  return [
    { label: "Orders", value: formatCount(t.orders), note: t.orders === 0 && t.canceled === 0 ? "No orders came in" : liveOrdersNote(t) },
    {
      label: "Units",
      value: formatCount(t.units),
      note: t.orders > 0 ? `${(t.units / t.orders).toFixed(1)} boxes per order` : "Satoslim boxes",
    },
    { label: "Sales value", value: formatCount(t.value), note: "EGP · products, without shipping" },
    r.orders === 0
      ? { label: "Returns", value: "None", note: noun === "day" ? "Recorded, or the day's sheet is not loaded yet" : `Recorded, or the ${noun}'s sheets are not all loaded yet` }
      : { label: "Returns", value: formatCount(r.orders), note: `${plural(r.units, "box", "boxes")} · ${formatEgp(r.value)}` },
  ];
}

/**
 * The breakdown every one of the three emails carries: EVERY governorate with its orders (owner, 10 Dec 2026: "in Cairo
 * how many orders, in Alexandria how many … break down the governorates"), where the orders came from, boxes per order.
 */
function breakdownTables(summary: SatoslimSummary): DailyReportTable[] {
  const tables: DailyReportTable[] = [];
  const t = summary.totals;
  if (t.orders > 0 && summary.governorates.length > 0) {
    tables.push({
      title: "Orders by governorate",
      columns: [
        { label: "Governorate", width: "44%", align: "left" },
        { label: "Orders", width: "17%", align: "right" },
        { label: "Units", width: "16%", align: "right" },
        { label: "EGP", width: "23%", align: "right" },
      ],
      rows: summary.governorates.map((g) => [g.governorate, formatCount(g.orders), formatCount(g.units), formatCount(g.value)]),
      total: [`All governorates (${formatCount(summary.governorates.length)})`, formatCount(t.orders), formatCount(t.units), formatCount(t.value)],
    });
  }
  if (t.orders > 0 && summary.sources.length > 0) {
    const { head, rest } = headAndRest(summary.sources, 5);
    tables.push({
      title: "Where the orders came from",
      columns: [
        { label: "Source", width: "44%", align: "left" },
        { label: "Orders", width: "17%", align: "right" },
        { label: "Share", width: "16%", align: "right" },
        { label: "EGP", width: "23%", align: "right" },
      ],
      rows: [
        ...head.map((s) => [s.source, formatCount(s.orders), share(s.orders, t.orders), formatCount(s.value)]),
        ...(rest ? [[`Other sources (${rest.count})`, formatCount(rest.orders), share(rest.orders, t.orders), formatCount(rest.value)]] : []),
      ],
    });
  }
  if (t.orders > 0 && summary.bundles.length > 0) {
    tables.push({
      title: "Boxes per order",
      columns: [
        { label: "Boxes in the order", width: "52%", align: "left" },
        { label: "Orders", width: "24%", align: "right" },
        { label: "Share", width: "24%", align: "right" },
      ],
      rows: summary.bundles.map((b) => [b.units === 1 ? "1 box" : `${formatCount(b.units)} boxes`, formatCount(b.orders), share(b.orders, t.orders)]),
    });
  }
  return tables;
}

function reportTables(yesterday: SatoslimSummary, monthToDate: SatoslimSummary, month: string): DailyReportTable[] {
  const tables = breakdownTables(yesterday);
  const m = monthToDate.totals;
  const mr = monthToDate.returns;
  tables.push({
    title: `${month} so far`,
    columns: [
      { label: "Measure", width: "52%", align: "left" },
      { label: "Figure", width: "48%", align: "right" },
    ],
    rows: [
      ["Orders", formatCount(m.orders)],
      ["Units", formatCount(m.units)],
      ["Sales value", formatEgp(m.value)],
      ["Average order", m.orders > 0 ? formatEgp(m.value / m.orders) : "No orders yet"],
      ["Returns", mr.orders > 0 ? `${plural(mr.orders, "order", "orders")} · ${plural(mr.units, "box", "boxes")}` : "None recorded so far"],
    ],
    total: ["Value less returns", formatEgp(Math.max(0, m.value - mr.value))],
  });
  return tables;
}

/** "Friday 5 December 2026" for a YYYY-MM-DD date (calendar date, no time zone involved). */
export function longDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** "December 2026" for a YYYY-MM-DD date. */
export function monthLabel(day: string): string {
  const [y, m] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/** The plain-text line of every governorate and its orders. */
function governorateRows(summary: SatoslimSummary): DailyReportRow[] {
  if (summary.governorates.length === 0) return [];
  return [{ label: "Orders by governorate", value: summary.governorates.map((g) => `${g.governorate} ${formatCount(g.orders)}`).join(" · ") }];
}

function ordersLine(t: { orders: number; units: number; value: number }): string {
  if (t.orders === 0) return "No orders";
  return `${plural(t.orders, "order", "orders")} · ${plural(t.units, "unit", "units")} · ${formatEgp(t.value)}`;
}

function returnsCount(orders: number): string {
  return orders ? formatCount(orders) : "None recorded";
}

function returnsLine(r: { orders: number; units: number; value: number }): string {
  if (r.orders === 0) return "None recorded (or the agency's returns sheet for this day is not loaded yet)";
  return `${plural(r.orders, "order", "orders")} · ${plural(r.units, "unit", "units")} · ${formatEgp(r.value)}`;
}

/**
 * The hours since the order copy last refreshed, when that is long enough to make the figures incomplete.
 * The copy refreshes every two minutes; three hours of silence means yesterday may be missing orders.
 */
export function staleHours(lastSuccessAt: string | null, now: Date): number | null {
  if (!lastSuccessAt) return null;
  const hours = (now.getTime() - new Date(lastSuccessAt).getTime()) / 3_600_000;
  return hours >= 3 ? Math.floor(hours) : null;
}

/**
 * 🔴 The note an email carries when the order copy's last run left a problem in its state (19 Dec 2026 audit): with
 * the read stuck behind deleted order numbers the copy still "succeeds", so the stale test alone mailed "No orders
 * came in" for a day the store may have had orders. Null when the state is clean.
 */
export function syncProblemNote(lastError: string | null | undefined): string | null {
  const text = (lastError ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return `Note: the order copy from Easy Orders reported a problem (${text.replace(/[.\s]+$/, "")}), so these figures may be missing orders.`;
}

export function buildDailyReportContent(input: {
  day: string;
  yesterday: SatoslimSummary;
  monthToDate: SatoslimSummary;
  staleForHours: number | null;
  /** The sync state's last_error, read with the summary. */
  syncError?: string | null;
}): DailyReportContent {
  const { day, yesterday, monthToDate } = input;
  const y = yesterday.totals;
  const net = Math.max(0, y.value - yesterday.returns.value);
  const dateText = longDate(day);
  const month = monthLabel(day);

  const summaryParts = [
    y.orders === 0
      ? `No Satoslim online orders came in on ${dateText}.`
      : `On ${dateText}, ${plural(y.orders, "Satoslim online order", "Satoslim online orders")} came in through the agency's store: ${plural(y.units, "unit", "units")}, worth ${formatEgp(y.value)}.`,
    yesterday.returns.orders === 0
      ? "No returns are recorded for that day."
      : `${plural(yesterday.returns.orders, "order was", "orders were")} returned (${plural(yesterday.returns.units, "unit", "units")}, ${formatEgp(yesterday.returns.value)}).`,
  ];
  if (input.staleForHours !== null) {
    summaryParts.push(
      `Note: the order copy last refreshed ${input.staleForHours} hours ago, so these figures may be missing the latest orders.`,
    );
  }
  const problem = syncProblemNote(input.syncError);
  if (problem) summaryParts.push(problem);

  const rows: DailyReportRow[] = [
    { label: "Orders", value: ordersLine(y) },
    { label: "Returns", value: returnsLine(yesterday.returns) },
    { label: "Value less returns", value: formatEgp(net) },
  ];
  rows.push(...governorateRows(yesterday));
  if (yesterday.sources.length > 0) {
    rows.push({
      label: "Where orders came from",
      value: yesterday.sources
        .map((s) => `${s.source} ${formatCount(s.orders)}`)
        .join(" · "),
    });
  }
  rows.push(
    { label: `${month} so far`, value: ordersLine(monthToDate.totals) },
    { label: `${month} returns so far`, value: returnsLine(monthToDate.returns).replace(" for this day", "") },
  );

  return {
    subject:
      y.orders === 0
        ? `Satoslim online orders · ${dateText}: no orders`
        : `Satoslim online orders · ${dateText}: ${plural(y.orders, "order", "orders")}, ${formatEgp(y.value)}`,
    summary: summaryParts.join(" "),
    periodLabel: dateText,
    amount: formatEgp(y.value),
    reportName: "Daily online orders report",
    rows,
    figures: reportFigures(yesterday),
    tables: reportTables(yesterday, monthToDate, month),
  };
}

// ── The weekly and monthly emails (owner, 10 Dec 2026: "daily, weekly and monthly, the three on the same concept … like
// a sales dashboard in the email, but not complicated and not big") ─────────────────────────────────────────────────

export type SatoslimPeriodKind = "weekly" | "monthly";

/** "+12%", "-5%", "No change", or "New" when the period before had none. */
export function changeText(current: number, previous: number): string {
  if (previous === 0) return current === 0 ? "No change" : "New";
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "No change";
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

/** "22% more orders than", "15% fewer orders than", "the same number of orders as". */
function comparedWith(current: number, previous: number): string {
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return "the same number of orders as";
  return `${Math.abs(pct)}% ${pct > 0 ? "more" : "fewer"} orders than`;
}

/** "Sat 5 Dec" for a YYYY-MM-DD date. */
function shortDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "5 Dec" for a YYYY-MM-DD date. */
function dayMonth(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Every day from `from` to `to`, a day with no orders included as zero. */
function everyDay(summary: SatoslimSummary, from: string, to: string) {
  const byDay = new Map(summary.days.map((d) => [d.day.slice(0, 10), d]));
  const days: Array<{ day: string; orders: number; units: number; value: number }> = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) {
    const found = byDay.get(day);
    days.push({ day, orders: found?.orders ?? 0, units: found?.units ?? 0, value: found?.value ?? 0 });
  }
  return days;
}

/** The month cut into 1–7, 8–14, 15–21, 22–28 and 29 to the end: plain calendar weeks, no week-start question. */
function weeksOfMonth(summary: SatoslimSummary, from: string, to: string) {
  const days = everyDay(summary, from, to);
  const weeks: Array<{ label: string; orders: number; units: number; value: number }> = [];
  for (let start = 0; start < days.length; start += 7) {
    const slice = days.slice(start, start === 28 ? days.length : start + 7);
    if (slice.length === 0) break;
    weeks.push({
      label: `${Number(slice[0].day.slice(8))} to ${dayMonth(slice[slice.length - 1].day)}`,
      orders: slice.reduce((s, d) => s + d.orders, 0),
      units: slice.reduce((s, d) => s + d.units, 0),
      value: slice.reduce((s, d) => s + d.value, 0),
    });
    if (start === 28) break;
  }
  return weeks;
}

const ORDERS_COLUMNS = (first: string): DailyReportTable["columns"] => [
  { label: first, width: "44%", align: "left" },
  { label: "Orders", width: "17%", align: "right" },
  { label: "Units", width: "16%", align: "right" },
  { label: "EGP", width: "23%", align: "right" },
];

/** "Saturday, 5 December to Friday, 11 December 2026" — the week's headline. */
export function weekLabel(from: string, to: string): string {
  const full = longDate(to);
  const start = longDate(from);
  return from.slice(0, 4) === to.slice(0, 4) ? `${start.replace(/ \d{4}$/, "")} to ${full}` : `${start} to ${full}`;
}

export function buildPeriodReportContent(input: {
  kind: SatoslimPeriodKind;
  from: string;
  to: string;
  current: SatoslimSummary;
  previous: SatoslimSummary;
  staleForHours: number | null;
  /** The sync state's last_error, read with the summary. */
  syncError?: string | null;
}): DailyReportContent {
  const { kind, from, to, current, previous } = input;
  const t = current.totals;
  const p = previous.totals;
  const noun = kind === "weekly" ? "week" : "month";
  const label = kind === "weekly" ? weekLabel(from, to) : monthLabel(from);
  const previousName = kind === "weekly" ? "The week before" : monthLabel(shiftDay(from, -1));
  const net = Math.max(0, t.value - current.returns.value);

  const summaryParts = [
    t.orders === 0
      ? `No Satoslim online orders came in during ${label}.`
      : `In ${kind === "weekly" ? "the week of " : ""}${label}, ${plural(t.orders, "Satoslim online order", "Satoslim online orders")} came in through the agency's store: ${plural(t.units, "unit", "units")}, worth ${formatEgp(t.value)}.`,
    p.orders === 0
      ? `There were no orders in the ${noun} before to compare with.`
      : `That is ${comparedWith(t.orders, p.orders)} the ${noun} before (${plural(p.orders, "order", "orders")}).`,
    current.returns.orders === 0
      ? `No returns are recorded for the ${noun}.`
      : `${plural(current.returns.orders, "order was", "orders were")} returned (${plural(current.returns.units, "unit", "units")}, ${formatEgp(current.returns.value)}).`,
  ];
  if (input.staleForHours !== null) {
    summaryParts.push(`Note: the order copy last refreshed ${input.staleForHours} hours ago, so these figures may be missing the latest orders.`);
  }
  const problem = syncProblemNote(input.syncError);
  if (problem) summaryParts.push(problem);

  const tables: DailyReportTable[] = [];
  tables.push({
    title: kind === "weekly" ? "Compared with the week before" : `Compared with ${previousName}`,
    columns: [
      { label: "Measure", width: "34%", align: "left" },
      { label: kind === "weekly" ? "This week" : monthLabel(from).split(" ")[0], width: "24%", align: "right" },
      { label: kind === "weekly" ? "Week before" : previousName.split(" ")[0], width: "24%", align: "right" },
      { label: "Change", width: "18%", align: "right" },
    ],
    rows: [
      ["Orders", formatCount(t.orders), formatCount(p.orders), changeText(t.orders, p.orders)],
      ["Units", formatCount(t.units), formatCount(p.units), changeText(t.units, p.units)],
      ["Sales value (EGP)", formatCount(t.value), formatCount(p.value), changeText(t.value, p.value)],
      // A returns figure is never a bare zero: the agency's sheet may simply not be loaded (rule 22).
      ["Returns", returnsCount(current.returns.orders), returnsCount(previous.returns.orders), current.returns.orders || previous.returns.orders ? changeText(current.returns.orders, previous.returns.orders) : "None recorded"],
    ],
  });
  if (kind === "weekly") {
    const days = everyDay(current, from, to);
    tables.push({
      title: "Day by day",
      columns: ORDERS_COLUMNS("Day"),
      rows: days.map((d) => [shortDay(d.day), formatCount(d.orders), formatCount(d.units), formatCount(d.value)]),
      total: ["The week", formatCount(t.orders), formatCount(t.units), formatCount(t.value)],
    });
  } else {
    tables.push({
      title: "Week by week",
      columns: ORDERS_COLUMNS("Days"),
      rows: weeksOfMonth(current, from, to).map((w) => [w.label, formatCount(w.orders), formatCount(w.units), formatCount(w.value)]),
      total: ["The month", formatCount(t.orders), formatCount(t.units), formatCount(t.value)],
    });
  }
  tables.push(...breakdownTables(current));

  return {
    subject:
      t.orders === 0
        ? `Satoslim online orders · ${kind === "weekly" ? "week of " : ""}${label}: no orders`
        : `Satoslim online orders · ${kind === "weekly" ? "week of " : ""}${label}: ${plural(t.orders, "order", "orders")}, ${formatEgp(t.value)}`,
    summary: summaryParts.join(" "),
    periodLabel: label,
    amount: formatEgp(t.value),
    reportName: kind === "weekly" ? "Weekly online orders report" : "Monthly online orders report",
    rows: [
      { label: "Orders", value: ordersLine(t) },
      { label: `${previousName}`, value: ordersLine(p) },
      { label: "Returns", value: returnsLine(current.returns).replace(" for this day", "") },
      { label: "Value less returns", value: formatEgp(net) },
      ...governorateRows(current),
    ],
    figures: reportFigures(current, noun),
    tables,
  };
}

/**
 * The period a weekly or monthly email covers on a Cairo day, or null when that email is not due that day:
 * weekly on a Saturday, about the Saturday-to-Friday week that just ended; monthly on the 1st, about the month before.
 * Each with the period before it, for the comparison.
 */
export function satoslimPeriodDue(kind: SatoslimPeriodKind, today: string): { from: string; to: string; previousFrom: string; previousTo: string } | null {
  const [y, m, d] = today.split("-").map(Number);
  if (kind === "weekly") {
    if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 6) return null;
    return { from: shiftDay(today, -7), to: shiftDay(today, -1), previousFrom: shiftDay(today, -14), previousTo: shiftDay(today, -8) };
  }
  if (d !== 1) return null;
  const to = shiftDay(today, -1);
  const from = monthStart(to);
  const previousTo = shiftDay(from, -1);
  return { from, to, previousFrom: monthStart(previousTo), previousTo };
}
