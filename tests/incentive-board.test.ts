import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "../src/lib/auth/permissions.ts";
import {
  DEFAULT_BOARD_SORT,
  EMPTY_BOARD_FILTERS,
  closingInView,
  earnsIncentive,
  repsInView,
  sortReps,
  sumClosing,
  type BoardRep,
  type ClosingCell,
  type IncentiveBoardData,
} from "../src/lib/incentives/incentive-board.ts";
import { boardSemesters, buildIncentiveBoard, closingCells, placeOptions } from "../src/lib/incentives/incentive-board-page.ts";
import { scoreBoardRep } from "../src/lib/incentives/incentive-board-score.ts";
import { calculatePediaSplitIncentive } from "../src/lib/incentives/pedia-split.ts";
import { calculateIncentive2026 } from "../src/lib/incentives/scheme-2026.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";
import type { SalesSeat } from "../src/lib/sales/seat-hierarchy.ts";
import { totalRows } from "../src/lib/sales/vs-target.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Incentives board (owner, 24 Dec 2026): every rep's sales, target and achievement month by month, the
 * semester so far and the incentive in EGP, with filters. A rep's row is the rep's own Incentive tab, and a
 * line's figure is the published closing.
 */
const PERIODS = ["2026-07", "2026-08", "2026-09"];
const saleRow = (period: string, salesValue: number, targetValue: number, productCode = "P1") => ({ hrId: "X-1", period, productCode, salesValue, targetValue, territory: "Area One" });

const score = (over: Partial<Parameters<typeof scoreBoardRep>[0]> = {}) =>
  scoreBoardRep({
    held: PERIODS,
    hireDate: "2025-01-01",
    line: "CNS",
    months: {},
    openTargets: [],
    payslips: [],
    periods: PERIODS,
    publishedForLine: new Set(PERIODS),
    rows: PERIODS.map((period) => saleRow(period, 100_000, 100_000)),
    salary: { baseSalary: 10_000 },
    semester: "2026-S2",
    todayPeriod: "2026-10",
    ...over,
  });

function boardRep(name: string, over: Partial<BoardRep> = {}): BoardRep {
  return {
    achievement: 0.5, areaNames: ["Area One"], areaPairs: ["cns|A1"], hasPhoto: false, hrId: name, incentive: { fullAmount: 14_000, payoutEgp: 0, payoutPercentage: 0, split: null },
    incentiveMissing: null, lineCode: "cns", lineLabel: "CNS", managerKey: "m-1", managerLabel: "Manager One", months: [], name, salaryNote: null, sales: 0, target: 0, ...over,
  };
}

