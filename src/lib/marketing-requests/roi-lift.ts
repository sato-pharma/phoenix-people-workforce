// Marketing ROI Report — "Extra sales": did the paid pharmacies sell more than similar ones?
//
// The ROI figures count every sale a target pharmacy makes after the pay date, the ones it was already
// making included. This view compares instead (public.phx_marketing_sales_lift): what the target pharmacies
// sold of the promoted products before and after the pay month, against what similar pharmacies did over the
// same months. It is a second look and nothing more: no ROI verdict reads it, and it never blocks a request.
//
// Pure: the query's rows in, the screen's figures out. Everything is EGP; units of different products are
// never added.

/** Months each side of the pay month that make a full comparison. */
export const LIFT_WINDOW_MONTHS = 3;

export type SalesLiftRaw = {
  spend: Array<{ payMonth: string; months: number; requests: number; cost: number }>;
  pairs: Array<{ payMonth: string; before: number; after: number; expected: number }>;
};

export type SalesLiftRow = {
  /** "YYYY-MM", the month the requests were paid. */
  payMonth: string;
  /** Months compared each side, up to LIFT_WINDOW_MONTHS. */
  months: number;
  requests: number;
  cost: number;
  before: number;
  after: number;
  expected: number;
  /** after − expected: what these pharmacies sold beyond similar ones. */
  extra: number;
};

export type SalesLift = {
  lastPeriod: string;
  rows: SalesLiftRow[];
  total: Omit<SalesLiftRow, "payMonth" | "months">;
  /** Pharmacy and product pairs paid for, and how many of them sold anything in the months compared. */
  pairs: number;
  pairsWithSales: number;
};

function amount(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function buildSalesLift(raw: Partial<SalesLiftRaw> | null | undefined, lastPeriod: string): SalesLift {
  const rows = new Map<string, SalesLiftRow>();
  for (const month of raw?.spend ?? []) {
    rows.set(month.payMonth, {
      after: 0,
      before: 0,
      cost: amount(month.cost),
      expected: 0,
      extra: 0,
      months: amount(month.months),
      payMonth: month.payMonth,
      requests: amount(month.requests),
    });
  }
  let pairs = 0;
  let pairsWithSales = 0;
  for (const pair of raw?.pairs ?? []) {
    const row = rows.get(pair.payMonth);
    if (!row) continue;
    pairs += 1;
    if (amount(pair.before) !== 0 || amount(pair.after) !== 0) pairsWithSales += 1;
    row.before += amount(pair.before);
    row.after += amount(pair.after);
    row.expected += amount(pair.expected);
  }
  const ordered = [...rows.values()]
    .map((row) => ({ ...row, extra: row.after - row.expected }))
    .sort((a, b) => b.payMonth.localeCompare(a.payMonth));
  const total = ordered.reduce(
    (sum, row) => ({
      after: sum.after + row.after,
      before: sum.before + row.before,
      cost: sum.cost + row.cost,
      expected: sum.expected + row.expected,
      extra: sum.extra + row.extra,
      requests: sum.requests + row.requests,
    }),
    { after: 0, before: 0, cost: 0, expected: 0, extra: 0, requests: 0 },
  );
  return { lastPeriod, pairs, pairsWithSales, rows: ordered, total };
}

/** The answer in one sentence, before any table. */
export function salesLiftSentence(lift: SalesLift, money: (value: number) => string): string {
  if (lift.total.requests === 0) return "No paid request has a published month of sales to compare yet.";
  if (lift.pairsWithSales === 0) return "The paid pharmacies have no distributor sales of the promoted products yet.";
  const size = money(Math.abs(lift.total.extra));
  if (Math.round(lift.total.extra) === 0) return "The paid pharmacies sold the same as similar pharmacies.";
  return lift.total.extra > 0
    ? `The paid pharmacies sold EGP ${size} more than similar pharmacies would have.`
    : `No extra sales yet: the paid pharmacies sold EGP ${size} less than similar pharmacies would have.`;
}
