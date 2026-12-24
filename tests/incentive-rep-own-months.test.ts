import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { describeOpenTargets, describeOwnMonths, measureRepSemester, repOwnMonths, targetsOfOpenMonths } from "@/lib/incentives/rep-own-months";
import type { AchievementRow } from "@/lib/sales/monthly-targets";
import type { SeatTenure } from "@/lib/sales/seat-tenure-credit";

/**
 * A rep's incentive counts the rep's OWN months against the WHOLE semester's target (owner, 24 Dec 2026).
 *
 * The engine credits a seat's whole history to today's holder. Measured on production that day: 47 of 85 reps
 * were scored on months another person worked, and four of them were shown an incentive they had not earned.
 */
const MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

function row(period: string, seat: string, holderToday: string, actualValue: number, targetValue: number, lineCode = "cns"): AchievementRow {
  return {
    actualUnits: actualValue / 10, actualValue, areaCode: seat, hasActual: true, lineCode, period, productCode: "P1",
    repHrId: holderToday, repSeatId: seat, targetValue,
  } as unknown as AchievementRow;
}

const sum = (rows: readonly AchievementRow[]) => ({
  sales: rows.reduce((total, item) => total + item.actualValue, 0),
  target: rows.reduce((total, item) => total + (item.targetValue ?? 0), 0),
});

