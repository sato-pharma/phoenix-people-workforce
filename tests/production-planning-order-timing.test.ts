import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  addDays,
  batchesSoldPerMonthMicro,
  boxesSoldPerMonth,
  ORDER_TIMING_CEILING_DAYS,
  orderTimingFor,
  shownBatches,
  sortOrderTiming,
} from "../src/lib/production-planning/order-timing.ts";
import { parseQty } from "../src/lib/production-planning/rules.ts";
import { PP, PP_EN } from "../src/lib/production-planning/strings.ts";

/**
 * Production Planner — when to order, from the published closings.
 *
 * The figures are the July to November 2026 closings, so the two cases that made the tab are the two
 * cases here: Saginkgo sells several batches a month, Ivyronc sells less than one.
 */
const SAGINKGO = [3850, 3186, 4421, 7273, 4517].map((units, index) => ({ period: `2026-${String(index + 7).padStart(2, "0")}`, units }));
const IVYRONC = [3431, 8761, 10644, 9046, 7273].map((units, index) => ({ period: `2026-${String(index + 7).padStart(2, "0")}`, units }));

export function runProductionPlanningOrderTimingTests() {
  const saginkgo = batchesSoldPerMonthMicro(SAGINKGO, BigInt(1000));
  const ivyronc = batchesSoldPerMonthMicro(IVYRONC, BigInt(12_500));
  assert.equal(saginkgo, parseQty("4.6494"), "Saginkgo sells 4.65 batches of 1,000 boxes a month");
  assert.equal(ivyronc, parseQty("0.62648"), "Ivyronc sells 0.63 of a 12,500 bottle batch");
  assert.equal(boxesSoldPerMonth(SAGINKGO), 4649);

  // A month nothing sold in is still a month: dropping it would say how much sells when it sells.
  assert.equal(
    batchesSoldPerMonthMicro([{ period: "2026-10", units: 1000 }, { period: "2026-11", units: 0 }], BigInt(1000)),
    parseQty("0.5"),
  );
  assert.equal(batchesSoldPerMonthMicro([], BigInt(1000)), null, "no published month is no pace, never a zero");
  assert.equal(batchesSoldPerMonthMicro([{ period: "2026-11", units: 0 }], BigInt(1000)), null);
  assert.equal(batchesSoldPerMonthMicro(SAGINKGO, BigInt(0)), null);

  assert.equal(shownBatches(parseQty("0.776699"), 1), "0.7", "cut, never rounded up");
  assert.equal(shownBatches(parseQty("4.6494"), 2), "4.64");

  assert.equal(addDays("2026-12-26", 6), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");

  // One batch left is the alarm's own threshold. It is six days of Saginkgo and 48 of Ivyronc.
  const oneBatch = parseQty("1");
  const today = "2026-12-26";
  const base = { coverRunsMicro: oneBatch, leadTimeDays: 21, safetyDays: 30, today };
  assert.equal(orderTimingFor({ ...base, batchesPerMonthMicro: saginkgo! }).daysLeft, 6);
  assert.equal(orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc! }).daysLeft, 48);

  // Late: 48 days of stock against 21 of delivery and 30 of safety is three days past the last day.
  assert.deepEqual(orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc! }), {
    daysLate: 3,
    daysLeft: 48,
    lastsUntil: "2027-02-12",
    orderBy: "2026-12-23",
    status: "order_now",
  });
  // The last day itself is "now" and not late.
  const lastDay = orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc!, leadTimeDays: 18 });
  assert.equal(lastDay.status, "order_now");
  assert.equal(lastDay.daysLate, 0);
  assert.equal(lastDay.orderBy, today);
  assert.equal(orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc!, leadTimeDays: 17 }).status, "order_soon");
  assert.equal(orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc!, leadTimeDays: 0, safetyDays: 0 }).status, "enough");

  // A delivery time nobody entered gives a run-out date and no order date, never an invented one.
  const unknown = orderTimingFor({ ...base, batchesPerMonthMicro: ivyronc!, leadTimeDays: null });
  assert.equal(unknown.status, "no_delivery_time");
  assert.equal(unknown.orderBy, null);
  assert.equal(unknown.lastsUntil, "2027-02-12");

  // Nothing in stock says so before anything else, delivery time or none.
  const none = { ...base, batchesPerMonthMicro: ivyronc!, coverRunsMicro: BigInt(0) };
  assert.equal(orderTimingFor(none).status, "out_of_stock");
  assert.equal(orderTimingFor({ ...none, leadTimeDays: null }).status, "out_of_stock");

  // 63 batches of a slow product is past the ceiling, not a date in another decade.
  const years = orderTimingFor({ ...base, batchesPerMonthMicro: parseQty("0.5"), coverRunsMicro: parseQty("63") });
  assert.equal(years.daysLeft, ORDER_TIMING_CEILING_DAYS);
  assert.equal(years.status, "enough");

  const row = (code: string, status: "enough" | "order_now" | "no_delivery_time" | "out_of_stock" | "order_soon", daysLeft: number) => ({
    code,
    daysLate: 0,
    daysLeft,
    lastsUntil: today,
    orderBy: today,
    status,
  });
  assert.deepEqual(
    sortOrderTiming([
      row("A", "enough", 5),
      row("B", "no_delivery_time", 1),
      row("C", "order_now", 40),
      row("D", "order_now", 9),
      row("E", "out_of_stock", 0),
      row("F", "order_soon", 60),
    ]).map((entry) => entry.code),
    ["E", "D", "C", "F", "B", "A"],
  );

  // The screen says what the date leaves out, in both languages.
  assert.match(PP_EN.timingLimits, /Finished boxes .* free samples/);
  assert.ok(PP.timingLimits.length > 0);

  // The pace is the published closing's, and the boxes sold go only to a reader with full control.
  const service = readFileSync("src/lib/production-planning/order-timing-service.ts", "utf8");
  assert.match(service, /!isSalesPeriodReleased\(row\.period, row\.lineCode, releaseKeys\)\) continue;/);
  assert.match(service, /monthlySales: showsSales \?/);
  assert.match(service, /boxesPerMonth: showsSales \?/);
  assert.match(service, /const showsSales = data\.level === "full";/);

  // A material with no delivery time has no order date, so the tab carries the one field that gives it one.
  const tab = readFileSync("src/components/production-planning/order-timing-tab.tsx", "utf8");
  assert.match(tab, /leadTimeDays: typed === "" \? null : Number\(typed\), materialId: row\.materialId/);
  assert.match(tab, /onSaved=\{timing\.canWrite \? reload : null\}/, "and only for a reader with full control");

  // And the reorder email keeps its own threshold: this file never reaches the sweep.
  const sweep = readFileSync("src/lib/production-planning/reorder-sweep.ts", "utf8");
  assert.doesNotMatch(sweep, /order-timing/);
}
