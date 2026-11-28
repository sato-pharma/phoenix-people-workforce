import ExcelJS from "exceljs";

import { buildHouseCoverSheet, writeHouseTable, type CellValue, type TableColumn } from "@/lib/export/house-table-workbook";
import { HOUSE_MASTHEAD_ROWS, houseGeneratedAt, writeHouseMasthead } from "@/lib/export/house-xlsx-identity";
import { sanitizeSheetName } from "@/lib/sales/sales-workbook-kit";

import type { AchievementFigure, DmAssessmentPayload, RepAssessment } from "./types";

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
const AVG = "0.0";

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

  buildHouseCoverSheet(workbook, {
    confidentialNote: "CONFIDENTIAL — named district managers and representatives with their sales, targets and visits. Internal distribution only.",
    rows: [
      ["District manager", who],
      ["Window", window],
      ["Months counted", payload.months.map(workbookPeriod).join(", ") || "None"],
      ["Months left out", payload.skippedMonths.map((entry) => `${workbookPeriod(entry.period)} (${entry.reason})`).join(", ") || "None"],
      ["Team achievement", `${team.achievement.pct == null ? "No target" : `${(team.achievement.pct * 100).toFixed(1)}%`} — EGP ${Math.round(team.achievement.actual).toLocaleString("en-US")} of EGP ${Math.round(team.achievement.target).toLocaleString("en-US")}`],
      ["Double visits", `${dv.totalVisits.toLocaleString("en-US")} on ${dv.activeDays} days · ${dv.repsVisited} of ${dv.teamReps} reps visited`],
      ["Seats", `${team.reps} rep seats · ${team.vacantSeats} vacant`],
      ["Achievement", "The Monthly Closing's own actual ÷ target for each rep's areas, summed over the months and divided once. A month before the rep was hired reads the area the closing reported then, with the rep it credited."],
      ["Growth", "The monthly average before the rep's hire month against the average since it. With no month before hire in the window, the earlier half of the window against the later half."],
      ["Bricks", "Pharmacy sales booked on the brick by distributors, wherever the closing booked them — even under another district. Direct orders, El Qema and wholesaler city shares belong to no brick, so bricks do not add up to the area figure."],
      ["Customers", "Pharmacies on the rep's bricks that bought the product, net of returns. One pharmacy is one distributor customer."],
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
    payload.reps.map((rep) => [
      repLabel(rep),
      repArea(rep),
      dayLabel(rep.hireDate),
      rep.monthsBeforeHire,
      ...figure(rep.achievement.window),
      ...figure(rep.achievement.beforeHire),
      ...figure(rep.achievement.sinceHire),
      pctOrBlank(rep.growth.total.growth),
    ]),
    "No rep on this district's roster.",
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
    payload.reps.flatMap((rep) =>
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
    "No month in the window.",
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
    payload.reps.flatMap((rep) =>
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
    "Too few months to compare.",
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
    payload.reps.flatMap((rep) =>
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
    "No brick on these reps' areas.",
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
    payload.reps.flatMap((rep) =>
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
    "No brick on these reps' areas.",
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
    payload.reps.flatMap((rep) =>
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
    "Too few months to compare, or nothing sold on these bricks.",
    generatedAt,
  );

  // 8 · Customers per product
  addTableSheet(
    workbook,
    "Customers",
    "Customers per product",
    `${who} · ${window} · pharmacies on the rep's bricks that bought, net of returns`,
    [
      { label: "Rep", width: 30 },
      { label: "Product", width: 26 },
      { label: "Pharmacies in the window", numFmt: UNITS, right: true, width: 14 },
      { label: "Before · a month", numFmt: AVG, right: true, width: 13 },
      { label: "After · a month", numFmt: AVG, right: true, width: 13 },
    ],
    payload.reps.flatMap((rep) =>
      rep.customers.map((row) => [repLabel(rep), row.productName, row.windowCustomers, row.beforeAvg, row.afterAvg]),
    ),
    "No pharmacy bought on these bricks in the window.",
    generatedAt,
  );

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