export function runIncentiveRepOwnMonthsTests() {
  const tenure: SeatTenure = {
    employment: new Map([
      ["cn-0007", { hireDate: "2026-09-01", lastWorkingDate: null }],
      ["b-171", { hireDate: "2025-01-01", lastWorkingDate: "2026-08-20" }],
      ["b-177", { hireDate: "2026-04-01", lastWorkingDate: null }],
      ["cn-0017", { hireDate: "2026-12-01", lastWorkingDate: null }],
    ]),
    stretches: [
      { effectiveFrom: "2025-01-01", effectiveTo: "2026-09-01", occupantHrId: "B-171", seatId: "SEAT-A" },
      { effectiveFrom: "2026-09-01", effectiveTo: null, occupantHrId: "CN-0007", seatId: "SEAT-A" },
      { effectiveFrom: "2026-04-01", effectiveTo: "2026-10-01", occupantHrId: "B-177", seatId: "SEAT-AI" },
      { effectiveFrom: "2026-10-01", effectiveTo: null, occupantHrId: "B-177", seatId: "SEAT-PD" },
      { effectiveFrom: "2026-12-01", effectiveTo: null, occupantHrId: "CN-0017", seatId: "SEAT-G" },
    ],
  };

  // ── Joined in September: own sales, the whole semester's target ──────────────────────────────
  const seat = MONTHS.map((period) => row(period, "SEAT-A", "CN-0007", 100, 200));
  const joined = repOwnMonths({ hrId: "CN-0007", rows: seat, tenure });
  assert.deepEqual(joined.held, ["2026-09", "2026-10", "2026-11"], "the months the rep held the seat");
  assert.deepEqual(sum(joined.rows), { sales: 300, target: 1000 }, "HEADLINE: three months of own sales against all five months' target");
  assert.deepEqual(sum(seat), { sales: 500, target: 1000 }, "the engine's own rows are not changed: they still give the seat's whole history");
  assert.deepEqual([...new Set(joined.rows.map((item) => item.period))].sort(), MONTHS, "no month drops out of the window, so none reads as missing");
  assert.deepEqual(repOwnMonths({ hrId: "cn0007", rows: seat, tenure }).held, joined.held, "whichever way the HR id is written");

  // ── Changed line in October: each month on the line worked that month, once ──────────────────
  const both = [
    ...MONTHS.map((period) => row(period, "SEAT-PD", "B-177", 90, 200, "pedia")),
    ...MONTHS.slice(0, 3).map((period) => row(period, "SEAT-AI", "B-177", 20, 50, "anti_infective")),
  ];
  const moved = repOwnMonths({ hrId: "B-177", rows: both, tenure });
  assert.deepEqual(moved.held, MONTHS, "every month was worked");
  assert.deepEqual(sum(moved.rows), { sales: 3 * 20 + 2 * 90, target: 3 * 50 + 2 * 200 }, "HEADLINE: the new seat's July to September belong to somebody else");

  // ── Not in the seat yet in any published month ────────────────────────────────────────────────
  const fresh = repOwnMonths({ hrId: "CN-0017", rows: MONTHS.map((period) => row(period, "SEAT-G", "CN-0017", 100, 200)), tenure });
  assert.deepEqual(fresh.held, []);
  assert.deepEqual(sum(fresh.rows), { sales: 0, target: 1000 }, "nobody else's sales, and the target still stands");

  // ── What the tab says ─────────────────────────────────────────────────────────────────────────
  const lines = new Map(MONTHS.map((period) => [period, "CNS"]));
  const note = String(describeOwnMonths({ held: joined.held, lines, windowPeriods: MONTHS }));
  assert.match(note, /September 2026, October 2026, November 2026/, "the own months are named");
  assert.match(note, /target of the whole semester, and reaching it earns the whole incentive/, "with his rule in words");
  assert.equal(
    describeOwnMonths({ held: [], lines, windowPeriods: MONTHS }),
    "No month you worked is published yet, so no sales are counted for you so far. Your sales are measured against the target of the whole semester, and reaching it earns the whole incentive.",
    "with no month yet, the second sentence names the sales instead of pointing at nothing",
  );
  assert.equal(describeOwnMonths({ held: MONTHS, lines, windowPeriods: MONTHS }), null, "a rep who worked them all reads nothing extra");
  const twoLines = new Map(MONTHS.map((period, index) => [period, index < 3 ? "Anti Infective" : "Pedia"]));
  assert.equal(describeOwnMonths({ held: MONTHS, lines: twoLines, windowPeriods: MONTHS }), "Each month counts on the line you worked that month.");

  // ── A month still to be published: its target counts, its sales never leave the server ────────
  const december = targetsOfOpenMonths(
    [row("2026-11", "SEAT-A", "CN-0007", 100, 200), row("2026-12", "SEAT-A", "CN-0007", 77, 400), row("2026-12", "SEAT-A", "CN-0007", 33, 0)],
    (item) => item.period !== "2026-12",
  );
  assert.deepEqual(december.map((item) => [item.period, item.actualValue, item.actualUnits, item.targetValue, item.hasActual]), [["2026-12", 0, 0, 400, false]], "HEADLINE: December arrives as its target alone, the 77 already sold is not in it");
  const shaped = (rows: readonly AchievementRow[]) => rows.map((item) => ({ hrId: item.repHrId, period: item.period, productCode: item.productCode, salesValue: item.actualValue, targetValue: item.targetValue ?? 0, territory: item.areaCode }));
  const openMine = repOwnMonths({ hrId: "CN-0007", rows: december, tenure }).rows;
  const semester = measureRepSemester({ openTargets: shaped(openMine), rows: shaped(joined.rows), semester: "2026-S2" });
  assert.deepEqual([semester.totalSales, semester.totalTarget], [300, 1400], "HEADLINE: the sales so far over the target of all six months");
  assert.equal(measureRepSemester({ openTargets: shaped(openMine), rows: shaped(joined.rows), semester: "2027-S1" }).totalTarget, 0, "never another semester's target");
  assert.equal(
    describeOpenTargets({ openTargets: shaped(openMine), unpublished: ["2026-12"] }),
    "Your achievement is measured on the whole semester's target, December included. The sales of December are added when the closing is published.",
  );
  assert.match(String(describeOpenTargets({ openTargets: shaped(openMine), unpublished: ["2026-11", "2026-12"] })), /No target is set yet for November\.$/, "a month with no target is named");
  assert.equal(describeOpenTargets({ openTargets: [], unpublished: ["2026-12"] }), null);

  // ── The wiring ────────────────────────────────────────────────────────────────────────────────
  const service = readFileSync("src/lib/employee-portal/service.ts", "utf8").replace(/\s+/g, " ");
  assert.ok(service.includes("? measureRepSemester({ openTargets: own.openTargets, rows: own.rows, semester: span.semester })"), "the payout is scored on the own months over the whole semester's target");
  assert.ok(service.includes("? measureOwnSemester(repIncentive, incentiveWindow)"), "on the semester shown");
  assert.ok(service.includes("? measureOwnSemester(repIncentive, runningWindow)"), "and so is the running semester");
  assert.ok(service.includes("(isRep && repIncentive === null)"), "a failed read shows no figure, never the seat's");
  const dashboard = readFileSync("src/components/employee-portal/employee-portal-dashboard.tsx", "utf8");
  assert.equal(dashboard.split("<OwnMonthsNote data={data} />").length - 1, 2, "both tabs say which months count");
}
