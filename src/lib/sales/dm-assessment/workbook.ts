import ExcelJS from "exceljs";

import { buildHouseCoverSheet, writeHouseTable, type CellValue, type TableColumn } from "@/lib/export/house-table-workbook";
import { HOUSE_MASTHEAD_ROWS, HOUSE_XLSX_COLORS, houseGeneratedAt, writeHouseMasthead } from "@/lib/export/house-xlsx-identity";
import { HOUSE_XLSX_FONT } from "@/lib/export/house-xlsx-palette";
import { sanitizeSheetName } from "@/lib/sales/sales-workbook-kit";

import type { AchievementFigure, CustomerPivot, DmAssessmentPayload, RepAssessment } from "./types";

// DM Assessment — the Excel file of exactly what the page shows for one DM and one window
// (owner, 28 Nov 2026: "i need 2 see the exported excel before merge").
//
// THE FIGURES ARE NEVER COMPUTED HERE. Every number arrives in `DmAssessmentPayload`, built by the
// same `buildDmAssessmentPage` the screen renders, so the file and the screen cannot disagree. Units
// are only ever one product's units; value is the only thing that adds across products.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sep 2026". */
export function workbookPeriod(period: string): string {
  const [year, month] = period.split("-");
  const name = MONTHS[Number(month) - 1];
  return name && year ? `${name} ${year}` : period;
}

/** "11 Oct 2026", spelled by hand like the screen. */
function dayLabel(iso: string | null): string {
  if (!iso) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

const EGP = "#,##0;-#,##0;0";
const UNITS = "#,##0;-#,##0;0";
const PCT = "0.0%;-0.0%;0.0%";

const pctOrBlank = (value: number | null | undefined): CellValue => (value == null || !Number.isFinite(value) ? null : value);
const figure = (value: AchievementFigure | null): CellValue[] => (value ? [value.actual, value.target, pctOrBlank(value.pct)] : [null, null, null]);

function addTableSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  title: string,
  subtitle: string,
  columns: TableColumn[],
  rows: CellValue[][],
  emptyNote: string,
  generatedAt: string,
  note?: string,
) {
  const sheet = workbook.addWorksheet(sanitizeSheetName(name), { properties: { defaultColWidth: 14 } });
  writeHouseMasthead(workbook, sheet, {
    columns: Math.max(4, columns.length),
    provenance: [`Generated ${houseGeneratedAt(generatedAt)}`, `${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "row" : "rows"}`],
    subtitle,
    title,
  });
  const start = HOUSE_MASTHEAD_ROWS + 2;
  writeHouseTable(sheet, start, { columns, note: rows.length === 0 ? emptyNote : note, rows, title });
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: start + 1 }];
}

/**
 * "Count of Customer for <product>", laid out as the owner's own pivot: Row Labels, one column per
 * month, Grand Total. Each rep's area is a bold row summing its bricks; a brick's empty month is a
 * blank cell, an area's or a total's is 0. Totals are SUM formulas over the cells, so the sheet adds up
 * in front of whoever opens it.
 */
function writeCustomerPivotSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  pivot: CustomerPivot,
  months: string[],
  subtitle: string,
  generatedAt: string,
) {
  const sheet = workbook.addWorksheet(name, { properties: { defaultColWidth: 11 } });
  const width = months.length + 2;
  writeHouseMasthead(workbook, sheet, {
    columns: Math.max(4, width),
    provenance: [`Generated ${houseGeneratedAt(generatedAt)}`, "Every pharmacy invoice line of the closing, returns included · totals add the months"],
    subtitle,
    title: `Count of Customer for ${pivot.productName}`,
  });
  sheet.getColumn(1).width = 34;
  for (let column = 2; column <= width; column += 1) sheet.getColumn(column).width = 11;
  const hair = { style: "hair" as const, color: { argb: HOUSE_XLSX_COLORS.hair } };
  const font = (bold: boolean, colour: string = HOUSE_XLSX_COLORS.body) => ({ bold, color: { argb: colour }, name: HOUSE_XLSX_FONT, size: 10 });
  let row = HOUSE_MASTHEAD_ROWS + 2;

  const titleRow = sheet.getRow(row);
  sheet.mergeCells(row, 1, row, width);
  titleRow.getCell(1).value = `Count of Customer for ${pivot.productName}`;
  titleRow.getCell(1).font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 12 };
  titleRow.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
  titleRow.getCell(1).border = { bottom: { style: "medium", color: { argb: HOUSE_XLSX_COLORS.blue } } };
  titleRow.height = 22;
  row += 1;

  const head = sheet.getRow(row);
  ["Row Labels", ...months.map((period) => workbookPeriod(period)), "Grand Total"].forEach((label, index) => {
    const cell = head.getCell(index + 1);
    cell.value = label;
    cell.font = font(true, HOUSE_XLSX_COLORS.white);
    cell.fill = { fgColor: { argb: HOUSE_XLSX_COLORS.blue }, pattern: "solid", type: "pattern" };
    cell.alignment = { horizontal: index === 0 ? "left" : "center", indent: index === 0 ? 1 : 0, vertical: "middle", wrapText: true };
    cell.border = { bottom: hair, left: hair, right: hair, top: hair };
  });
  head.height = 22;
  row += 1;

  const writeLine = (label: string, counts: number[], kind: "area" | "brick" | "total", areaRows?: number[]) => {
    const excelRow = sheet.getRow(row);
    const labelCell = excelRow.getCell(1);
    labelCell.value = label;
    labelCell.font = font(kind !== "brick", kind === "brick" ? HOUSE_XLSX_COLORS.body : HOUSE_XLSX_COLORS.deep);
    labelCell.alignment = { horizontal: kind === "brick" ? "right" : "left", indent: 1, vertical: "middle", wrapText: true, readingOrder: kind === "brick" ? "rtl" : "ltr" };
    counts.forEach((value, index) => {
      const cell = excelRow.getCell(index + 2);
      const letter = sheet.getColumn(index + 2).letter;
      if (kind === "total" && areaRows && areaRows.length > 0) {
        cell.value = { formula: areaRows.map((r) => `${letter}${r}`).join("+"), result: value };
      } else {
        cell.value = kind === "brick" && value === 0 ? null : value;
      }
      cell.numFmt = "0";
    });
    const first = sheet.getColumn(2).letter;
    const last = sheet.getColumn(width - 1).letter;
    excelRow.getCell(width).value = { formula: `SUM(${first}${row}:${last}${row})`, result: counts.reduce((sum, value) => sum + value, 0) };
    excelRow.getCell(width).numFmt = "0";
    for (let column = 1; column <= width; column += 1) {
      const cell = excelRow.getCell(column);
      if (column > 1) {
        cell.font = font(kind !== "brick" || column === width, kind === "brick" ? HOUSE_XLSX_COLORS.body : HOUSE_XLSX_COLORS.deep);
        cell.alignment = { horizontal: "center", vertical: "middle" };
      }
      cell.border =
        kind === "total"
          ? { bottom: { style: "double", color: { argb: HOUSE_XLSX_COLORS.blue } }, top: { style: "thin", color: { argb: HOUSE_XLSX_COLORS.blue } }, left: hair, right: hair }
          : { bottom: hair, left: hair, right: hair, top: kind === "area" ? { style: "thin", color: { argb: HOUSE_XLSX_COLORS.blue } } : hair };
      if (kind === "area") cell.fill = { fgColor: { argb: HOUSE_XLSX_COLORS.tint }, pattern: "solid", type: "pattern" };
    }
    excelRow.height = kind === "brick" ? 17 : 20;
    row += 1;
  };

  const areaRowNumbers: number[] = [];
  for (const area of pivot.areas) {
    areaRowNumbers.push(row);
    const areaRow = row;
    writeLine(area.repName && area.repName !== area.label ? `${area.label} · ${area.repName}` : area.label, area.counts, "area");
    const firstBrick = row;
    for (const brick of area.bricks) writeLine(brick.brickName, brick.counts, "brick");
    if (area.bricks.length > 0) {
      // The area row adds its bricks, as a pivot's subtotal does.
      months.forEach((_, index) => {
        const letter = sheet.getColumn(index + 2).letter;
        sheet.getRow(areaRow).getCell(index + 2).value = { formula: `SUM(${letter}${firstBrick}:${letter}${row - 1})`, result: area.counts[index] };
      });
    }
  }
  writeLine("Grand Total", pivot.counts, "total", areaRowNumbers);
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: HOUSE_MASTHEAD_ROWS + 3 }];
}

const repLabel = (rep: RepAssessment) => rep.name;
const repArea = (rep: RepAssessment) => rep.areaNames.join(" · ");

export type DmAssessmentWorkbookInput = {
  payload: DmAssessmentPayload;
  generatedAt: string;
  generatedBy: string;
};

