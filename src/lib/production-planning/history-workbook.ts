import ExcelJS from "exceljs";

import { systemIdentity } from "@/config/system-settings";
import {
  applyRightToLeftSheet,
  bandHeader,
  type CellValue,
  F,
  PCT_FMT,
  sanitizeSheetName,
  type TableColumn,
  UNITS_FMT,
  writeTable,
} from "@/lib/sales/sales-workbook-kit";

import {
  coerceProductionPlanningLanguage,
  PRODUCTION_PLANNING_WORKBOOK_FONT,
  productionPlanningStrings,
} from "./strings";
import type { WireProductionHistory } from "./wire";

/**
 * The production history as an Excel file — what each production found, used and left.
 *
 * Owner, 2026-12-06, passing on the planner's request: "عايزة أعرف لو عايزة أتابع الداتا القديمة كانت
 * الإدخالات قد إيه وأنتجت قد إيه … كان موجود علب قد إيه، أنتجنا قد إيه، واللي باقي قد إيه في شيت …
 * محتاجه شيت يبين الhistory قبل وبعد الانتاج". Three sheets:
 *
 *  1. the production closing — one row per production and material: at the factory before, brought
 *     from Sato's store, the formula's amount, left after, the factory's own balance, what was
 *     destroyed meanwhile, what was really used and the waste;
 *  2. the stock movements — every entry with the balance its lot held before it and after it;
 *  3. the disposals — what was destroyed, where, why, and whether it still stands.
 *
 * 🔴 FIGURES, NOT A MODEL. The plan workbook (workbook.ts) is live formulas over yellow inputs,
 * because that sheet is for trying a different plan. This one is a record of what happened, so every
 * quantity is the number the service worked out in BigInt micro units. The one formula is the waste
 * percent, which is a ratio of two cells on its own row and nothing a reader could change the
 * meaning of.
 *
 * Each table is FLAT — the production's name and date repeat on every row — so Excel's own filter
 * and pivot work on it without unmerging anything; "من باب المتابعة" is a reader who will filter.
 *
 * A cell with no figure yet (a production still waiting for the factory's balance has no measured
 * consumption) is left EMPTY, never zero: a zero there would read as "used nothing".
 */

/** Where every table starts: under the kit's three-row band and one blank row. */
const TABLE_START_ROW = 5;

export type ProductionHistoryWorkbookStats = {
  readonly disposals: number;
  readonly entries: number;
  readonly productions: number;
};

