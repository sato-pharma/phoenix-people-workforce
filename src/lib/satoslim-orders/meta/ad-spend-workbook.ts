import ExcelJS from "exceljs";

import { HOUSE_XLSX_COLORS, houseBodyStyle, houseGeneratedAt, houseHeaderStyle, writeHouseMasthead } from "@/lib/export/house-xlsx-identity";
import { HOUSE_XLSX_FONT } from "@/lib/export/house-xlsx-palette";

import { columnLetter } from "../orders-workbook";
import {
  adAccountName,
  adApartGroups,
  adCampaignState,
  adDayLabel,
  adOrdersNotRead,
  costPerConfirmed,
  costPerOrder,
  SATOSLIM_CONFIRMED_FROM,
  salesPerEgp,
  type AdCosts,
  type AdMoney,
  type AdOrders,
} from "./ad-spend-shape";

/**
 * WHAT THE META ADS COST, as an Excel file: every campaign (none folded away) and every day of the chosen period, in the
 * house identity (SATO-DIS-2026-01) like the orders export. The Super Admin's alone, as the section it comes from.
 *
 * The totals line stands above the header and uses SUBTOTAL, so it adds up only the rows a filter leaves showing. A ratio
 * is worked out from those totals, never added up. A figure that cannot be known is an empty cell, never a zero.
 * Pure: exceljs, the house identity and the rules only, so the test builds it and reads it back.
 */

type Line = { name: string; account: string; state: string; objective: string; number: string; day: string | null; part: AdOrders & Partial<Pick<AdMoney, "spend" | "spendAsked" | "metaOrders">> };
type Column = { header: string; width: number; numFmt?: string; /** Added up on the totals line. */ sum?: true; /** Two added-up headers, one over the other. */ ratio?: [string, string]; value: (line: Line) => ExcelJS.CellValue };

const EGP = "#,##0.00";
const WHOLE = "#,##0";
const DATE = "dd mmm yyyy";
const money = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100) / 100);
const asMoney = (line: Line): AdMoney => ({ ...line.part, metaOrders: line.part.metaOrders ?? null, spend: line.part.spend ?? 0, spendAsked: line.part.spendAsked ?? 0 });

const FIGURES: readonly Column[] = [
  { header: "Spent (EGP)", width: 13, numFmt: EGP, sum: true, value: (l) => money(l.part.spend) },
  { header: "Orders", width: 9, numFmt: WHOLE, sum: true, value: (l) => l.part.orders },
  { header: "Meta's count after a click", width: 13, numFmt: WHOLE, sum: true, value: (l) => l.part.metaOrders ?? null },
  { header: "Products value (EGP)", width: 14, numFmt: EGP, sum: true, value: (l) => money(l.part.value) },
  { header: "Cost per order (EGP)", width: 12, numFmt: EGP, ratio: ["Spent (EGP)", "Orders"], value: (l) => money(costPerOrder(asMoney(l))) },
  { header: "Sales per EGP spent", width: 11, numFmt: EGP, ratio: ["Products value (EGP)", "Spent (EGP)"], value: (l) => money(salesPerEgp(asMoney(l))) },
  { header: "Spent since asked to confirm (EGP)", width: 15, numFmt: EGP, sum: true, value: (l) => money(l.part.spendAsked) },
  { header: "Orders since asked", width: 10, numFmt: WHOLE, sum: true, value: (l) => l.part.ordersAsked },
  { header: "Confirmed", width: 11, numFmt: WHOLE, sum: true, value: (l) => l.part.confirmed },
  { header: "Cost per confirmed order (EGP)", width: 14, numFmt: EGP, ratio: ["Spent since asked to confirm (EGP)", "Confirmed"], value: (l) => money(costPerConfirmed(asMoney(l))) },
  { header: "Confirmed value (EGP)", width: 14, numFmt: EGP, sum: true, value: (l) => money(l.part.confirmedValue) },
  { header: "WhatsApp never reached", width: 11, numFmt: WHOLE, sum: true, value: (l) => l.part.unreached },
  { header: "Canceled", width: 10, numFmt: WHOLE, sum: true, value: (l) => l.part.canceled },
];

const CAMPAIGN_COLUMNS: readonly Column[] = [
  { header: "Campaign", width: 38, value: (l) => l.name },
  { header: "Ad account", width: 15, value: (l) => l.account },
  { header: "Still spending?", width: 22, value: (l) => l.state },
  { header: "Made for", width: 17, value: (l) => l.objective },
  ...FIGURES,
  { header: "Meta's campaign number", width: 22, value: (l) => l.number },
];
const DAY_COLUMNS: readonly Column[] = [{ header: "Day (Cairo)", width: 27, numFmt: DATE, value: (l) => (l.day ? new Date(`${l.day}T00:00:00Z`) : null) }, ...FIGURES];

/** "OUTCOME_SALES" → "Sales". */
const objectiveWords = (objective: string | null) => {
  const words = (objective ?? "").replace(/^OUTCOME_/, "").replace(/_/g, " ").toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Not given";
};

export function adCostCampaignLines(costs: AdCosts): Line[] {
  return [
    ...costs.campaigns.map((campaign) => ({
      name: campaign.name,
      account: adAccountName(campaign.accountId),
      state: adCampaignState(campaign, costs.heldTo ?? campaign.lastSpentOn),
      objective: objectiveWords(campaign.objective),
      number: campaign.id,
      day: null,
      part: campaign,
    })),
    ...adApartGroups(costs).map((group) => ({ name: group.label, account: "", state: "", objective: "", number: group.numbered ? "Several" : "None", day: null, part: group.part })),
  ];
}

