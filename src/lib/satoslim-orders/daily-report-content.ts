/**
 * The words and figures of the Satoslim daily email (owner, 6 Dec 2026: "a daily email to the CEO, CC Ahmad
 * Al-Marawi, CC Hussam Rida, of the daily orders and the murtajat"). Pure: no server import, so the tests load it.
 *
 * Sent at 08:30 Cairo about YESTERDAY, with the month so far beside it. Returns come from the agency's daily
 * sheet loaded on the Satoslim page — Easy Orders itself records none — so a day with no returns says so in
 * words that also cover "the sheet was not loaded", never as a bare zero.
 */

import { formatCount, formatEgp, liveOrdersNote, type SatoslimSummary } from "./summary-shape";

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

function reportFigures(yesterday: SatoslimSummary): DailyReportFigure[] {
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
      ? { label: "Returns", value: "None", note: "Recorded, or the day's sheet is not loaded yet" }
      : { label: "Returns", value: formatCount(r.orders), note: `${plural(r.units, "box", "boxes")} · ${formatEgp(r.value)}` },
  ];
}

function reportTables(yesterday: SatoslimSummary, monthToDate: SatoslimSummary, month: string): DailyReportTable[] {
  const tables: DailyReportTable[] = [];
  const t = yesterday.totals;
  if (t.orders > 0 && yesterday.governorates.length > 0) {
    const { head, rest } = headAndRest(yesterday.governorates, 6);
    tables.push({
      title: "Where the buyers are",
      columns: [
        { label: "Governorate", width: "44%", align: "left" },
        { label: "Orders", width: "17%", align: "right" },
        { label: "Units", width: "16%", align: "right" },
        { label: "EGP", width: "23%", align: "right" },
      ],
      rows: [
        ...head.map((g) => [g.governorate, formatCount(g.orders), formatCount(g.units), formatCount(g.value)]),
        ...(rest ? [[`Other governorates (${rest.count})`, formatCount(rest.orders), formatCount(rest.units), formatCount(rest.value)]] : []),
      ],
      total: ["All governorates", formatCount(t.orders), formatCount(t.units), formatCount(t.value)],
    });
  }
  if (t.orders > 0 && yesterday.sources.length > 0) {
    const { head, rest } = headAndRest(yesterday.sources, 5);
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
  if (t.orders > 0 && yesterday.bundles.length > 0) {
    tables.push({
      title: "Boxes per order",
      columns: [
        { label: "Boxes in the order", width: "52%", align: "left" },
        { label: "Orders", width: "24%", align: "right" },
        { label: "Share", width: "24%", align: "right" },
      ],
      rows: yesterday.bundles.map((b) => [b.units === 1 ? "1 box" : `${formatCount(b.units)} boxes`, formatCount(b.orders), share(b.orders, t.orders)]),
    });
  }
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

function ordersLine(t: { orders: number; units: number; value: number }): string {
  if (t.orders === 0) return "No orders";
  return `${plural(t.orders, "order", "orders")} · ${plural(t.units, "unit", "units")} · ${formatEgp(t.value)}`;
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

export function buildDailyReportContent(input: {
  day: string;
  yesterday: SatoslimSummary;
  monthToDate: SatoslimSummary;
  staleForHours: number | null;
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

  const rows: DailyReportRow[] = [
    { label: "Orders", value: ordersLine(y) },
    { label: "Returns", value: returnsLine(yesterday.returns) },
    { label: "Value less returns", value: formatEgp(net) },
  ];
  if (yesterday.governorates.length > 0) {
    rows.push({
      label: "Top governorates",
      value: yesterday.governorates
        .slice(0, 3)
        .map((g) => `${g.governorate} ${formatCount(g.orders)}`)
        .join(" · "),
    });
  }
  if (yesterday.sources.length > 0) {
    rows.push({
      label: "Where orders came from",
      value: yesterday.sources
        .slice(0, 4)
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
    rows,
    figures: reportFigures(yesterday),
    tables: reportTables(yesterday, monthToDate, month),
  };
}
