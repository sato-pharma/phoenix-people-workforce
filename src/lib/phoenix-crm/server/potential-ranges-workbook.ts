/**
 * Phoenix CRM — the Potential summary as an Excel file (owner, 27 Dec 2026: "build 1 and 2", the first of them). Two
 * files behind one button: the summary, with its regions, its reps, every filled customer and the ones above 15 nobody
 * visited; and the list of customers behind one figure, as it stands on the screen.
 *
 * BOTH ARE WRITTEN FROM WHAT THE SCREEN READS (`loadPotentialRangeFile`, `loadPotentialRangeCustomers`), so the file holds
 * no customer and no figure the reader's own screen would not show him. A reader who is told nothing of the fake visits
 * has no column that says there are any.
 */

import ExcelJS from "exceljs";

import { buildHouseCoverSheet, writeHouseTable, type CellValue, type HouseCoverInput, type HouseTableInput, type TableColumn } from "@/lib/export/house-table-workbook";
import {
  byRange,
  daysSince,
  filledOf,
  isNotVisited,
  listedCustomers,
  NOT_VISITED_DAYS,
  NOT_VISITED_TEXT,
  POTENTIAL_RANGES,
  rangeLabel,
  rangeOf,
  rangeStep,
  TOP_RANGE,
  type LeftOutSight,
  type RangeCounts,
  type RangeCustomer,
  type RangeCustomersPage,
  type RangeListChoice,
  type RangeProduct,
  type RangeTable,
} from "@/lib/phoenix-crm/potential-ranges-rules";
import type { PotentialRangeFile } from "@/lib/phoenix-crm/server/potential-ranges";

const DAY = "d mmm yyyy";
const COUNT = "#,##0";
const NOT_READ = "Not read";
const CONFIDENTIAL = "This workbook names customers, the reps who see them and the prescriptions each rep expects from them. It is for the people who read the Potential summary, and goes to nobody else.";

function text(label: string, width: number): TableColumn {
  return { label, width };
}

function figure(label: string, width = 10): TableColumn {
  return { label, width, right: true, numFmt: COUNT };
}

