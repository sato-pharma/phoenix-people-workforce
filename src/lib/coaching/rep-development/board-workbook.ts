// THE FIELD COACHING BOARD AS A WORKBOOK (owner, 20 Dec 2026: "add an Excel export to the Field coaching
// board"). The month on screen, with its line and region, in the house identity (SATO-DIS-2026-01): a
// cover with the month's figures, one row per coach — every District Manager, then the Training
// Manager's own reports — and the twenty-five skills.
//
// It OWNS NO ARITHMETIC: every figure is the board's own (board.ts, read by service.ts
// `getFieldCoachingBoard`), so the file always says what the screen says. The Training Manager plans
// no rep-days and owes no report, so her Planned and Owed read "Not asked", never 0 — as on screen.
//
// Pinned by tests/rep-development-board-workbook.test.ts.

import ExcelJS from "exceljs";

import type { FieldCoachingBoardRow } from "@/lib/coaching/rep-development/board";
import type { FieldCoachingBoardView } from "@/lib/coaching/rep-development/service";
import { fieldCoachingTitle } from "@/lib/coaching/rep-development/vocabulary";
import { buildHouseCoverSheet, writeHouseTable, type CellValue, type TableColumn } from "@/lib/export/house-table-workbook";
import { writeHouseMasthead } from "@/lib/export/house-xlsx-identity";
import { cairoDateTime, utcDate } from "@/lib/format/cairo-datetime";

export const BOARD_WORKBOOK_NOT_ASKED = "Not asked";

const CONFIDENTIAL_NOTE =
  `CONFIDENTIAL — every ${fieldCoachingTitle} of the month, naming District Managers and Medical Representatives. Internal distribution only.`;

const AVERAGE_FORMAT = "0.00";

export type BoardWorkbookMeta = {
  generatedAtIso: string;
  /** "Training Manager" — who downloaded it. */
  role: string;
};

/** `field-coaching-2027-01.xlsx`, with the line and region when the view was narrowed. */
export function boardWorkbookFileName(view: Pick<FieldCoachingBoardView, "month" | "line" | "region">): string {
  const parts = ["field-coaching", view.month, view.line, view.region]
    .filter((part): part is string => Boolean(part))
    .map((part) => part.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""))
    .filter(Boolean);
  return `${parts.join("-")}.xlsx`;
}

function scopeText(view: Pick<FieldCoachingBoardView, "line" | "region">): string {
  return `${view.line ?? "Every line"} · ${view.region ?? "Every region"}`;
}

const COACH_COLUMNS: TableColumn[] = [
  { label: "Written by", width: 26 },
  { label: "Line · region", width: 26 },
  { label: "Planned rep-days", right: true, width: 12 },
  { label: "Reports shared", right: true, width: 11 },
  { label: "Did not take place", right: true, width: 11 },
  { label: "Drafts", right: true, width: 9 },
  { label: "Owed", right: true, width: 9 },
  { label: "Waiting: rep", right: true, width: 10 },
  { label: "Waiting: Training Manager", right: true, width: 13 },
  { label: "Waiting: second line", right: true, width: 11 },
  { label: "Completed", right: true, width: 11 },
  { label: "Average", numFmt: AVERAGE_FORMAT, right: true, width: 10 },
];

/** One coach's row, in COACH_COLUMNS' order. */
export function boardCoachCells(row: FieldCoachingBoardRow): CellValue[] {
  return [
    row.managerName,
    row.detail || null,
    row.trainingManager ? BOARD_WORKBOOK_NOT_ASKED : row.planned,
    row.filed,
    row.notHeld,
    row.drafts,
    row.trainingManager ? BOARD_WORKBOOK_NOT_ASKED : row.owed,
    row.waitingRep,
    row.waitingTrainingManager,
    row.waitingSecondLine,
    row.completed,
    row.average,
  ];
}

const SKILL_COLUMNS: TableColumn[] = [
  { label: "Section", width: 26 },
  { label: "Skill", width: 40 },
  { label: "Average", numFmt: AVERAGE_FORMAT, right: true, width: 10 },
  { label: "Rated", right: true, width: 9 },
  { label: "N/O", right: true, width: 9 },
  { label: "Followed up by", width: 18 },
];

