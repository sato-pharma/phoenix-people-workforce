import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { trendYearOf, trendYearRole } from "../src/lib/sales/weekly/trend-years.ts";
import { stripComments } from "./support/comment-strip.ts";

/** The weekly sales-value trend follows the year: the newest year drawn is the one in focus, whatever year it is. */
export function runWeeklyTrendYearsTests() {
  // January 2027 beside 2026 and 2025: 2027 is in focus, 2026 recedes, 2025 is neutral.
  assert.deepEqual(["2025", "2026", "2027"].map((year) => trendYearRole(year, "2027")), ["older", "before", "now"]);
  // Until the first week of 2027 is in, 2026 stays the one in focus.
  assert.deepEqual(["2025", "2026"].map((year) => trendYearRole(year, "2026")), ["before", "now"]);
  // One year alone is always in focus.
  assert.equal(trendYearRole("2025", "2025"), "now");

  // A January week whose first day is in December is January's: the sales month decides, the day only without one.
  assert.equal(trendYearOf({ cycleMonth: "2027-01-01", weekStart: "2026-12-30" }), "2027");
  assert.equal(trendYearOf({ cycleMonth: null, weekStart: "2026-12-30" }), "2026");

  // The chart itself names no year, so no January needs an edit.
  const chart = stripComments(readFileSync("src/components/sales/weekly/weekly-dashboard-view-impl.tsx", "utf8"));
  assert.match(chart, /trendYearRole\(year, newestYear\)/, "the chart asks trend-years.ts for each year's role");
  assert.doesNotMatch(chart, /["'`]20[2-9]\d["'`]|v20\d\d|Fill20\d\d/, "the weekly chart names a fixed year again");
}
