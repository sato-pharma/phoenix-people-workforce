import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  assessRep,
  countedMonths,
  visitWindowOf,
  distributeDoubleVisits,
  monthFactsOf,
  monthsBetween,
  splitMonths,
  ownPlanOf,
  ownPlanStart,
  ownVisitsOf,
  ownVisitsStart,
  type AssessmentAchievementRow,
  type AssessmentClosingRow,
  type MonthFacts,
} from "../src/lib/sales/dm-assessment/compute.ts";
import { NO_DOUBLE_VISITS } from "../src/lib/sales/dm-assessment/compute.ts";
import { buildCustomerPivots } from "../src/lib/sales/dm-assessment/compute.ts";
import { buildDmAssessmentWorkbook, dmAssessmentFileName } from "../src/lib/sales/dm-assessment/workbook.ts";
import ExcelJS from "exceljs";
import type { RepCallRate } from "../src/lib/crm/call-rate.ts";
import { groupPlanByTerritory } from "../src/lib/phoenix-crm/report-rules.ts";
import { stripComments } from "./support/comment-strip.ts";

// DM Assessment (owner, 28 Nov 2026): a DM's double visits spread over the reps, and each rep's
// achievement, sales growth per brick and per product, and customers per product over any window —
// INCLUDING the months before the rep was hired, and a brick's sales while it sat under another
// district ("Fayoum and Beni Suef were with Giza … even if other region, and list it").

function row(overrides: Partial<AssessmentClosingRow> & { clientCode: string; productCode: string }): AssessmentClosingRow {
  return {
    distributorCode: "UCP",
    clientName: `Pharmacy ${overrides.clientCode}`,
    clientAddress: "",
    areaCode: "UE9",
    sheetAreaCode: "UE9",
    areaName: "Beni Suef",
    sheetAreaName: "Beni Suef",
    brickId: "BS1",
    brickName: "Beni Suef City",
    productName: overrides.productCode,
    salesValue: 100,
    effectiveUnits: 2,
    qty: 2,
    isDirect: false,
    evenSplitApplied: false,
    includedInClosing: true,
    operationalRegionName: "Upper Egypt 1",
    ...overrides,
  };
}

function achievement(period: string, areaCode: string, productCode: string, actualValue: number, targetValue: number, repHrId: string | null): AssessmentAchievementRow {
  return { period, lineCode: "pedia", areaCode, productCode, actualValue, actualUnits: actualValue / 10, targetValue, repHrId };
}