function writeSheet(workbook: ExcelJS.Workbook, name: string, columns: readonly Column[], lines: readonly Line[], input: { title: string; subtitle: string; provenance: string[] }) {
  const sheet = workbook.addWorksheet(name, { pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  columns.forEach((column, index) => {
    sheet.getColumn(index + 1).width = column.width;
  });
  const totalsRow = writeHouseMasthead(workbook, sheet, { ...input, columns: columns.length });
  // The note under the title is longer than the day sheet is wide, and Excel never grows a merged row by itself: it is
  // wrapped, and the row is given the lines it needs (a 9pt letter takes about 0.85 of a column-width unit).
  const wide = columns.reduce((sum, column) => sum + column.width, 0);
  const note = sheet.getCell(2, 1);
  note.alignment = { ...note.alignment, wrapText: true };
  sheet.getRow(2).height = 3 + 12 * Math.ceil((input.subtitle.length * 0.85) / wide);
  const headerRow = totalsRow + 1;
  const first = headerRow + 1;
  const last = Math.max(first, headerRow + lines.length);
  const cellOf = (header: string) => `${columnLetter(columns.findIndex((column) => column.header === header) + 1)}${totalsRow}`;
  const added = new Map(columns.filter((column) => column.sum).map((column) => [column.header, lines.reduce((sum, line) => sum + Number(column.value(line) ?? 0), 0)]));

  const totals = sheet.getRow(totalsRow);
  totals.height = 20;
  totals.getCell(1).value = "Totals of the rows shown";
  totals.getCell(1).font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 9 };
  totals.getCell(1).alignment = { vertical: "middle" };
  columns.forEach((column, index) => {
    if (!column.sum && !column.ratio) return;
    const cell = totals.getCell(index + 1);
    if (column.ratio) {
      const [over, under] = column.ratio;
      const divisor = added.get(under) ?? 0;
      cell.value = { formula: `IF(${cellOf(under)}=0,"",${cellOf(over)}/${cellOf(under)})`, result: divisor === 0 ? "" : (money((added.get(over) ?? 0) / divisor) ?? "") };
    } else {
      const letter = columnLetter(index + 1);
      cell.value = { formula: `SUBTOTAL(109,${letter}${first}:${letter}${last})`, result: money(added.get(column.header) ?? 0) ?? 0 };
    }
    cell.numFmt = column.numFmt ?? WHOLE;
    cell.font = { bold: true, color: { argb: HOUSE_XLSX_COLORS.deep }, name: HOUSE_XLSX_FONT, size: 10 };
    cell.alignment = { horizontal: "right", vertical: "middle" };
    cell.border = { bottom: { style: "thin", color: { argb: HOUSE_XLSX_COLORS.deep } } };
  });

  const header = sheet.getRow(headerRow);
  header.height = 46;
  columns.forEach((column, index) => {
    const cell = header.getCell(index + 1);
    cell.value = column.header;
    houseHeaderStyle(cell, { size: 9, center: true });
  });
  lines.forEach((line, lineIndex) => {
    const row = sheet.getRow(first + lineIndex);
    columns.forEach((column, index) => {
      const cell = row.getCell(index + 1);
      cell.value = column.value(line);
      houseBodyStyle(cell, { zebra: lineIndex % 2 === 1, size: 9 });
      if (column.numFmt) cell.numFmt = column.numFmt;
      cell.alignment = { horizontal: column.numFmt && column.numFmt !== DATE ? "right" : "left", vertical: "top", wrapText: !column.numFmt };
    });
  });
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: last, column: columns.length } };
  sheet.views = [{ state: "frozen", xSplit: 1, ySplit: headerRow, showGridLines: false, activeCell: `B${first}` }];
  sheet.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
}

export function buildSatoslimAdCostsExport(costs: AdCosts, input: { from: string; to: string; generatedAtIso: string }): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Phoenix Workforce";
  workbook.created = new Date(input.generatedAtIso);
  const from = costs.from ?? input.from;
  const to = costs.to ?? input.to;
  const period = `${adDayLabel(from)} to ${adDayLabel(to)} (Cairo days)`;
  const notRead = adOrdersNotRead(costs).orders;
  const notes =
    `Facebook and Instagram spend as Meta reports it, before tax. Orders are the live ones in the store; value is the products' value, without shipping and before returns. ` +
    `Confirmed means the buyer confirmed the order, counted from ${adDayLabel(SATOSLIM_CONFIRMED_FROM)}, when buyers were first asked.` +
    (notRead > 0 ? ` ${notRead.toLocaleString("en-US")} orders of ad accounts Phoenix does not read are not here.` : "");
  const provenance = [`Generated ${houseGeneratedAt(input.generatedAtIso)}`];
  const campaigns = adCostCampaignLines(costs);
  const days = [...costs.days].sort((a, b) => (a.day < b.day ? 1 : -1)).map((day) => ({ name: "", account: "", state: "", objective: "", number: "", day: day.day, part: day }));
  writeSheet(workbook, "Campaigns", CAMPAIGN_COLUMNS, campaigns, { provenance: [...provenance, `${costs.campaigns.length.toLocaleString("en-US")} campaigns`], subtitle: `Every campaign that spent, ${period}, beside the orders it brought. ${notes} Confidential.`, title: "Satoslim: what the Meta ads cost" });
  writeSheet(workbook, "By day", DAY_COLUMNS, days, { provenance: [...provenance, `${days.length.toLocaleString("en-US")} days`], subtitle: `Every day, ${period}. ${notes} Confidential.`, title: "Satoslim: what the Meta ads cost, day by day" });
  return workbook;
}
