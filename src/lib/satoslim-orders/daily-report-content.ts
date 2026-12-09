/**
 * The words and figures of the Satoslim daily email (owner, 6 Dec 2026: "a daily email to the CEO, CC Ahmad
 * Al-Marawi, CC Hussam Rida, of the daily orders and the murtajat"). Pure: no server import, so the tests load it.
 *
 * Sent at 08:30 Cairo about YESTERDAY, with the month so far beside it. Returns come from the agency's daily
 * sheet loaded on the Satoslim page — Easy Orders itself records none — so a day with no returns says so in
 * words that also cover "the sheet was not loaded", never as a bare zero.
 */

import { formatCount, formatEgp, type SatoslimSummary } from "./summary-shape";

export type DailyReportRow = { label: string; value: string };

export type DailyReportContent = {
  subject: string;
  summary: string;
  periodLabel: string;
  amount: string;
  rows: DailyReportRow[];
};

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
  };
}