function tableSheet(
  workbook: ExcelJS.Workbook,
  input: { name: string; title: string; subtitle: string; provenance: string[]; columns: TableColumn[]; rows: CellValue[][]; totals?: CellValue[]; empty: string },
) {
  const sheet = workbook.addWorksheet(input.name, { properties: { defaultRowHeight: 18 } });
  sheet.views = [{ showGridLines: false }];
  input.columns.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width ?? 12;
  });
  const start = writeHouseMasthead(workbook, sheet, {
    columns: input.columns.length,
    provenance: input.provenance,
    subtitle: input.subtitle,
    title: input.title,
  });
  writeHouseTable(sheet, start, {
    columns: input.columns,
    note: input.rows.length === 0 ? input.empty : undefined,
    rows: input.rows,
    title: `${input.title} — ${input.rows.length} ${input.rows.length === 1 ? "row" : "rows"}`,
    totals: input.totals,
  });
  // The name column stays on screen while the figures scroll, and the header while the rows do.
  sheet.views = [{ showGridLines: false, state: "frozen", xSplit: 1, ySplit: start + 1 }];
  sheet.pageSetup = { fitToHeight: 0, fitToPage: true, fitToWidth: 1, orientation: "landscape", paperSize: 9 };
  return sheet;
}

export async function buildFieldCoachingBoardWorkbook(view: FieldCoachingBoardView, meta: BoardWorkbookMeta): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date(meta.generatedAtIso);

  const scope = scopeText(view);
  const generated = cairoDateTime(meta.generatedAtIso);
  const beforeRequired = `${view.month}-31` < view.requiredFrom;
  const provenance = [`${view.monthLabel} · ${scope}`, `Generated ${generated} (Cairo)`];
  const { totals } = view;

  buildHouseCoverSheet(workbook, {
    confidentialNote: CONFIDENTIAL_NOTE,
    rows: [
      ["Month", view.monthLabel],
      ["Line", view.line ?? "Every line"],
      ["Region", view.region ?? "Every region"],
      ["Planned rep-days", String(totals.planned)],
      ["Reports shared", String(totals.filed)],
      ["Did not take place", String(totals.notHeld)],
      ["Drafts", String(totals.drafts)],
      ["Owed", beforeRequired ? `${totals.owed} — a report is owed only from ${utcDate(view.requiredFrom)}` : String(totals.owed)],
      ["Waiting for the rep", String(totals.waitingRep)],
      ["Waiting for the Training Manager", String(totals.waitingTrainingManager)],
      ["Waiting for the second line", String(totals.waitingSecondLine)],
      ["Completed", String(totals.completed)],
      ["Overall average", totals.average === null ? "No shared report yet" : totals.average.toFixed(2)],
      ["Reports averaged", String(view.reportCount)],
      ["The Training Manager's own reports", "A row of their own after the District Managers; she plans no rep-days and owes no report, so both read \"Not asked\""],
      ["Times shown in", "Africa/Cairo"],
      ["Generated at", generated],
      ["Generated by", meta.role],
    ],
    subtitle: `${view.monthLabel} · ${scope}`,
    title: "Field coaching board",
  });

  tableSheet(workbook, {
    columns: COACH_COLUMNS,
    empty: `No District Manager planned a day with a rep, and nobody wrote a report, in this view in ${view.monthLabel}.`,
    name: "By coach",
    provenance,
    rows: view.rows.map(boardCoachCells),
    subtitle: "Each District Manager, then the Training Manager's own reports",
    title: "By coach",
    totals: [
      "Total",
      null,
      totals.planned,
      totals.filed,
      totals.notHeld,
      totals.drafts,
      totals.owed,
      totals.waitingRep,
      totals.waitingTrainingManager,
      totals.waitingSecondLine,
      totals.completed,
      totals.average,
    ],
  });

  tableSheet(workbook, {
    columns: SKILL_COLUMNS,
    empty: "No skill this month.",
    name: "Skills",
    provenance: [...provenance, `${view.reportCount} shared ${view.reportCount === 1 ? "report" : "reports"}, N/O left out`],
    rows: view.skills.map((skill) => [skill.sectionName, skill.name, skill.average, skill.rated, skill.notObserved, skill.owner]),
    subtitle: "The average of each skill over the month's shared reports",
    title: "Skills",
  });

  return workbook.xlsx.writeBuffer() as unknown as Promise<ArrayBuffer>;
}
