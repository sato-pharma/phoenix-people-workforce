// Sales that were on an earlier weekly sheet of a month and are gone from the distributor's last one.
//
// A weekly sheet restates the month to date, so a product at a depot that sold in week 1 is still on the
// week 4 sheet. When it is not, de-cumulation keeps what it last read there and nothing takes it back. The
// usual cause is a move: Pharma Overseas' week 1 of October 2026 held most of its sales under "Unallocated
// POS", and from week 2 the same units stood under the named depots, so both were counted.
//
// NOTHING IS TAKEN OUT OF ANY FIGURE (owner, 23 Dec 2026, "Flag vanished products"): a line that is simply
// missing from the sheet looks the same as a line that moved, so the screen names them and a person checks.
//
// Pure. Read over the de-cumulated rows of every loaded sheet, whatever the viewer may see, because whether
// a cell came back is a fact about the sheets; only the viewer's own rows are ever summed or named.

import { cellKey, type DecumulableRow } from "@/lib/sales/weekly/decumulate";
import { weeklyDistributorIsCumulative } from "@/lib/sales/weekly/distributors";

/** One sheet of a distributor's month, as the period filters see it. */
export type WeeklySheetRef = { weekStart: string; weekNumber: number | null; batchId: string };

/** A product at a depot that an earlier sheet of the month carried and the last sheet does not. */
export type VanishedCell = {
  key: string;
  cycleMonth: string;
  lastSeenWeekNumber: number | null;
  /** The sheets after the last one that carried it, oldest first. Never empty. */
  laterSheets: WeeklySheetRef[];
};

export type VanishedDepotSale = {
  distributorCode: string;
  distributorName: string;
  branchName: string;
  productCode: string;
  productName: string;
  cycleMonth: string;
  lastSeenWeekNumber: number | null;
  lastSheetWeekNumber: number | null;
  /** What this selection still counts for it. */
  salesValue: number;
  salesUnits: number;
};

const NOTHING = 0.005;

const groupKey = (row: Pick<DecumulableRow, "distributorCode" | "cycleMonth">) =>
  `${row.distributorCode.trim().toUpperCase()}||${row.cycleMonth}`;
const fullKey = (row: DecumulableRow) => `${groupKey(row)}||${cellKey(row)}`;

/**
 * Every cell whose depot month went on without it. A month of one sheet has nothing to compare, a Direct
 * sheet is its own week and never restates the month, and an untagged row belongs to no month: none count.
 */
export function vanishedCells(realRows: readonly (DecumulableRow & { batchId: string })[]): VanishedCell[] {
  const sheets = new Map<string, Map<string, WeeklySheetRef>>();
  const lastSeen = new Map<string, { group: string; cycleMonth: string; weekStart: string; weekNumber: number | null }>();
  for (const row of realRows) {
    if (!row.cycleMonth || row.weekNumber == null || !row.weekStart) continue;
    if (!weeklyDistributorIsCumulative(row.distributorCode)) continue;
    const group = groupKey(row);
    const ofGroup = sheets.get(group) ?? new Map<string, WeeklySheetRef>();
    if (!ofGroup.has(row.weekStart)) ofGroup.set(row.weekStart, { weekStart: row.weekStart, weekNumber: row.weekNumber, batchId: row.batchId });
    sheets.set(group, ofGroup);
    const key = `${group}||${cellKey(row)}`;
    const seen = lastSeen.get(key);
    if (!seen || row.weekStart > seen.weekStart) {
      lastSeen.set(key, { group, cycleMonth: row.cycleMonth, weekStart: row.weekStart, weekNumber: row.weekNumber });
    }
  }
  const cells: VanishedCell[] = [];
  for (const [key, seen] of lastSeen) {
    const laterSheets = [...(sheets.get(seen.group)?.values() ?? [])]
      .filter((sheet) => sheet.weekStart > seen.weekStart)
      .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
    if (laterSheets.length > 0) cells.push({ key, cycleMonth: seen.cycleMonth, lastSeenWeekNumber: seen.weekNumber, laterSheets });
  }
  return cells;
}

/**
 * The vanished sales THIS selection counts, largest first. `viewRows` are the viewer's own filtered rows, so
 * nothing outside his scope is named and each amount is what his figures hold. A cell counts only when a
 * later sheet of its month is in the selection too: week 1 on its own is right as it stands.
 */
export function vanishedDepotSalesInView<
  T extends DecumulableRow & { distributorName: string; productName: string },
>(viewRows: readonly T[], cells: readonly VanishedCell[], sheetInView: (sheet: WeeklySheetRef & { cycleMonth: string }) => boolean): VanishedDepotSale[] {
  const wanted = new Map<string, { cell: VanishedCell; lastSheet: WeeklySheetRef }>();
  for (const cell of cells) {
    const lastSheet = cell.laterSheets.filter((sheet) => sheetInView({ ...sheet, cycleMonth: cell.cycleMonth })).at(-1);
    if (lastSheet) wanted.set(cell.key, { cell, lastSheet });
  }
  if (wanted.size === 0) return [];
  const sales = new Map<string, VanishedDepotSale>();
  for (const row of viewRows) {
    if (!row.cycleMonth || row.weekNumber == null) continue;
    const key = fullKey(row);
    const hit = wanted.get(key);
    if (!hit) continue;
    const sale = sales.get(key) ?? {
      distributorCode: row.distributorCode,
      distributorName: row.distributorName,
      branchName: row.branchName.trim() || row.branchCode,
      productCode: row.productCode,
      productName: row.productName,
      cycleMonth: row.cycleMonth,
      lastSeenWeekNumber: hit.cell.lastSeenWeekNumber,
      lastSheetWeekNumber: hit.lastSheet.weekNumber,
      salesValue: 0,
      salesUnits: 0,
    };
    sale.salesValue += row.salesValue;
    sale.salesUnits += row.netQty;
    sales.set(key, sale);
  }
  return [...sales.values()]
    // A stock-only line, or one whose sale was returned before it went, leaves nothing counted.
    .filter((sale) => Math.abs(sale.salesValue) >= NOTHING || Math.abs(sale.salesUnits) >= NOTHING)
    .map((sale) => ({ ...sale, salesValue: Number(sale.salesValue.toFixed(2)), salesUnits: Number(sale.salesUnits.toFixed(2)) }))
    .sort(
      (a, b) =>
        Math.abs(b.salesValue) - Math.abs(a.salesValue) ||
        b.cycleMonth.localeCompare(a.cycleMonth) ||
        a.branchName.localeCompare(b.branchName) ||
        a.productCode.localeCompare(b.productCode),
    );
}