export async function runDmAssessmentTests(): Promise<void> {
  // ── 1. The two sides growth compares ──────────────────────────────────────
  {
    assert.deepEqual(monthsBetween("2025-11", "2026-02"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
    const hire = splitMonths(["2026-07", "2026-08", "2026-09", "2026-10"], "2026-09-01");
    assert.equal(hire.basis, "hire", "months before the hire month make the comparison before vs since hire");
    assert.deepEqual(hire.before, ["2026-07", "2026-08"]);
    assert.deepEqual(hire.after, ["2026-09", "2026-10"], "the hire month is the rep's own");
    const halves = splitMonths(["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"], "2020-03-01");
    assert.equal(halves.basis, "halves", "hired before the window → the earlier half against the later half");
    assert.deepEqual(halves.before, ["2026-01", "2026-02"]);
    assert.deepEqual(halves.after, ["2026-04", "2026-05"], "equal halves, the middle month of an odd window left out");
    assert.equal(splitMonths(["2026-07"], null).basis, "none", "one month compares nothing");
  }

  // ── 2. A month's closing rows → brick sales and buying pharmacies ─────────
  {
    const facts = monthFactsOf([
      row({ clientCode: "P1", productCode: "AA001", salesValue: 300 }),
      row({ clientCode: "P1", productCode: "AA001", salesValue: -100, qty: -1, effectiveUnits: -1 }),
      row({ clientCode: "P2", productCode: "AA001", salesValue: 50, qty: 2, effectiveUnits: 2 }),
      row({ clientCode: "P2", productCode: "AA001", salesValue: -50, qty: -2, effectiveUnits: -2 }),
      row({ clientCode: "D1", productCode: "AA001", salesValue: 999, isDirect: true }),
      row({ clientCode: "Q1", productCode: "AA001", salesValue: 777, distributorCode: "QM" }),
      row({ clientCode: "X1", productCode: "AA001", salesValue: 555, includedInClosing: false }),
      // A wholesaler: the same customer booked in two areas is a city share, in no brick.
      row({ clientCode: "W1", productCode: "AA001", salesValue: 400 }),
      row({ clientCode: "W1", productCode: "AA001", salesValue: 400, areaCode: "UE1", sheetAreaCode: "UE1", brickId: "MN1" }),
    ]);
    const value = facts.sales.filter((cell) => cell.brickId === "BS1").reduce((sum, cell) => sum + cell.value, 0);
    assert.equal(value, 200, "a direct order, El Qema, a row outside the closing and a wholesaler's share never reach a brick");
    const buyers = facts.buyers.filter((buyer) => buyer.brickId === "BS1").map((buyer) => buyer.key).sort();
    assert.deepEqual(buyers, ["UCP|P1"], "a +2 then −2 pharmacy did not buy; the net-positive one did");
    // His pivot ("Match my sheet", 28 Nov 2026): every pharmacy invoice line counts, returns included.
    const lines = facts.lines.filter((line) => line.brickId === "BS1").reduce((sum, line) => sum + line.lines, 0);
    assert.equal(lines, 4, "four pharmacy invoice lines, the two returns included; direct, El Qema, outside the closing and a wholesaler share never count");
  }

  // ── 3. One rep: Beni Suef, hired in September, the brick under Giza before ──
  {
    const months = ["2026-07", "2026-08", "2026-09", "2026-10"];
    const facts = new Map<string, MonthFacts>(
      months.map((period, index) => [
        period,
        monthFactsOf([
          row({
            clientCode: "P1",
            productCode: "AA001",
            salesValue: index < 2 ? 120 : 175,
            operationalRegionName: index < 2 ? "Giza" : "Upper Egypt 1",
            sheetAreaName: index < 2 ? "Fayoum - Beni Suef" : "Beni Suef",
          }),
          row({ clientCode: index < 2 ? "P2" : "P3", productCode: "AA001", salesValue: 100 }),
        ]),
      ]),
    );
    const achievementRows: AssessmentAchievementRow[] = [
      // Until 2026-08 the Pedia closing reports Beni Suef inside Fayoum (GZ6), under the Giza DM's rep.
      achievement("2026-07", "GZ6", "AA001", 800, 1000, "GZ-REP"),
      achievement("2026-08", "GZ6", "AA001", 900, 1000, "GZ-REP"),
      achievement("2026-09", "UE9", "AA001", 600, 500, "BS-REP"),
      achievement("2026-10", "UE9", "AA001", 400, 500, "BS-REP"),
      achievement("2026-10", "UE1", "AA001", 9999, 1, "OTHER"),
    ];
    const assessHiredOn = (hireDate: string) => assessRep({
      rep: {
        seatId: "SEAT-BS",
        hrId: "BS-REP",
        name: "Beni Suef Rep",
        hireDate,
        areaCodes: ["UE9"],
        areaNames: ["Beni Suef"],
        bricks: [{ brickId: "BS1", brickName: "Beni Suef City", current: true }],
      },
      lineCode: "pedia",
      dmRegionName: "Upper Egypt 1",
      months,
      achievementRows,
      facts,
      productName: (code) => (code === "AA001" ? "Product A" : "Unnamed product"),
      areaName: (code) => (code === "UE9" ? "Beni Suef" : "Fayoum"),
      personName: (hrId) => (hrId === "GZ-REP" ? "Giza Rep" : hrId === "BS-REP" ? "Beni Suef Rep" : "Vacant"),
      doubleVisits: NO_DOUBLE_VISITS,
    });
    const result = assessHiredOn("2026-09-01");
    const hiredAfter = assessHiredOn("2026-11-01");
    assert.equal(hiredAfter.growth.basis, "none", "hired after the window: every month is before hire");
    assert.equal(hiredAfter.growth.total.growth, null, "and nothing after it is no growth, never −100%");
    const july = result.achievement.months[0];
    assert.equal(july.actual, 800, "a month before the split reads the folded area the closing reported");
    assert.match(july.areaLabel, /Fayoum - Beni Suef/, "and names it as the closing did");
    assert.equal(july.repThen, "Giza Rep", "with the rep the closing credited that month");
    assert.equal(july.beforeHire, true);
    assert.equal(result.monthsBeforeHire, 2);
    assert.deepEqual(result.achievement.window, { actual: 2700, target: 3000, pct: 0.9 }, "the window is summed then divided once");
    assert.equal(result.achievement.beforeHire?.pct, 0.85);
    assert.equal(result.achievement.sinceHire?.pct, 1, "another area's row never leaks in");
    assert.equal(result.growth.basis, "hire");
    assert.equal(result.growth.products[0].beforeValue, 850);
    assert.equal(result.growth.products[0].afterValue, 500);
    const brick = result.bricks[0];
    assert.equal(brick.beforeValue, 220);
    assert.equal(brick.afterValue, 275);
    assert.equal(brick.growth, 0.25);
    assert.equal(brick.movedDistrict, true, "a brick booked under Giza in the window is flagged");
    assert.equal(brick.months[0].region, "Giza", "and its month names the district it sat under");
    const customers = result.customers[0];
    assert.equal(customers.windowCustomers, 3, "distinct pharmacies over the window");
    assert.equal(customers.beforeAvg, 2);
    assert.equal(customers.afterAvg, 2);

    // ── 3a. Count of customer, per product, per brick, per rep — the owner's pivot ──
    const pivots = buildCustomerPivots(
      [result, { name: "Vacant", areaNames: ["Fayoum"], customerGrid: [] }, { name: "Asyut Rep", areaNames: ["Assuit 1"], customerGrid: [] }],
      months.length,
    );
    assert.equal(pivots.length, 1, "one pivot per product sold");
    assert.deepEqual(pivots[0].areas.map((area) => area.label), ["Assuit 1", "Beni Suef", "Fayoum"], "areas in name order");
    const beniSuef = pivots[0].areas[1];
    assert.deepEqual(beniSuef.bricks[0].counts, [2, 2, 2, 2], "a brick's month counts that month's pharmacy invoice lines");
    assert.equal(beniSuef.bricks[0].total, 8, "a brick's Grand Total adds its months — a pharmacy buying every month counts every month");
    assert.deepEqual(beniSuef.counts, [2, 2, 2, 2], "the area row adds its bricks");
    assert.deepEqual(pivots[0].areas[2].counts, [0, 0, 0, 0], "an area whose bricks bought nothing stays, at zero");
    assert.equal(pivots[0].total, 8);

    // ── 3b. The Excel file repeats the screen ───────────────────────────────
    const buffer = await buildDmAssessmentWorkbook({
      generatedAt: "2026-11-28T19:00:00.000Z",
      generatedBy: "Test Viewer",
      payload: {
        dm: { seatId: "SEAT-DM", lineCode: "pedia", lineLabel: "Pedia", regionName: "Upper Egypt 1", dmHrId: "DM-1", dmName: "Test DM" },
        from: "2026-07",
        to: "2026-10",
        months,
        skippedMonths: [],
        withheldMonths: ["2026-11"],
        visitWindow: { from: "2026-07-01", to: "2026-11-30" },
        team: { achievement: result.achievement.window, reps: 2, vacantSeats: 0 },
        doubleVisits: { totalVisits: 0, activeDays: 0, repsVisited: 0, teamReps: 2, coveragePct: 0, outsideRoster: [] },
        ownVisitsRead: true,
        ownVisitsHolidaysComplete: true,
        ownPlanRead: true,
        ownPlanLeaveRead: true,
        reps: [result, hiredAfter],
        customerPivots: buildCustomerPivots([result, hiredAfter], months.length),
      },
    });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer);
    assert.deepEqual(
      book.worksheets.map((sheet) => sheet.name),
      ["Cover", "Double visits", "Own visits", "Plan vs actual", "Achievement", "Months", "Product growth", "Bricks", "Brick months", "Brick products", "Customers · AA001"],
      "one sheet for each section of the page, after the cover",
    );
    const cellsOf = (name: string) => {
      const out: unknown[] = [];
      book.getWorksheet(name)?.eachRow((excelRow) => excelRow.eachCell((cell) => out.push(cell.value)));
      return out;
    };
    assert.ok(cellsOf("Months").includes("Fayoum - Beni Suef"), "the months before the split name the folded area the closing reported");
    assert.ok(cellsOf("Months").includes("Giza Rep"), "with the rep credited then");
    assert.ok(cellsOf("Brick months").includes("Giza"), "a brick's month names the district it sat under");
    assert.ok(cellsOf("Bricks").includes("Yes"), "and the moved brick is flagged");
    assert.equal(
      cellsOf("Product growth").filter((value) => value === "Beni Suef Rep").length,
      1,
      "the same rep hired after the window has nothing to compare and adds no growth row",
    );
    const pivotSheet = book.getWorksheet("Customers · AA001");
    let grandTotal: unknown = null;
    pivotSheet?.eachRow((excelRow) => {
      if (excelRow.getCell(1).value === "Grand Total") grandTotal = (excelRow.getCell(6).value as { result?: number } | null)?.result;
    });
    assert.ok(cellsOf("Customers · AA001").includes("Count of Customer for AA001"), "the sheet is titled as his pivot");
    assert.equal(grandTotal, 16, "the Grand Total adds every month of every area, as his pivot does");
    assert.equal(
      dmAssessmentFileName({ dm: { lineLabel: "Pedia", regionName: "Upper Egypt 1" }, from: "2026-01", to: "2026-10" } as never),
      "dm-assessment-pedia-upper-egypt-1-2026-01-to-2026-10.xlsx",
    );

    // ── 3c. A window of unpublished months only: "not published", never EGP 0 ──
    const novemberOnly = assessRep({
      rep: {
        seatId: "SEAT-BS",
        hrId: "BS-REP",
        name: "Beni Suef Rep",
        hireDate: "2026-09-01",
        areaCodes: ["UE9"],
        areaNames: ["Beni Suef"],
        bricks: [{ brickId: "BS1", brickName: "Beni Suef City", current: true }],
      },
      lineCode: "pedia",
      dmRegionName: "Upper Egypt 1",
      months: [],
      achievementRows: [],
      facts: new Map(),
      productName: () => "Product A",
      areaName: () => "Beni Suef",
      personName: () => "Beni Suef Rep",
      doubleVisits: { visits: 4, days: 2, firstDate: "2026-11-03", lastDate: "2026-11-20", share: 1 },
    });
    const novemberBook = new ExcelJS.Workbook();
    await novemberBook.xlsx.load(
      await buildDmAssessmentWorkbook({
        generatedAt: "2026-11-30T09:00:00.000Z",
        generatedBy: "Test Viewer",
        payload: {
          dm: { seatId: "SEAT-DM", lineCode: "pedia", lineLabel: "Pedia", regionName: "Upper Egypt 1", dmHrId: "DM-1", dmName: "Test DM" },
          from: "2026-11",
          to: "2026-11",
          months: [],
          skippedMonths: [],
          withheldMonths: ["2026-11"],
          visitWindow: { from: "2026-11-01", to: "2026-11-30" },
          team: { achievement: { actual: 0, target: 0, pct: null }, reps: 1, vacantSeats: 0 },
          doubleVisits: { totalVisits: 4, activeDays: 2, repsVisited: 1, teamReps: 1, coveragePct: 1, outsideRoster: [] },
          ownVisitsRead: false,
          ownVisitsHolidaysComplete: true,
          ownPlanRead: false,
          ownPlanLeaveRead: true,
          reps: [novemberOnly],
          customerPivots: buildCustomerPivots([novemberOnly], 0),
        },
      }),
    );
    const novemberCells = (name: string) => {
      const out: unknown[] = [];
      novemberBook.getWorksheet(name)?.eachRow((excelRow) => excelRow.eachCell((cell) => out.push(cell.value)));
      return out;
    };
    const novemberNote = "Not published — the Nov 2026 closing is not published yet.";
    for (const sheet of ["Achievement", "Bricks", "Customers"]) {
      assert.ok(novemberCells(sheet).includes(novemberNote), `${sheet}: an unpublished month reads "not published"`);
    }
    assert.ok(novemberCells("Cover").includes(novemberNote), "the cover's team achievement reads \"not published\", never EGP 0 of EGP 0");
    assert.ok(novemberCells("Double visits").includes(4), "while its double visits are written");
    const view = stripComments(readFileSync("src/components/sales/dm-assessment/dm-assessment-view.client.tsx", "utf8"));
    assert.ok(
      view.includes("payload.months.length === 0 && payload.withheldMonths.length > 0") && (view.match(/salesWithheldOnly\(payload\)/g) ?? []).length >= 4,
      "the page prints \"not published\" for the team figure, achievement, customers and the rep cards",
    );
  }

  // ── 4. Double visits spread over the roster ───────────────────────────────
  {
    const { perRep, summary } = distributeDoubleVisits({
      dmHrId: "DM-1",
      pairs: [
        { managerHrId: "dm-1", mrHrId: "R-1", mrName: "Rep One", visits: 6, days: 3, firstDate: "2026-09-02", lastDate: "2026-10-20" },
        { managerHrId: "dm-1", mrHrId: "X-9", mrName: "Moved Rep", visits: 2, days: 1, firstDate: "2026-09-05", lastDate: "2026-09-05" },
        { managerHrId: "OTHER", mrHrId: "R-2", mrName: "Rep Two", visits: 9, days: 4, firstDate: null, lastDate: null },
      ],
      rosterHrIds: ["R-1", "R-2", null],
      activeDays: 4,
    });
    assert.equal(summary.totalVisits, 8, "only this DM's visits count");
    assert.equal(perRep.get("r-1")?.share, 0.75);
    assert.equal(perRep.get("r-2")?.visits, 0, "a rep he never visited is on the list with zero");
    assert.equal(summary.repsVisited, 1);
    assert.equal(summary.coveragePct, 0.5, "a vacant seat is not a rep");
    assert.deepEqual(summary.outsideRoster, [{ name: "Moved Rep", visits: 2 }], "a visit off the roster is listed, never dropped");
  }

  // ── 4b. Each rep's OWN visits — his hr id only, AM · PM · Pharmacies apart ─
  {
    const slice = (verified: number, unverified: number) => ({ verified, unverified, campaign: 0, total: verified + unverified });
    const callRow = (agentHrId: string, basis: "verified" | "submitted", am: [number, number], pm: [number, number], pharmacies: number, awaiting = 0) =>
      ({
        agentCrmId: null,
        agentHrId,
        agentName: agentHrId,
        basis,
        workingDays: 20,
        am: slice(...am),
        pm: slice(...pm),
        pharmacy: slice(pharmacies, 0),
        unspecified: 0,
        awaitingValidation: awaiting,
      }) as unknown as RepCallRate;
    // Two CRM accounts of the same rep (the old vendor's, GPS-verified only; Phoenix CRM's, every submitted
    // visit) and a visit by somebody else in his area, which must never count as his.
    const countRows = [
      callRow("PD-0001", "verified", [10, 4], [60, 20], 5),
      callRow("pd-0001", "submitted", [8, 2], [90, 10], 7, 3),
      callRow("PD-0099", "submitted", [50, 50], [500, 500], 99),
    ];
    const rateRows = [
      callRow("PD-0001", "verified", [10, 4], [60, 20], 5),
      callRow("PD-0001", "submitted", [6, 2], [80, 10], 6),
      callRow("PD-0099", "submitted", [50, 50], [500, 500], 99),
    ];
    const own = ownVisitsOf({ hrId: "PD-0001", countRows, rateRows, from: "2026-11-01", to: "2026-11-30", rateTo: "2026-11-29", workingDays: 20 });
    assert.ok(own, "a rep with an hr id has his own visits");
    assert.equal(own.am.visits, 24, "AM counts both his accounts to today, and nobody else's");
    assert.equal(own.pm.visits, 180, "PM likewise, apart from AM");
    assert.equal(own.pharmacies, 12, "pharmacies are a third figure, in neither AM nor PM");
    assert.equal(own.awaitingValidation, 3);
    // Scoring through yesterday: the old account only its verified visits, the Phoenix account every submitted one.
    assert.equal(own.am.rate, (10 + 6 + 2) / 20, "AM a day: 10 verified + 8 submitted over 20 working days");
    assert.equal(own.pm.rate, (60 + 80 + 10) / 20);
    assert.equal(own.am.target, 2, "AM against 2");
    assert.equal(own.pm.target, 10, "PM against 10");
    assert.equal(own.am.attainmentPct, 45);
    assert.equal(own.pm.attainmentPct, 75);
    assert.equal(ownVisitsOf({ hrId: null, countRows, rateRows, from: "2026-11-01", to: "2026-11-30", rateTo: "2026-11-29", workingDays: 20 }), null, "a vacant seat has none");
    assert.equal(
      ownVisitsOf({ hrId: "PD-0001", countRows, rateRows, from: "2026-11-01", to: "2026-11-30", rateTo: "2026-11-29", workingDays: 0 })?.am.rate,
      null,
      "no working day yet is no rate, never a zero",
    );
    assert.equal(ownVisitsStart("2026-07-01", "2026-09-14"), "2026-09-01", "hired inside the window: counted from his hire month");
    assert.equal(ownVisitsStart("2026-07-01", "2025-03-02"), "2026-07-01", "hired before it: the window's first day");
    assert.equal(ownVisitsStart("2026-07-01", null), "2026-07-01");
  }

  // ── 4c. Each rep's plan against actual — from the rep's start, AM and PM apart ─
  {
    const planRow = (day: string, list_type: "AM" | "PM", planned: number, visited_planned: number, missed: number, unplanned = 0, seat_id = "SEAT-REP-1") => ({
      seat_id,
      day,
      list_type,
      planned,
      visited_planned,
      planned_waiting: 0,
      missed,
      unplanned,
      unplanned_waiting: 0,
      unplanned_refused: 0,
    });
    const rows = [
      // The day before the rep took the territory: the previous holder's plan, never the rep's.
      planRow("2026-10-10", "PM", 10, 0, 10),
      planRow("2026-10-11", "AM", 2, 1, 1),
      planRow("2026-10-11", "PM", 10, 6, 4, 3),
      // A day of approved leave: the 8 customers not seen are on leave, neither kept nor missed.
      planRow("2026-10-12", "PM", 10, 2, 8),
      planRow("2026-10-13", "AM", 2, 2, 0, 1),
      // Another territory on the same read.
      planRow("2026-10-13", "PM", 10, 10, 0, 0, "SEAT-REP-2"),
    ];
    const { groups } = groupPlanByTerritory(rows, new Set(["SEAT-REP-1|2026-10-12"]));
    const days = groups.find((group) => group.seatId === "SEAT-REP-1")?.days ?? [];
    const from = ownPlanStart("2026-07-01", "2026-10-11");
    assert.equal(from, "2026-10-11", "a plan counts from the hire DAY — the territory's earlier days are somebody else's plan");
    assert.equal(ownPlanStart("2026-07-01", "2025-02-03"), "2026-07-01", "hired before the window: its first day");
    assert.equal(ownPlanStart("2026-07-01", null), "2026-07-01");
    const plan = ownPlanOf({ days, from, to: "2026-11-29" });
    assert.equal(plan.planDays, 3, "the days with a sent plan from the rep's start");
    assert.deepEqual(
      [plan.am.planned, plan.am.kept, plan.am.missed, plan.am.keptPct, plan.am.offPlan],
      [4, 3, 1, 75, 1],
      "AM alone: 3 of 4 kept, the off-plan visit beside it and never in the share",
    );
    assert.deepEqual(
      [plan.pm.planned, plan.pm.kept, plan.pm.missed, plan.pm.onLeave, plan.pm.keptPct, plan.pm.offPlan],
      [12, 8, 4, 8, 66.7, 3],
      "PM alone: the leave day's unseen customers out of planned, the previous holder's day out entirely",
    );
    assert.equal(ownPlanOf({ days: [], from, to: "2026-11-29" }).planDays, 0, "no plan sent reads as no plan, never 0% kept");
    assert.equal(ownPlanOf({ days: [], from, to: "2026-11-29" }).am.keptPct, null);
  }

  // ── 5. Which months count ─────────────────────────────────────────────────
  {
    const { months, skipped, withheld } = countedMonths({
      months: ["2025-12", "2026-06", "2026-07", "2026-08", "2026-12"],
      floor: "2026-07",
      historyFloor: "2026-01",
      currentMonth: "2026-11",
      isPublished: (period) => period === "2026-07",
    });
    assert.deepEqual(months, ["2026-06", "2026-07"], "history before July counts; from July only a published closing");
    assert.deepEqual(
      skipped.map((entry) => entry.period),
      ["2025-12", "2026-12"],
      "every month left out is named",
    );
    assert.deepEqual(withheld, ["2026-08"], "an unpublished month is withheld — its sales nowhere, its visits still counted");
    const service = stripComments(readFileSync("src/lib/sales/dm-assessment/service.ts", "utf8"));
    assert.ok(
      service.includes("visitWindowOf({ firstMonth: from, today })") && service.includes("dateFrom: visitWindow.from, dateTo: visitWindow.to"),
      "the double visits read from the window's first month",
    );
    assert.deepEqual(
      visitWindowOf({ firstMonth: "2026-07", today: "2026-11-30" }),
      { from: "2026-07-01", to: "2026-11-30" },
      "the double visits run to TODAY even when the sales stop at October — his \"make it the most update, even if today\"",
    );
  }

  // ── 6. The page: company-wide viewers, in the sidebar, measured ───────────
  {
    const page = stripComments(readFileSync("app/(admin)/sales/dm-assessment/page.tsx", "utf8"));
    assert.ok(page.includes('assertPermission(access, "sales", "read")'), "the page asks sales:read");
    assert.ok(page.includes('bound.kind !== "company"'), "and a company-wide sales bound");
    const nav = stripComments(readFileSync("src/config/system-navigation.ts", "utf8"));
    assert.ok(nav.includes('href: "/sales/dm-assessment"'), "the Sales vs Target group offers it");
    const route = stripComments(readFileSync("app/api/sales/dm-assessment/export/route.ts", "utf8"));
    assert.ok(route.includes('assertPermission(access, "sales", "read")'), "the export asks sales:read, as the page does");
    assert.ok(route.includes('bound.kind !== "company"'), "and the same company-wide bound — the file names every rep");
    assert.ok(route.includes("buildDmAssessmentPage("), "and builds from the screen's own payload");
    const widths = JSON.parse(readFileSync("tests/fixtures/sidebar-label-widths.json", "utf8")) as {
      admin?: Record<string, number>;
      fallback?: { admin?: Record<string, number> };
    };
    assert.equal(typeof widths.admin?.["DM Assessment"], "number", "the label has a measured width");
    assert.equal(typeof widths.fallback?.admin?.["DM Assessment"], "number", "and one in the fallback face");
  }
}