/** A quantity the service sent as text, as a cell: a number, or empty when there is none. */
function qty(text: string | null | undefined): CellValue {
  if (text === null || text === undefined || text === "") return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * One sheet: the band, one flat table, the filter and the frozen header.
 *
 * Quantities share a column across materials measured in different units — kilograms beside pieces —
 * so a single number format would print 106,000 boxes as "106,000.000" or 15.527 kg as "16". Each
 * quantity cell takes the format its own value needs instead: whole numbers plain, the rest to the
 * gram. The cell holds the full figure either way.
 */
function writeSheet(
  workbook: ExcelJS.Workbook,
  args: {
    readonly columns: readonly (TableColumn & { readonly quantity?: boolean })[];
    readonly heading: string;
    readonly note: string;
    readonly rows: CellValue[][];
    readonly rtl: boolean;
    readonly sheetName: string;
    readonly subheading: string;
  },
): void {
  const sheet = workbook.addWorksheet(sanitizeSheetName(args.sheetName));
  bandHeader(sheet, args.columns.length, args.heading, args.subheading);
  writeTable(sheet, TABLE_START_ROW, {
    columns: args.columns.map(({ quantity: _quantity, ...column }) => column),
    note: args.note,
    rows: args.rows,
    title: args.sheetName,
  });

  const headerRow = TABLE_START_ROW + 1;
  args.rows.forEach((cells, rowIndex) => {
    args.columns.forEach((column, columnIndex) => {
      if (!column.quantity) return;
      const value = cells[columnIndex];
      if (typeof value !== "number") return;
      sheet.getCell(headerRow + 1 + rowIndex, columnIndex + 1).numFmt = Number.isInteger(value) ? UNITS_FMT : "#,##0.000";
    });
  });
  if (args.rows.length > 0) {
    sheet.autoFilter = {
      from: { column: 1, row: headerRow },
      to: { column: args.columns.length, row: headerRow },
    };
  }

  // The direction and the face LAST, as in workbook.ts: the kit's pass is what puts every cell on one
  // family and strips the explicit left/right alignments that fight a sheet's own direction, so the
  // English sheet takes it too and then has its view flipped back.
  applyRightToLeftSheet(sheet, { fontFace: PRODUCTION_PLANNING_WORKBOOK_FONT });
  sheet.views = [{ rightToLeft: args.rtl, showGridLines: false, state: "frozen", ySplit: headerRow }];
}

export async function buildProductionHistoryWorkbook(
  history: WireProductionHistory,
  options: { lang?: unknown } = {},
): Promise<{ buffer: Buffer; stats: ProductionHistoryWorkbookStats }> {
  const S = productionPlanningStrings(coerceProductionPlanningLanguage(options.lang));
  const t = S.t;
  const rtl = S.dir === "rtl";
  const productName = S.name(history.product);
  const heading = `${t.historyTitle} — ${productName}`;
  const onlyRun = history.runId === null ? null : history.runs[0] ?? null;
  const subheading = onlyRun ? `${onlyRun.runLabel} · ${onlyRun.producedOn}` : `${t.moduleTitle} · ${history.generatedOn}`;

  const stageLabels: Record<WireProductionHistory["runs"][number]["stage"], string> = {
    awaiting_balance: t.execStageAwaiting,
    balanced: t.execStageBalanced,
    cancelled: t.execStageCancelled,
  };
  const sourceLabels: Record<string, string> = {
    adjustment: t.stockSourceAdjustment,
    delivery: t.stockSourceDelivery,
    disposal: t.stockSourceDisposal,
    factory_report: t.stockSourceFactoryReport,
    own_count: t.stockSourceOwnCount,
    production: t.stockHistoryProduction,
  };
  const reasonLabels: Record<string, string> = {
    expired: t.disposalReasonExpired,
    non_conforming: t.disposalReasonNonConforming,
    superseded: t.disposalReasonSuperseded,
  };
  const storeName = (row: { storeNameAr: string; storeNameEn: string }) =>
    S.name({ nameAr: row.storeNameAr, nameEn: row.storeNameEn });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = systemIdentity.appName;
  workbook.created = new Date();

  // ── 1. The production closing ──────────────────────────────────────────────────────────────────
  const closingFirstRow = TABLE_START_ROW + 2;
  const closingRows: CellValue[][] = history.runs.flatMap((run) =>
    run.lines.map((line) => [
      run.runLabel,
      run.producedOn,
      stageLabels[run.stage],
      qty(run.saleableBoxes ?? run.goodUnits),
      qty(run.sampleUnits),
      S.name(line),
      S.unitLabel(line.displayUnit),
      qty(line.before),
      qty(line.brought),
      qty(line.formula),
      qty(line.leftAfter),
      qty(line.factoryBalance),
      qty(line.disposed),
      qty(line.consumed),
      qty(line.waste),
      null,
    ]),
  );
  // The waste percent: waste over the formula's amount, on the row's own two cells. Only where both
  // exist — a production still waiting has neither, and its cell stays empty.
  closingRows.forEach((cells, index) => {
    const waste = cells[14];
    const formula = cells[9];
    if (typeof waste !== "number" || typeof formula !== "number" || !(formula > 0)) return;
    const excelRow = closingFirstRow + index;
    cells[15] = F(`IFERROR(O${excelRow}/J${excelRow},0)`, waste / formula);
  });
  writeSheet(workbook, {
    columns: [
      { label: t.historyColProduction, width: 22 },
      { label: t.runProducedOn, width: 13 },
      { label: t.historyColStatus, width: 22 },
      { label: t.execBoxesProduced, quantity: true, width: 14 },
      { label: t.execSamplesProduced, quantity: true, width: 14 },
      { label: t.colMaterial, width: 30 },
      { label: t.historyColUnit, width: 10 },
      { label: t.historyColBefore, quantity: true, width: 16 },
      { label: t.historyColBrought, quantity: true, width: 16 },
      { label: t.historyColFormula, quantity: true, width: 16 },
      { label: t.historyColLeftAfter, quantity: true, width: 16 },
      { label: t.historyColFactoryBalance, quantity: true, width: 16 },
      { label: t.historyColDisposed, quantity: true, width: 16 },
      { label: t.historyColConsumed, quantity: true, width: 16 },
      { label: t.historyColWaste, quantity: true, width: 13 },
      { label: t.execWastePct, numFmt: PCT_FMT, width: 11 },
    ],
    heading,
    note: closingRows.length === 0 ? t.historyRunsNone : t.historyNote,
    rows: closingRows,
    rtl,
    sheetName: t.historySheetRuns,
    subheading,
  });

  // ── 2. The stock movements ─────────────────────────────────────────────────────────────────────
  const entryRows: CellValue[][] = history.entries.map((entry) => [
    entry.asOfDate,
    entry.recordedOn,
    S.name(entry),
    S.unitLabel(entry.displayUnit),
    storeName(entry),
    entry.expiryDate ?? t.stockNoExpiry,
    sourceLabels[entry.source] ?? entry.source,
    qty(entry.balanceBefore),
    qty(entry.change),
    qty(entry.balanceAfter),
    entry.runLabel,
    entry.note,
    entry.recordedBy,
  ]);
  writeSheet(workbook, {
    columns: [
      { label: t.stockAsOf, width: 13 },
      { label: t.historyColRecordedOn, width: 13 },
      { label: t.colMaterial, width: 30 },
      { label: t.historyColUnit, width: 10 },
      { label: t.historyColStore, width: 22 },
      { label: t.stockExpiry, width: 13 },
      { label: t.historyColType, width: 16 },
      { label: t.historyColBalanceBefore, quantity: true, width: 15 },
      { label: t.historyColChange, quantity: true, width: 15 },
      { label: t.historyColBalanceAfter, quantity: true, width: 15 },
      { label: t.historyColProduction, width: 22 },
      { label: t.stockNote, width: 34 },
      { label: t.stockHistoryBy, width: 24 },
    ],
    heading,
    note: entryRows.length === 0 ? t.historyEntriesNone : t.historyNote,
    rows: entryRows,
    rtl,
    sheetName: t.historySheetEntries,
    subheading,
  });

  // ── 3. The disposals ───────────────────────────────────────────────────────────────────────────
  const disposalRows: CellValue[][] = history.disposals.map((disposal) => [
    disposal.asOfDate,
    S.name(disposal),
    S.unitLabel(disposal.displayUnit),
    storeName(disposal),
    disposal.expiryDate ?? t.stockNoExpiry,
    qty(disposal.disposed),
    qty(disposal.leftAfter),
    disposal.reason ? reasonLabels[disposal.reason] ?? disposal.reason : null,
    disposal.undone ? t.historyStatusUndone : t.historyStatusStanding,
    disposal.runLabel,
    disposal.note,
    disposal.recordedBy,
  ]);
  writeSheet(workbook, {
    columns: [
      { label: t.stockDisposeDate, width: 13 },
      { label: t.colMaterial, width: 30 },
      { label: t.historyColUnit, width: 10 },
      { label: t.historyColStore, width: 22 },
      { label: t.stockExpiry, width: 13 },
      { label: t.stockDisposedAmount, quantity: true, width: 15 },
      { label: t.historyColBalanceAfter, quantity: true, width: 15 },
      { label: t.stockDisposeReason, width: 24 },
      { label: t.historyColStatus, width: 12 },
      { label: t.historyColProduction, width: 22 },
      { label: t.stockNote, width: 34 },
      { label: t.stockHistoryBy, width: 24 },
    ],
    heading,
    note: disposalRows.length === 0 ? t.historyDisposalsNone : t.historyNote,
    rows: disposalRows,
    rtl,
    sheetName: t.historySheetDisposals,
    subheading,
  });

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    stats: { disposals: disposalRows.length, entries: entryRows.length, productions: history.runs.length },
  };
}

/** The download's name: the product, one production or all of them, and the Cairo date. ASCII only. */
export function productionHistoryWorkbookFilename(history: WireProductionHistory): string {
  // ASCII only, for the reason `productionPlanningWorkbookFilename` gives: the name travels in a
  // Content-Disposition header, where an Arabic letter is not a legal byte.
  const ascii = (text: string) => text.replace(/[^A-Za-z0-9 _-]/g, "").trim().replace(/ +/g, "-");
  const product = ascii(history.product.nameEn) || ascii(history.product.code) || "product";
  const run = history.runId === null ? "" : ascii(history.runs[0]?.runLabel ?? "");
  return `production-history-${product}${run ? `-${run}` : ""}-${history.generatedOn}.xlsx`;
}