export async function runIncentiveBoardTests() {
  // ── One rep: the owner's own example, 100,000 of 200,000 is 50% ─────────────────────────────
  const half = score({ rows: [saleRow("2026-07", 100_000, 200_000), saleRow("2026-08", 200_000, 200_000), saleRow("2026-09", 0, 200_000)] });
  assert.deepEqual(half.months.map((month) => month.achievement), [0.5, 1, 0], "each month is its own sales over its own target");
  assert.deepEqual([half.sales, half.target, half.achievement], [300_000, 600_000, 0.5], "HEADLINE: the semester is the sums divided, never the average of the months");
  assert.equal(half.incentive?.payoutEgp, 0, "under 90% pays nothing");

  // ── The EGP is the locked curve's, not a copy of it ─────────────────────────────────────────
  const paid = score({ rows: PERIODS.map((period) => saleRow(period, 110_000, 100_000)) });
  const curve = calculateIncentive2026({ achievementPercent: (330_000 / 300_000) * 100, baseSalary: 10_000 });
  assert.equal(paid.incentive?.payoutEgp, curve.payoutAmount, "the value in EGP is the scheme's own answer");
  assert.equal(paid.incentive?.fullAmount, 14_000, "two months of basic salary, basic being 70% of base");
  assert.ok(curve.payoutAmount > 14_000, "PREMISE: 110% pays more than the full amount");

  // ── Pedia is paid in two halves ─────────────────────────────────────────────────────────────
  const pediaRows = [saleRow("2026-07", 95_000, 100_000, "GU001"), saleRow("2026-07", 380_000, 500_000, "LA001")];
  const pedia = score({ line: "Pedia", rows: pediaRows });
  const expected = calculatePediaSplitIncentive({ baseSalary: 10_000, satoAchievementPercent: 95, totalAchievementPercent: (475_000 / 600_000) * 100 });
  assert.equal(expected.satoHalfWithheld, true, "PREMISE: 95% on Sato with the total at 79.2% withholds the Sato half");
  assert.equal(pedia.incentive?.payoutEgp, 0);
  assert.equal(pedia.incentive?.split?.satoHalfWithheld, true, "and the board says why");
  assert.equal(score({ line: "CNS", rows: pediaRows }).incentive?.split, null, "no other line is split");

  // ── A month that was not the rep's ──────────────────────────────────────────────────────────
  const joined = score({ held: ["2026-09"], hireDate: "2026-09-01", rows: [saleRow("2026-07", 0, 100_000), saleRow("2026-08", 0, 100_000), saleRow("2026-09", 90_000, 100_000)] });
  assert.deepEqual(joined.months.map((month) => month.state), ["target_only", "target_only", "own"], "another person's month is named as one, never shown as the rep's 0%");
  assert.equal(joined.achievement, 0.3, "and its target still counts: the whole semester's target");
  // ── A month still to be published: its target counts and its sales are left empty ───────────
  const late = score({ held: ["2026-07", "2026-08"], openTargets: [saleRow("2026-09", 0, 100_000)], publishedForLine: new Set(["2026-07", "2026-08"]), rows: [saleRow("2026-07", 110_000, 100_000), saleRow("2026-08", 110_000, 100_000)] });
  assert.deepEqual(late.months[2], { achievement: null, period: "2026-09", sales: 0, state: "open", target: 100_000 }, "the month shows its target and no percentage, never 0%");
  assert.deepEqual([late.sales, late.target], [220_000, 300_000], "HEADLINE: two months' sales over the whole semester's target");
  assert.equal(late.incentive?.payoutEgp, 0, "and the EGP follows it: 110% of two months is 73.3% of the semester");
  const none = score({ held: ["2026-07"], publishedForLine: new Set(PERIODS), rows: [saleRow("2026-07", 1, 2)] });
  assert.equal(none.months[2].state, "none", "a published month that is not the rep's is a dash");

  // ── What cannot be worked out is said, never printed as EGP 0 ───────────────────────────────
  assert.deepEqual([score({ rows: [] }).incentive, score({ rows: [] }).incentiveMissing], [null, "No target yet"]);
  assert.deepEqual([score({ salary: { baseSalary: 0 } }).incentive, score({ salary: { baseSalary: 0 } }).incentiveMissing], [null, "No salary on file"]);

  // ── A finished semester uses the chosen month's payslip; a running one today's salary ────────
  const payslips = [{ baseSalary: 8_000, line: "CNS", month: 12, year: 2026 }];
  const finished = score({ months: { "2026-S2": "2026-12" }, payslips, todayPeriod: "2027-02" });
  assert.equal(finished.incentive?.fullAmount, 11_200, "the December payslip, not the raise after it");
  assert.equal(score({ months: { "2026-S2": "2026-12" }, payslips }).incentive?.fullAmount, 14_000, "a running semester ignores the choice");

  // ── The closing adds up exactly as the Monthly Closing's own total does ─────────────────────
  const closingRow = (period: string, areaCode: string, actualValue: number, targetValue: number | null, over: Partial<AchievementRow> = {}) =>
    ({ actualUnits: 0, actualValue, areaCode, dmHrId: "M-1", dmSeatId: "SEAT-DM-1", hasActual: true, hasTarget: targetValue !== null, isOther: false, lineCode: "cns", period, productCode: "P1", repHrId: "X-1", repSeatId: "S-1", targetValue, ...over }) as unknown as AchievementRow;
  const seats = new Map<string, SalesSeat>([
    ["SEAT-DM-1", { isOtherPseudoDm: false, lineCode: "cns", occupantHrId: "M-1", parentSeatId: null, regionName: "Cairo", seatId: "SEAT-DM-1", tier: "DM" }],
    ["SEAT-DM-2", { isOtherPseudoDm: false, lineCode: "cns", occupantHrId: null, parentSeatId: null, regionName: "Giza", seatId: "SEAT-DM-2", tier: "DM" }],
  ]);
  const rows = [
    closingRow("2026-07", "A1", 100, 200), closingRow("2026-07", "A1", 40, 50, { productCode: "P2" }),
    closingRow("2026-07", "A2", 70, null, { dmHrId: null, dmSeatId: "SEAT-DM-2" }), closingRow("2026-08", "A1", 500, null), closingRow("2026-09", "A2", -20, 100),
  ];
  const cells = closingCells(rows, seats);
  const closing = sumClosing(cells);
  const engine = totalRows(rows);
  assert.ok(engine.achievementValue !== null && Math.abs(engine.achievementValue - 190 / 350) < 1e-12, "PREMISE: August carries no target, so its 500 is not graded");
  assert.deepEqual([closing.achievement, closing.sales, closing.target], [engine.achievementValue, engine.actualValue, engine.targetValue], "HEADLINE: the browser's total is totalRows' total");
  assert.equal(closing.months.get("2026-08")?.achievement, null, "a month with no target has no percentage, never 0%");
  assert.deepEqual([...new Set(cells.map((cell) => cell.managerKey))].sort(), ["m-1", "seat:SEAT-DM-2"], "an empty district keeps its own name instead of joining another manager");

  const opened = sumClosing([...cells, ...closingCells([closingRow("2026-10", "A1", 0, 350)], seats, true)]);
  assert.deepEqual([opened.sales, opened.target, opened.achievement], [closing.sales, closing.target + 350, 190 / 700], "HEADLINE: a line's semester is over its whole target too");
  assert.deepEqual(opened.months.get("2026-10"), { achievement: null, published: "none", sales: 0, target: 350 }, "with the open month left empty");
  const partly = sumClosing([{ areaCode: "A1", lineCode: "cns", managerKey: "m-1", period: "2026-10", sales: 50, target: 100 }, { areaCode: "A1", lineCode: "pedia", managerKey: "m-1", open: true, period: "2026-10", sales: 0, target: 100 }]);
  assert.deepEqual([partly.months.get("2026-10")?.published, partly.achievement], ["some", 0.25], "a month one line has published says so in the total");

  // ── Areas and bricks ────────────────────────────────────────────────────────────────────────
  const places = placeOptions({
    areaNames: new Map([["UE7", "Qena 1"], ["UE8", "Qena 2"], ["A1", "Area One"]]),
    bricks: [{ areaCode: "UE8", brickId: "B-1", name: "Brick One" }, { areaCode: "ZZ", brickId: "B-2", name: "No rep area" }],
    seatAreas: [{ areaCode: "UE7", lineCode: "cns", repSeatId: "S" }, { areaCode: "UE8", lineCode: "cns", repSeatId: "S" }, { areaCode: "UE7", lineCode: "pedia", repSeatId: "P" }, { areaCode: "UE8", lineCode: "pedia", repSeatId: "Q" }],
  });
  assert.deepEqual(places.areas.find((area) => area.label === "Qena")?.pairs, ["cns|UE7", "cns|UE8"], "CNS has one Qena, so the choice holds both codes");
  assert.deepEqual(places.areas.map((area) => area.label), ["Qena", "Qena 1", "Qena 2"], "and Pedia keeps its two");
  assert.deepEqual(places.bricks.map((brick) => [brick.label, brick.pairs]), [["Brick One", ["cns|UE7", "cns|UE8", "pedia|UE8"]]], "a brick finds the area that holds it on each line; a brick in no rep's area is not offered");

  // ── The filters ─────────────────────────────────────────────────────────────────────────────
  const earning = { fullAmount: 14_000, payoutEgp: 9_000, payoutPercentage: 64, split: null };
  const cell = (over: Partial<ClosingCell>): ClosingCell => ({ areaCode: "A1", lineCode: "cns", managerKey: "m-1", period: "2026-07", sales: 1, target: 1, ...over });
  const data = {
    areas: [{ label: "Area One", pairs: ["cns|A1"], value: "Area One" }, { label: "Area Two", pairs: ["pedia|A2"], value: "Area Two" }],
    bricks: [{ label: "Brick Two", pairs: ["pedia|A2"], value: "B-2" }],
    closing: [cell({}), cell({ areaCode: "A2", lineCode: "pedia", managerKey: "m-2" })],
    reps: [boardRep("Amal First", { incentive: earning }), boardRep("Basma Second", { areaPairs: ["pedia|A2"], lineCode: "pedia", managerKey: "m-2" }), boardRep("Dina Third", { achievement: null, incentive: null, incentiveMissing: "No target yet" })],
  } as unknown as IncentiveBoardData;
  const names = (over: Partial<typeof EMPTY_BOARD_FILTERS>) => repsInView(data, { ...EMPTY_BOARD_FILTERS, ...over }).map((rep) => rep.name.split(" ")[0]);
  assert.deepEqual(names({}), ["Amal", "Basma", "Dina"]);
  assert.deepEqual(names({ show: "earning" }), ["Amal"], "incentive achievers");
  assert.deepEqual(names({ show: "not_earning" }), ["Basma", "Dina"]);
  assert.deepEqual(names({ line: "pedia" }), ["Basma"]);
  assert.deepEqual(names({ manager: "m-2" }), ["Basma"]);
  assert.deepEqual(names({ area: "Area Two" }), ["Basma"]);
  assert.deepEqual(names({ brick: "B-2" }), ["Basma"]);
  assert.deepEqual(names({ area: "Area One", brick: "B-2" }), [], "two filters both apply");
  assert.deepEqual(names({ query: "third dina" }), ["Dina"], "a name in any order");
  assert.equal(closingInView(data, { ...EMPTY_BOARD_FILTERS, brick: "B-2" }).length, 1, "the line figures follow the place filters");
  assert.equal(closingInView(data, { ...EMPTY_BOARD_FILTERS, query: "amal", show: "earning" }).length, 2, "and never a filter about people: a closing is not cut to the reps who earn");
  assert.equal(data.reps.filter(earnsIncentive).length, 1);

  // ── Sorting ─────────────────────────────────────────────────────────────────────────────────
  const mixed = [boardRep("C", { achievement: null }), boardRep("B", { achievement: 0.2 }), boardRep("A", { achievement: 0.9 })];
  assert.deepEqual(sortReps(mixed, DEFAULT_BOARD_SORT).map((rep) => rep.name), ["A", "B", "C"], "best first");
  assert.deepEqual(sortReps(mixed, { direction: "asc", key: "achievement" }).map((rep) => rep.name), ["B", "A", "C"], "a rep with no figure is last both ways");

  // ── Which semesters ─────────────────────────────────────────────────────────────────────────
  assert.deepEqual(boardSemesters("2026-12"), ["2026-S2"], "Semester 1 2026 was paid on earlier rules and is not opened");
  assert.deepEqual(boardSemesters("2027-08"), ["2027-S2", "2027-S1", "2026-S2"]);

  // ── Super Admin only, refused before a read ─────────────────────────────────────────────────
  for (const role of ["CEO", "SFE Manager", "National Sales Manager", "Medical Rep"] as const) {
    await assert.rejects(
      buildIncentiveBoard({ hrId: "X-1", loginId: "X-1", role, scope: "company", source: "session" } as unknown as AccessContext),
      /^Error: Forbidden: the Incentives board is for the Super Admin only/,
      `${role} is refused by the loader itself, not only by the page`,
    );
  }
  const page = stripComments(readFileSync("app/(admin)/sales/incentives/page.tsx", "utf8"));
  assert.match(page, /access\.role !== "Super Admin"/, "the page asks too");
  assert.match(page, /assertPermission\(access, "incentive", "read"\)/, "and a locked Incentive module locks it");
  const loader = stripComments(readFileSync("src/lib/incentives/incentive-board-page.ts", "utf8"));
  assert.doesNotMatch(loader, /recordShownIncentive|\.insert\(|\.update\(|\.upsert\(/, "opening the board stores nothing");
}