/** A day as Excel's own date, the days since 30 December 1899, so a column of them sorts and filters by time. */
function dayCell(day: string): number {
  return (Date.parse(`${day}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

/** Excel refuses `[]:*?/\` in a sheet name and anything past 31 characters. */
function sheetName(name: string): string {
  return name.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31);
}

const PRINTED = { fitToHeight: 0, fitToPage: true, fitToWidth: 1, orientation: "landscape", paperSize: 9 } as const;

/** The house cover, on one printed page, with room for its words at the right. */
function coverSheet(workbook: ExcelJS.Workbook, cover: HouseCoverInput): void {
  const sheet = buildHouseCoverSheet(workbook, cover);
  sheet.getColumn(4).width = 38;
  sheet.pageSetup = { ...sheet.pageSetup, ...PRINTED };
}

/** One table on a sheet of its own: its headings stay in sight and on every printed page, and every column can be filtered. */
function tableSheet(workbook: ExcelJS.Workbook, name: string, table: HouseTableInput): void {
  const sheet = workbook.addWorksheet(sheetName(name), { properties: { defaultRowHeight: 18 }, pageSetup: { ...PRINTED, printTitlesRow: "1:2" } });
  sheet.views = [{ showGridLines: false, state: "frozen", ySplit: 2 }];
  writeHouseTable(sheet, 1, table);
  sheet.getRow(2).height = 40;
  // The filter stops at the last row of data, so the total under it is never sorted into the rows.
  if (table.rows.length > 0) sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2 + table.rows.length, column: table.columns.length } };
}

const RANGE_COLUMNS = [...POTENTIAL_RANGES.map(({ label }) => figure(`${label} Rx`)), figure(`Above 15, ${NOT_VISITED_TEXT.toLowerCase()}`, 14), figure("Filled customers", 11)];

function rangeCells(row: { counts: RangeCounts; notVisited: number | null }): CellValue[] {
  return [...POTENTIAL_RANGES.map(({ value }) => row.counts[value]), row.notVisited ?? NOT_READ, filledOf(row.counts)];
}

/** Whose customer, and who he is. */
const WHO_COLUMNS = [text("Rep", 26), text("Area", 24), text("Customer", 32), text("Speciality", 22), { label: "Grade", width: 9 }, text("Brick", 24)];

function whoCells(customer: RangeCustomer): CellValue[] {
  return [customer.repName, customer.areaName, customer.name, customer.speciality, customer.grade, customer.brick];
}

function visitColumns(sight: LeftOutSight): TableColumn[] {
  return [
    { label: "Last visit", width: 17, numFmt: DAY },
    figure("Days since the last visit", 11),
    figure("All visits", 9),
    figure("Visits since the rep joined", 12),
    figure("By a manager alone, not in the visits", 14),
    ...(sight.alone === "fake" || sight.withManager === "fake" ? [figure("Fake location, not counted", 12)] : []),
    ...(sight.withManager === "not_counted" ? [figure("Not counted", 10)] : []),
  ];
}

function visitCells(customer: RangeCustomer, today: string, sight: LeftOutSight): CellValue[] {
  return [
    customer.lastVisit ? dayCell(customer.lastVisit) : "Not visited yet",
    customer.lastVisit ? daysSince(customer.lastVisit, today) : null,
    customer.visits,
    customer.visitsSinceJoined,
    customer.managerVisits,
    ...(sight.alone === "fake" || sight.withManager === "fake" ? [customer.fakeVisits] : []),
    ...(sight.withManager === "not_counted" ? [customer.notCounted] : []),
  ];
}

function coverRows(rows: ReadonlyArray<readonly [string, string]>, sight: LeftOutSight, preparedFor: string, generatedAtIso: string): Array<[string, string]> {
  const generated = new Date(generatedAtIso).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" });
  const fake = sight.alone === "fake" || sight.withManager === "fake";
  return [
    ...rows.map(([key, value]): [string, string] => [key, value]),
    ["Visits", "The rep's own visits on record since January 2026. A visit a manager made alone has a column of its own and is not in the count."],
    ...(fake ? [["Fake location", "A visit whose location is likely fake is in no count here or in the KPIs. It has a column of its own."] as [string, string]] : []),
    ...(sight.withManager === "not_counted" ? [["Not counted", "Visits left out of the KPIs. They are in no count here."] as [string, string]] : []),
    ["Prepared for", preparedFor],
    ["Generated", `${generated} (Cairo)`],
  ];
}

const FIGURES_SAID: [string, string] = ["What a number is", "How many customers. The ranges are prescriptions (Rx) a month, as the rep set them. 0 Rx is the rep's own answer, not a customer nobody filled."];
const NOT_VISITED_SAID: [string, string] = [NOT_VISITED_TEXT, `No visit by the rep or by a manager in the last ${NOT_VISITED_DAYS} days. A customer never visited is one of them.`];

/** The summary he is on: the lines, a product's regions, or a region's reps, with everything under it. */
export async function buildRangeSummaryWorkbook(file: PotentialRangeFile, preparedFor: string, generatedAtIso: string): Promise<Buffer> {
  const { choice, customers, page, sight, today } = file;
  const at = rangeStep(page, choice);
  const team = at.step === "reps" ? at.team : null;
  const products: Array<{ product: RangeProduct; table: RangeTable }> =
    at.step === "lines" ? at.lines.flatMap((line) => line.products.map(({ product }) => rangeStep(page, { product: product.family, team: null })).flatMap((step) => (step.step === "lines" ? [] : [{ product: step.product, table: step.table }]))) : [{ product: at.product, table: at.table }];
  const one = at.step === "lines" ? null : at.product.family;
  const teamsOf = (table: RangeTable) => {
    const teams = team ? table.teams.filter((entry) => entry.teamId === team.teamId) : table.teams;
    return choice.order ? byRange(teams, choice.order, (entry) => entry.teamName) : teams;
  };
  const vacant = products.reduce((sum, { table }) => sum + (team ?? table).vacant.filled, 0);
  const above = customers.flatMap((customer) => {
    const top = customer.products.filter(({ rx }) => rangeOf(rx) === TOP_RANGE);
    return top.length > 0 && isNotVisited(customer.lastVisit, today) ? [{ ...customer, products: top }] : [];
  });

  const workbook = new ExcelJS.Workbook();
  coverSheet(workbook, {
    confidentialNote: CONFIDENTIAL,
    rows: coverRows(
      [
        ["Chosen on the screen", [one ?? "Every product", at.step === "lines" ? null : at.product.lineName, team?.teamName].filter(Boolean).join(" · ")],
        ["Filled customers", customers.length.toLocaleString("en-GB")],
        [`Above 15 Rx, ${NOT_VISITED_TEXT.toLowerCase()}`, above.length.toLocaleString("en-GB")],
        FIGURES_SAID,
        ...(one ? [] : [["Every product", "Nothing is added across products: one customer is filled for several of them."] as const]),
        NOT_VISITED_SAID,
        ...(vacant > 0 ? [["Vacant areas", "Not counted here, as on the screen."] as const] : []),
      ],
      sight,
      preparedFor,
      generatedAtIso,
    ),
    subtitle: "Customers by range of prescriptions a month",
    title: "Potential summary",
  });

  if (at.step === "lines") {
    tableSheet(workbook, "Lines and products", {
      columns: [text("Line", 18), text("Product", 20), figure("Regions", 9), figure("Reps", 8), ...RANGE_COLUMNS],
      rows: products.map(({ product, table }) => [product.lineName, product.family, table.teams.length, table.reps, ...rangeCells(table)]),
      title: "Customers by line and product",
    });
  }
  if (!team) {
    tableSheet(workbook, "Regions", {
      columns: [text("Line", 18), text("Product", 20), text("Region", 26), text("Manager", 28), figure("Reps", 8), ...RANGE_COLUMNS],
      rows: products.flatMap(({ product, table }) => teamsOf(table).map((entry): CellValue[] => [product.lineName, product.family, entry.teamName, entry.teamManager ?? "Seat vacant", entry.reps.length, ...rangeCells(entry)])),
      title: `${one ?? "Every product"} · customers by region`,
      ...(one ? { totals: [`${one} total`, "", "", "", products[0].table.reps, ...rangeCells(products[0].table)] } : {}),
    });
  }
  tableSheet(workbook, "Reps", {
    columns: [text("Line", 18), text("Product", 20), text("Region", 26), text("Manager", 28), text("Rep", 28), text("Area", 24), figure("Customers on the list", 12), figure("Not filled yet", 10), ...RANGE_COLUMNS],
    rows: products.flatMap(({ product, table }) => {
      const reps = teamsOf(table).flatMap((entry) => entry.reps.map((rep) => ({ ...rep, team: entry })));
      return (choice.order ? byRange(reps, choice.order, (rep) => rep.repName) : reps).map((rep): CellValue[] => [
        product.lineName,
        product.family,
        rep.team.teamName,
        rep.team.teamManager ?? "Seat vacant",
        rep.repName,
        rep.areaName,
        rep.customers,
        rep.customers - rep.filled,
        ...rangeCells(rep),
      ]);
    }),
    title: `${one ?? "Every product"} · customers by rep`,
    ...(one
      ? {
          totals: ((reps) => [`${one} total`, "", "", "", "", "", reps.reduce((sum, rep) => sum + rep.customers, 0), reps.reduce((sum, rep) => sum + rep.customers - rep.filled, 0), ...rangeCells(team ?? products[0].table)])(
            teamsOf(products[0].table).flatMap((entry) => entry.reps),
          ),
        }
      : {}),
  });

  // A line's customers are down for that line's products alone, so each line has a sheet with a column a product.
  for (const line of [...new Set(products.map(({ product }) => product.lineName))]) {
    const families = products.filter(({ product }) => product.lineName === line).map(({ product }) => product.family);
    const rows = customers.filter((customer) => customer.lineName === line).sort((left, right) => left.repName.localeCompare(right.repName) || right.rx - left.rx || left.name.localeCompare(right.name));
    tableSheet(workbook, `${line} customers`, {
      columns: [...WHO_COLUMNS, ...families.map((family) => figure(one ? "Rx a month" : family, Math.max(11, family.length + 2))), ...visitColumns(sight)],
      rows: rows.map((customer) => {
        const rxOf = new Map(customer.products.map((entry) => [entry.family, entry.rx]));
        return [...whoCells(customer), ...families.map((family) => rxOf.get(family) ?? null), ...visitCells(customer, today, sight)];
      }),
      title: `${one ?? line} · every filled customer, prescriptions a month`,
    });
  }

  tableSheet(workbook, "Above 15, not visited", {
    columns: [text("Line", 18), ...WHO_COLUMNS, text("Above 15 Rx a month", 34), ...visitColumns(sight)],
    rows: above
      .sort((left, right) => left.lineName.localeCompare(right.lineName) || left.repName.localeCompare(right.repName) || right.rx - left.rx || left.name.localeCompare(right.name))
      .map((customer) => [customer.lineName, ...whoCells(customer), productsText(customer), ...visitCells(customer, today, sight)]),
    title: `Above 15 Rx a month and not visited in the last ${NOT_VISITED_DAYS} days`,
    ...(above.length === 0 ? { note: `Every customer above 15 Rx was visited in the last ${NOT_VISITED_DAYS} days.` } : {}),
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function productsText(customer: Pick<RangeCustomer, "products">): string {
  return customer.products.map(({ family, rx }) => `${family} ${rx}`).join(", ");
}

/** The list behind one figure, with the search, the filter and the order it has on the screen. */
export async function buildRangeCustomersWorkbook(page: RangeCustomersPage, choice: RangeListChoice, sight: LeftOutSight, preparedFor: string, generatedAtIso: string): Promise<Buffer> {
  const customers = listedCustomers(page, choice);
  const range = `${rangeLabel(page.range)} Rx a month`;
  const workbook = new ExcelJS.Workbook();
  coverSheet(workbook, {
    confidentialNote: CONFIDENTIAL,
    rows: coverRows(
      [
        ["Whose customers", [page.who.name, page.who.note].filter(Boolean).join(" · ")],
        ["Chosen on the screen", [page.product ?? "Every product", range, choice.notVisited ? NOT_VISITED_TEXT : null, choice.find.trim() ? `Matching "${choice.find.trim()}"` : null].filter(Boolean).join(" · ")],
        ["Customers", customers.length.toLocaleString("en-GB")],
        ...(choice.notVisited ? [NOT_VISITED_SAID] : []),
      ],
      sight,
      preparedFor,
      generatedAtIso,
    ),
    subtitle: `${page.product ?? "Every product"}, ${range}`,
    title: "Potential summary: customers",
  });
  tableSheet(workbook, "Customers", {
    columns: [text("Line", 18), ...WHO_COLUMNS, page.product ? figure("Rx a month") : text("Rx a month", 34), ...visitColumns(sight)],
    rows: customers.map((customer) => [customer.lineName, ...whoCells(customer), page.product ? customer.rx : productsText(customer), ...visitCells(customer, page.today, sight)]),
    title: `${page.product ?? "Every product"} · ${range}${choice.notVisited ? ` · ${NOT_VISITED_TEXT.toLowerCase()}` : ""}`,
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
