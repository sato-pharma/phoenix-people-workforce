/**
 * Production Planner — when each raw material has to be ordered, from what really sells.
 *
 * The reorder alarm (alarm.ts) counts BATCHES: it speaks when stock covers about one more. A batch is a
 * different length of time for every product. On the July to November 2026 closings a batch of Ivyronc
 * lasts about seven weeks and a batch of Saginkgo about six days, so the same threshold is a comfortable
 * warning on one and no warning at all on the other.
 *
 * This is the textbook reorder point (demand over the delivery time, plus safety stock) said as DATES:
 *
 *   lasts until  = today + batches in stock ÷ batches sold a day
 *   order by     = lasts until − delivery time − safety days
 *
 * ── What it leaves out, and the screen says so ──────────────────────────────────────────────────
 *
 * It counts RAW MATERIAL only. Finished boxes already made and waiting for sale are not in Phoenix, so
 * the real date is that much later, never earlier. Free samples are not in the sales figure either.
 *
 * It changes nothing else: the reorder email keeps its own threshold.
 */
import { formatQty, QTY_SCALE } from "./rules";

export type MonthlySale = {
  /** "YYYY-MM", a month whose closing is published. */
  readonly period: string;
  /** Boxes sold in it, as the closing counts them. */
  readonly units: number;
};

export type OrderTimingStatus = "out_of_stock" | "order_now" | "order_soon" | "enough" | "no_delivery_time";

export type OrderTimingLine = {
  readonly status: OrderTimingStatus;
  /** Whole days the stock lasts at the present pace, never above `ORDER_TIMING_CEILING_DAYS`. */
  readonly daysLeft: number;
  readonly lastsUntil: string;
  /** Null when the delivery time has never been entered. */
  readonly orderBy: string | null;
  /** How many days ago `orderBy` was. Zero when it is today or still ahead. */
  readonly daysLate: number;
};

/** How many closings the pace is averaged over. Fewer when fewer are published. */
export const ORDER_TIMING_MONTHS = 6;
/** The safety days before a saved figure exists; the column carries the same default. */
export const ORDER_TIMING_SAFETY_DAYS = 30;
/** An order due inside this many days is shown as "soon". */
export const ORDER_SOON_DAYS = 30;
/** Past this the screen says "more than five years": a date in 2061 is noise, not a plan. */
export const ORDER_TIMING_CEILING_DAYS = 1825;

const DAY_MS = 86_400_000;
/** Average days in a month, times 10,000, so the division stays in whole numbers. */
const DAYS_PER_MONTH_E4 = BigInt(304_375);
const E4 = BigInt(10_000);
const UNIT_SCALE = 1_000;
const ZERO = BigInt(0);

export function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Batches sold a month, in micro-batches, averaged over the months given. Null when there is nothing to
 * divide by.
 *
 * A month with no sale still counts as a month: leaving it out would answer "how much when it sells".
 */
export function batchesSoldPerMonthMicro(months: readonly MonthlySale[], boxesPerBatch: bigint): bigint | null {
  if (months.length === 0 || boxesPerBatch <= ZERO) return null;
  const total = months.reduce(
    (sum, month) => sum + BigInt(Math.round(Math.max(0, month.units) * UNIT_SCALE)),
    ZERO,
  );
  if (total <= ZERO) return null;
  return (total * QTY_SCALE) / (BigInt(UNIT_SCALE) * BigInt(months.length) * boxesPerBatch);
}

/** Average boxes sold a month, whole. */
export function boxesSoldPerMonth(months: readonly MonthlySale[]): number {
  if (months.length === 0) return 0;
  return Math.round(months.reduce((sum, month) => sum + Math.max(0, month.units), 0) / months.length);
}

/** Batches for a reader: cut, never rounded up, so 0.78 of a batch is not shown as 0.8 of one. */
export function shownBatches(micro: bigint, decimals: 1 | 2): string {
  const step = QTY_SCALE / BigInt(decimals === 1 ? 10 : 100);
  return formatQty((micro / step) * step);
}

export function orderTimingFor(input: {
  readonly coverRunsMicro: bigint;
  readonly batchesPerMonthMicro: bigint;
  readonly leadTimeDays: number | null;
  readonly safetyDays: number;
  readonly today: string;
}): OrderTimingLine {
  const cover = input.coverRunsMicro > ZERO ? input.coverRunsMicro : ZERO;
  const pace = input.batchesPerMonthMicro > ZERO ? input.batchesPerMonthMicro : BigInt(1);
  // Floored: a part of a day is not a day the factory can still work.
  const rawDays = (cover * DAYS_PER_MONTH_E4) / (pace * E4);
  const daysLeft = rawDays > BigInt(ORDER_TIMING_CEILING_DAYS) ? ORDER_TIMING_CEILING_DAYS : Number(rawDays);
  const lastsUntil = addDays(input.today, daysLeft);

  if (input.leadTimeDays === null) {
    return {
      daysLate: 0,
      daysLeft,
      lastsUntil,
      orderBy: null,
      status: cover === ZERO ? "out_of_stock" : "no_delivery_time",
    };
  }

  const slack = daysLeft - input.leadTimeDays - input.safetyDays;
  const status: OrderTimingStatus =
    cover === ZERO ? "out_of_stock" : slack <= 0 ? "order_now" : slack <= ORDER_SOON_DAYS ? "order_soon" : "enough";
  return {
    daysLate: slack < 0 ? -slack : 0,
    daysLeft,
    lastsUntil,
    orderBy: addDays(input.today, slack),
    status,
  };
}

const RANK: Record<OrderTimingStatus, number> = {
  out_of_stock: 0,
  order_now: 1,
  order_soon: 2,
  no_delivery_time: 3,
  enough: 4,
};

/** The one that cannot wait first; inside a group, the stock that ends first. */
export function sortOrderTiming<Row extends OrderTimingLine & { readonly code: string }>(
  rows: readonly Row[],
): Row[] {
  return [...rows].sort(
    (a, b) => RANK[a.status] - RANK[b.status] || a.daysLeft - b.daysLeft || a.code.localeCompare(b.code),
  );
}