export async function buildDmAssessmentWorkbook(input: DmAssessmentWorkbookInput): Promise<ArrayBuffer> {
  const { payload, generatedAt } = input;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date(generatedAt);
  const window = `${workbookPeriod(payload.from)} – ${workbookPeriod(payload.to)}`;
  const who = `${payload.dm.dmName} · ${payload.dm.regionName} · ${payload.dm.lineLabel}`;
  const dv = payload.doubleVisits;
  const team = payload.team;
  // 🔴 A window of unpublished months only: no sale of it is written, and none reads as EGP 0.
  const salesWithheldOnly = payload.months.length === 0 && payload.withheldMonths.length > 0;
  const notPublished = `Not published — the ${payload.withheldMonths.map(workbookPeriod).join(", ")} closing is not published yet.`;

  buildHouseCoverSheet(workbook, {
    confidentialNote: "CONFIDENTIAL — named district managers and representatives with their sales, targets and visits. Internal distribution only.",
    rows: [
      ["District manager", who],
      ["Window", window],
      ["Months counted", payload.months.map(workbookPeriod).join(", ") || "None"],
      ["Closing not published", payload.withheldMonths.map(workbookPeriod).join(", ") || "None"],
      ["Double visits counted", payload.visitWindow ? `${dayLabel(payload.visitWindow.from)} to ${dayLabel(payload.visitWindow.to)}, up to the day the file was made — the sales stop at the published closing` : "None"],
      ["Months left out", payload.skippedMonths.map((entry) => `${workbookPeriod(entry.period)} (${entry.reason})`).join(", ") || "None"],
      salesWithheldOnly ? ["Team achievement", notPublished] : ["Team achievement", `${team.achievement.pct == null ? "No target" : `${(team.achievement.pct * 100).toFixed(1)}%`} — EGP ${Math.round(team.achievement.actual).toLocaleString("en-US")} of EGP ${Math.round(team.achievement.target).toLocaleString("en-US")}`],
      ["Double visits", `${dv.totalVisits.toLocaleString("en-US")} on ${dv.activeDays} days · ${dv.repsVisited} of ${dv.teamReps} reps visited`],
      ["Own visits", payload.ownVisitsRead ? "Each rep's own logged visits, from the window or the rep's hire month to the day the file was made — AM, PM and pharmacies apart. The call rate runs to yesterday: AM against 2 a working day, PM against 10." : "Could not be read when the file was made."],
      ["Plan against actual", payload.ownPlanRead ? "Phoenix CRM's sent plans, from the window or the rep's hire date to the day before the file was made: planned customers visited on their planned day. AM and PM apart; an off-plan visit is never in the kept share." : "Could not be read when the file was made."],
      ["Seats", `${team.reps} rep seats · ${team.vacantSeats} vacant`],
      ["Achievement", "The Monthly Closing's own actual ÷ target for each rep's areas, summed over the months and divided once. A month before the rep was hired reads the area the closing reported then, with the rep it credited."],
      ["Growth", "The monthly average before the rep's hire month against the average since it. With no month before hire in the window, the earlier half of the window against the later half."],
      ["Bricks", "Pharmacy sales booked on the brick by distributors, wherever the closing booked them — even under another district. Direct orders, El Qema and wholesaler city shares belong to no brick, so bricks do not add up to the area figure."],
      ["Customers", "Every pharmacy invoice line of the closing on the rep's bricks, per product and month, returns included, as the owner's Count of Customer pivot counts."],
      ["Units", "Units are only ever one product's units; value is the only figure that adds across products."],
      ["Generated", `${houseGeneratedAt(generatedAt)} by ${input.generatedBy}`],
    ],
    subtitle: `${who} · ${window}`,
    title: "DM Assessment",
  });

  // 1 · Double visits by rep
  const dvRows: CellValue[][] = payload.reps.map((rep) => [
    repLabel(rep),
    repArea(rep),
    rep.doubleVisits.visits,
    rep.doubleVisits.days,
    pctOrBlank(rep.doubleVisits.share),
    dayLabel(rep.doubleVisits.firstDate),
    dayLabel(rep.doubleVisits.lastDate),
  ]);
  for (const outside of dv.outsideRoster) {
    dvRows.push([`${outside.name} (not on this roster today)`, "", outside.visits, null, dv.totalVisits > 0 ? outside.visits / dv.totalVisits : null, "", ""]);
  }
  addTableSheet(
    workbook,
    "Double visits",
    "Double visits by rep",
    `${who} · ${window}`,
    [
      { label: "Rep", width: 32 },
      { label: "Area", width: 22 },
      { label: "Visits", numFmt: UNITS, right: true, width: 10 },
      { label: "Days", numFmt: UNITS, right: true, width: 10 },
      { label: "Share", numFmt: PCT, right: true, width: 10, dataBar: true },
      { label: "First visit", width: 14 },
      { label: "Last visit", width: 14 },
    ],
    dvRows,
    "No double visit by this district manager in the window.",
    generatedAt,
  );

  // 1b · Each rep's own visits — his own, never his area's; AM · PM · Pharmacies apart, never added.
  if (payload.ownVisitsRead) {
    const lane = (value: { visits: number; rate: number | null; attainmentPct: number | null } | undefined): CellValue[] =>
      value ? [value.visits, value.rate, value.attainmentPct == null ? null : value.attainmentPct / 100] : [null, null, null];
    addTableSheet(
      workbook,
      "Own visits",
      "Each rep's own visits",
      `${who} · counted to the day the file was made · call rate to yesterday`,
      [
        { label: "Rep", width: 32 },
        { label: "Area", width: 22 },
        { label: "Counted from", width: 14 },
        { label: "Working days", numFmt: UNITS, right: true, width: 10 },
        { label: "AM visits", numFmt: UNITS, right: true, width: 10 },
        { label: "AM a day (of 2)", numFmt: "0.00", right: true, width: 11 },
        { label: "AM attainment", numFmt: PCT, right: true, width: 11 },
        { label: "PM visits", numFmt: UNITS, right: true, width: 10 },
        { label: "PM a day (of 10)", numFmt: "0.00", right: true, width: 11 },
        { label: "PM attainment", numFmt: PCT, right: true, width: 11 },
        { label: "Pharmacies", numFmt: UNITS, right: true, width: 11 },
        { label: "Not validated yet", numFmt: UNITS, right: true, width: 11 },
      ],
      payload.reps
        .filter((rep) => rep.hrId)
        .map((rep) => [
          repLabel(rep),
          repArea(rep),
          dayLabel(rep.ownVisits?.from ?? null),
          rep.ownVisits?.workingDays ?? null,
          ...lane(rep.ownVisits?.am),
          ...lane(rep.ownVisits?.pm),
          rep.ownVisits?.pharmacies ?? null,
          rep.ownVisits?.awaitingValidation ?? null,
        ]),
      "No rep is on this district's roster.",
      generatedAt,
      payload.ownVisitsHolidaysComplete ? undefined : "A holiday month could not be read, so a rate may count a holiday as a working day.",
    );
  }

  // 1c · Each rep's plan against actual — AM and PM apart, never added.
  if (payload.ownPlanRead) {
    const planLane = (lane: { planned: number; kept: number; keptPct: number | null; missed: number; waiting: number; onLeave: number; offPlan: number } | undefined): CellValue[] =>
      lane ? [lane.planned, lane.kept, lane.keptPct == null ? null : lane.keptPct / 100, lane.missed, lane.waiting, lane.onLeave, lane.offPlan] : [null, null, null, null, null, null, null];
    const laneColumns = (session: string): TableColumn[] => [
      { label: `${session} planned`, numFmt: UNITS, right: true, width: 10 },
      { label: `${session} kept`, numFmt: UNITS, right: true, width: 10 },
      { label: `${session} kept %`, numFmt: PCT, right: true, width: 10 },
      { label: `${session} missed`, numFmt: UNITS, right: true, width: 10 },
      { label: `${session} waiting`, numFmt: UNITS, right: true, width: 10 },
      { label: `${session} on leave`, numFmt: UNITS, right: true, width: 10 },
      { label: `${session} off plan`, numFmt: UNITS, right: true, width: 10 },
    ];
    addTableSheet(
      workbook,
      "Plan vs actual",
      "Each rep's plan against actual",
      `${who} · sent plans to the day before the file was made`,
      [{ label: "Rep", width: 32 }, { label: "Area", width: 22 }, { label: "From", width: 14 }, { label: "Plan days", numFmt: UNITS, right: true, width: 10 }, ...laneColumns("AM"), ...laneColumns("PM")],
      payload.reps
        .filter((rep) => rep.hrId)
        .map((rep) => [repLabel(rep), repArea(rep), dayLabel(rep.ownPlan?.from ?? null), rep.ownPlan?.planDays ?? null, ...planLane(rep.ownPlan?.am), ...planLane(rep.ownPlan?.pm)]),
      "No rep is on this district's roster.",
      generatedAt,
      payload.ownPlanLeaveRead ? undefined : "Approved leave could not be read, so a leave day may read as missed.",
    );
  }

  // 2 · Achievement by rep
  addTableSheet(
    workbook,
    "Achievement",
    "Achievement by rep",
    `${who} · ${window}`,
    [
      { label: "Rep", width: 32 },
      { label: "Area", width: 22 },
      { label: "Hired", width: 14 },
      { label: "Months before hire", numFmt: UNITS, right: true, width: 12 },
      { label: "Window actual (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "Window target (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "Window ach.", numFmt: PCT, right: true, width: 11 },
      { label: "Before hire actual", numFmt: EGP, right: true, width: 15 },
      { label: "Before hire target", numFmt: EGP, right: true, width: 15 },
      { label: "Before hire ach.", numFmt: PCT, right: true, width: 11 },
      { label: "Since hire actual", numFmt: EGP, right: true, width: 15 },
      { label: "Since hire target", numFmt: EGP, right: true, width: 15 },
      { label: "Since hire ach.", numFmt: PCT, right: true, width: 11 },
      { label: "Sales growth", numFmt: PCT, right: true, width: 11 },
    ],
    (salesWithheldOnly ? [] : payload.reps).map((rep) => [
      repLabel(rep),
      repArea(rep),
      dayLabel(rep.hireDate),
      rep.monthsBeforeHire,
      ...figure(rep.achievement.window),
      ...figure(rep.achievement.beforeHire),
      ...figure(rep.achievement.sinceHire),
      pctOrBlank(rep.growth.total.growth),
    ]),
    salesWithheldOnly ? notPublished : "No rep on this district's roster.",
    generatedAt,
    "Sales growth: the monthly average before the hire month against since it; with no month before hire, the earlier half against the later half.",
  );

  // 3 · Achievement month by month
  addTableSheet(
    workbook,
    "Months",
    "Achievement month by month",
    `${who} · ${window}`,
    [
      { label: "Rep", width: 30 },
      { label: "Month", width: 11 },
      { label: "Before hire", width: 10 },
      { label: "Area the closing reported", width: 26 },
      { label: "Rep that month", width: 30 },
      { label: "Actual (EGP)", numFmt: EGP, right: true, width: 14 },
      { label: "Target (EGP)", numFmt: EGP, right: true, width: 14 },
      { label: "Ach.", numFmt: PCT, right: true, width: 10 },
    ],
    (salesWithheldOnly ? [] : payload.reps).flatMap((rep) =>
      rep.achievement.months.map((month) => [
        repLabel(rep),
        workbookPeriod(month.period),
        month.beforeHire ? "Yes" : "",
        month.areaLabel,
        month.repThen,
        month.actual,
        month.target,
        pctOrBlank(month.pct),
      ]),
    ),
    salesWithheldOnly ? notPublished : "No month in the window.",
    generatedAt,
  );

  // 4 · Sales growth by product
  addTableSheet(
    workbook,
    "Product growth",
    "Sales growth by product",
    `${who} · ${window} · a month's average each side`,
    [
      { label: "Rep", width: 30 },
      { label: "Compared", width: 44 },
      { label: "Product", width: 26 },
      { label: "Before · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "After · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "Growth", numFmt: PCT, right: true, width: 11 },
      { label: "Units before · a month", numFmt: UNITS, right: true, width: 13 },
      { label: "Units after · a month", numFmt: UNITS, right: true, width: 13 },
    ],
    (salesWithheldOnly ? [] : payload.reps).flatMap((rep) =>
      rep.growth.basis === "none"
        ? []
        : rep.growth.products.map((row) => [
            repLabel(rep),
            `${rep.growth.beforeLabel} against ${rep.growth.afterLabel}`,
            row.productName,
            row.beforeValue,
            row.afterValue,
            pctOrBlank(row.growth),
            row.beforeUnits,
            row.afterUnits,
          ]),
    ),
    salesWithheldOnly ? notPublished : "Too few months to compare.",
    generatedAt,
  );

  // 5 · Bricks — one row per rep and brick
  addTableSheet(
    workbook,
    "Bricks",
    "Sales growth by brick",
    `${who} · ${window} · a month's average each side, all products' value`,
    [
      { label: "Rep", width: 30 },
      { label: "Brick", width: 26 },
      { label: "Brick code", width: 12 },
      { label: "Was under another district", width: 14 },
      { label: "Before · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "After · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "Growth", numFmt: PCT, right: true, width: 11 },
      { label: "Window total (EGP)", numFmt: EGP, right: true, width: 15 },
    ],
    (salesWithheldOnly ? [] : payload.reps).flatMap((rep) =>
      rep.bricks.map((brick) => [
        repLabel(rep),
        brick.brickName,
        brick.brickId,
        brick.movedDistrict ? "Yes" : "",
        rep.growth.basis === "none" ? null : brick.beforeValue,
        rep.growth.basis === "none" ? null : brick.afterValue,
        rep.growth.basis === "none" ? null : pctOrBlank(brick.growth),
        brick.months.reduce((sum, month) => sum + month.value, 0),
      ]),
    ),
    salesWithheldOnly ? notPublished : "No brick on these reps' areas.",
    generatedAt,
    "Bricks do not add up to the area's closing figure: direct orders, El Qema, wholesaler city shares and the Office allocation belong to no brick.",
  );

  // 6 · Brick months — where each brick was booked, month by month
  addTableSheet(
    workbook,
    "Brick months",
    "Each brick month by month",
    `${who} · ${window} · the area and district the closing booked it under`,
    [
      { label: "Rep", width: 30 },
      { label: "Brick", width: 26 },
      { label: "Month", width: 11 },
      { label: "Before hire", width: 10 },
      { label: "Booked under area", width: 26 },
      { label: "District that month", width: 20 },
      { label: "Value (EGP)", numFmt: EGP, right: true, width: 14 },
    ],
    (salesWithheldOnly ? [] : payload.reps).flatMap((rep) =>
      rep.bricks.flatMap((brick) =>
        brick.months.map((month) => [
          repLabel(rep),
          brick.brickName,
          workbookPeriod(month.period),
          month.beforeHire ? "Yes" : "",
          month.bookedArea,
          month.region,
          month.value,
        ]),
      ),
    ),
    salesWithheldOnly ? notPublished : "No brick on these reps' areas.",
    generatedAt,
  );

  // 7 · Brick × product growth
  addTableSheet(
    workbook,
    "Brick products",
    "Sales growth by brick and product",
    `${who} · ${window} · a month's average each side`,
    [
      { label: "Rep", width: 30 },
      { label: "Brick", width: 26 },
      { label: "Product", width: 26 },
      { label: "Before · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "After · a month (EGP)", numFmt: EGP, right: true, width: 15 },
      { label: "Growth", numFmt: PCT, right: true, width: 11 },
      { label: "Units before · a month", numFmt: UNITS, right: true, width: 13 },
      { label: "Units after · a month", numFmt: UNITS, right: true, width: 13 },
    ],
    (salesWithheldOnly ? [] : payload.reps).flatMap((rep) =>
      rep.growth.basis === "none"
        ? []
        : rep.bricks.flatMap((brick) =>
            brick.products.map((row) => [
              repLabel(rep),
              brick.brickName,
              row.productName,
              row.beforeValue,
              row.afterValue,
              pctOrBlank(row.growth),
              row.beforeUnits,
              row.afterUnits,
            ]),
          ),
    ),
    salesWithheldOnly ? notPublished : "Too few months to compare, or nothing sold on these bricks.",
    generatedAt,
  );

  // 8 · Count of customer — one sheet per product, the owner's pivot layout
  if (payload.customerPivots.length === 0) {
    addTableSheet(workbook, "Customers", "Count of customer", `${who} · ${window}`, [{ label: "Row labels", width: 30 }], [], salesWithheldOnly ? notPublished : "No pharmacy bought on these bricks in the window.", generatedAt);
  }
  const usedNames = new Set(workbook.worksheets.map((sheet) => sheet.name.toLowerCase()));
  for (const pivot of payload.customerPivots) {
    let name = sanitizeSheetName(`Customers · ${pivot.productName}`);
    for (let n = 2; usedNames.has(name.toLowerCase()); n += 1) name = sanitizeSheetName(`Customers · ${pivot.productName}`.slice(0, 27) + ` ${n}`);
    usedNames.add(name.toLowerCase());
    writeCustomerPivotSheet(workbook, name, pivot, payload.months, `${who} · ${window}`, generatedAt);
  }

  return workbook.xlsx.writeBuffer() as unknown as Promise<ArrayBuffer>;
}

/** "dm-assessment-pedia-upper-egypt-1-2026-01-to-2026-10.xlsx" — ASCII only, safe in a header. */
export function dmAssessmentFileName(payload: DmAssessmentPayload): string {
  const slug = `${payload.dm.lineLabel}-${payload.dm.regionName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `dm-assessment-${slug || "district"}-${payload.from}-to-${payload.to}.xlsx`;
}
