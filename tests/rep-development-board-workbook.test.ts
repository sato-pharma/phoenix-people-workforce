import assert from "node:assert/strict";

import ExcelJS from "exceljs";

import { buildFieldCoachingBoard, type BoardReport } from "../src/lib/coaching/rep-development/board.ts";
import { BOARD_WORKBOOK_NOT_ASKED, boardWorkbookFileName, buildFieldCoachingBoardWorkbook } from "../src/lib/coaching/rep-development/board-workbook.ts";
import type { FieldCoachingBoardView } from "../src/lib/coaching/rep-development/service.ts";

/**
 * The Field coaching board as an Excel file (owner, 20 Dec 2026: "add an Excel export to the Field
 * coaching board"). The file owns no arithmetic — every figure is the board's own — so what this pins
 * is what a reader would see wrong without noticing:
 *
 *   1. the Training Manager's own row reads "Not asked" for Planned and Owed, never a 0 that says she
 *      failed a plan she never had, and it comes after the District Managers, as on screen;
 *   2. the totals row and the cover carry the board's own totals;
 *   3. the Skills sheet holds every one of the twenty-five skills, and product and medical knowledge
 *      stays the Product Manager's (the golden rule);
 *   4. the file is named by the month, line and region it covers.
 *
 * The workbook is read back cell by cell, because that is what the reader opens.
 */

function report(overrides: Partial<BoardReport>): BoardReport {
  return {
    coachHrId: "DM-1",
    notHeld: false,
    notObserved: [],
    repAcknowledged: false,
    repHrId: "CN-1",
    scores: {},
    secondLineAcknowledged: false,
    shared: true,
    trainingManagerAcknowledged: false,
    visitDate: "2027-01-05",
    ...overrides,
  };
}

function view(): FieldCoachingBoardView {
  const figures = buildFieldCoachingBoard({
    managers: [
      { detail: "Training Manager · her own reports", hrId: "OF-6", name: "Aya Training", trainingManager: true },
      { detail: "Pedia · Cairo", hrId: "DM-1", name: "Zeinab District" },
    ],
    mayWriteFor: () => true,
    nameOf: (hrId) => hrId,
    planned: [
      { date: "2027-01-05", managerHrId: "DM-1", repHrId: "CN-1" },
      { date: "2027-01-09", managerHrId: "DM-1", repHrId: "CN-2" },
    ],
    reports: [
      report({ repAcknowledged: true, scores: { appearance: 3, medical_product_knowledge: 2 } }),
      report({ coachHrId: "OF-6", repAcknowledged: true, repHrId: "CN-5", scores: { appearance: 4 }, trainingManagerAcknowledged: true, visitDate: "2027-01-10" }),
    ],
    today: "2027-01-20",
  });
  return {
    ...figures,
    line: "Pedia",
    lines: ["Pedia"],
    month: "2027-01",
    monthLabel: "January 2027",
    months: [{ label: "January 2027", value: "2027-01" }],
    region: "Cairo Region",
    regions: ["Cairo Region"],
    requiredFrom: "2027-01-02",
    today: "2027-01-20",
  };
}

function rowStartingWith(sheet: ExcelJS.Worksheet, text: string): ExcelJS.Row {
  let found: ExcelJS.Row | null = null;
  sheet.eachRow((row) => {
    if (!found && row.getCell(1).value === text) found = row;
  });
  assert.ok(found, `the sheet "${sheet.name}" has a row starting "${text}"`);
  return found as ExcelJS.Row;
}

function rowNumberOf(sheet: ExcelJS.Worksheet, text: string): number {
  return rowStartingWith(sheet, text).number;
}

export async function runRepDevelopmentBoardWorkbookTests() {
  const board = view();
  const buffer = await buildFieldCoachingBoardWorkbook(board, { generatedAtIso: "2027-01-20T08:30:00.000Z", role: "Training Manager" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ["Cover", "By coach", "Skills"]);

  // 1. Her row: "Not asked", after the District Manager.
  const coaches = workbook.getWorksheet("By coach") as ExcelJS.Worksheet;
  const district = rowStartingWith(coaches, "Zeinab District");
  const trainingManager = rowStartingWith(coaches, "Aya Training");
  assert.ok(district.number < trainingManager.number, "the District Managers first, the Training Manager's own row after them");
  assert.deepEqual([district.getCell(3).value, district.getCell(7).value], [2, 1], "a District Manager's planned rep-days and owed are numbers");
  assert.deepEqual(
    [trainingManager.getCell(3).value, trainingManager.getCell(7).value],
    [BOARD_WORKBOOK_NOT_ASKED, BOARD_WORKBOOK_NOT_ASKED],
    "she plans no rep-days and owes no report: Not asked, never 0",
  );
  assert.equal(trainingManager.getCell(2).value, "Training Manager · her own reports");
  assert.deepEqual([trainingManager.getCell(4).value, trainingManager.getCell(10).value, trainingManager.getCell(12).value], [1, 1, 4], "her shared report, waiting for the second line, averaged");
  assert.equal(district.getCell(12).numFmt, "0.00", "the average to two decimals");

  // 2. The totals.
  const total = rowStartingWith(coaches, "Total");
  assert.deepEqual([total.getCell(3).value, total.getCell(4).value, total.getCell(7).value], [2, 2, 1], "the board's own totals");
  assert.ok(total.number > trainingManager.number);
  const cover = workbook.getWorksheet("Cover") as ExcelJS.Worksheet;
  const coverValue = (key: string) => {
    let value: unknown = null;
    cover.eachRow((row) => {
      if (row.getCell(2).value === key) value = row.getCell(3).value;
    });
    return value;
  };
  assert.deepEqual([coverValue("Month"), coverValue("Line"), coverValue("Region"), coverValue("Owed")], ["January 2027", "Pedia", "Cairo Region", "1"]);
  assert.equal(coverValue("Reports averaged"), "2");

  // 3. Every skill, the golden rule kept.
  const skills = workbook.getWorksheet("Skills") as ExcelJS.Worksheet;
  const header = rowNumberOf(skills, "Section");
  let skillRows = 0;
  skills.eachRow((row) => {
    if (row.number > header && typeof row.getCell(2).value === "string" && row.getCell(2).value !== "") skillRows += 1;
  });
  assert.equal(skillRows, board.skills.length, "one row per skill");
  assert.equal(board.skills.length, 25, "the twenty-five skills");
  let knowledgeOwner: unknown = null;
  skills.eachRow((row) => {
    const name = String(row.getCell(2).value ?? "").toLowerCase();
    if (name.includes("product knowledge")) knowledgeOwner = row.getCell(6).value;
  });
  assert.equal(knowledgeOwner, "Product Manager", "THE GOLDEN RULE: product and medical knowledge is the Product Manager's");

  // 4. The name.
  assert.equal(boardWorkbookFileName(board), "field-coaching-2027-01-pedia-cairo-region.xlsx");
  assert.equal(boardWorkbookFileName({ line: null, month: "2027-02", region: null }), "field-coaching-2027-02.xlsx");
}
