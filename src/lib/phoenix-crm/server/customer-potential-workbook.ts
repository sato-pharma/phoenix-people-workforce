/**
 * The Customer potential board as one workbook (owner, 13 Dec 2026): a cover, one sheet per line with a column
 * per product family (each customer's prescriptions a month), and one sheet of pharmacies with every customer
 * linked to each and their potentials added up per product. Since 17 Dec 2026 each line opens with its SUMMARY, the
 * districts then the reps, from the dashboard's own counts, so the file holds exactly what the reader's screen holds,
 * then its DAILY progress over the days picked on the screen: each day, each rep, and each rep on each day.
 */

import ExcelJS from "exceljs";

import { buildHouseCoverSheet, writeHouseTable, type CellValue, type TableColumn } from "@/lib/export/house-table-workbook";
import { potentialText } from "@/lib/phoenix-crm/customer-potential-rules";
import {
  filledShare,
  orderPotential,
  sumPotential,
  teamsOf,
  vacantTerritories,
  workingTerritories,
  type PotentialCounts,
  type PotentialTerritory,
} from "@/lib/phoenix-crm/potential-dashboard-rules";
import {
  dayRows,
  daysWorked,
  everyDay,
  orderProgress,
  periodText,
  pharmaciesFrom,
  progressIn,
  type PotentialPeriod,
  type PotentialProgress,
} from "@/lib/phoenix-crm/potential-progress-rules";
import type { PotentialBoardView } from "@/lib/phoenix-crm/customer-potential-rules";
import type { PotentialWorkbookView } from "@/lib/phoenix-crm/server/potential-dashboard";

function column(label: string, width: number, right = false): TableColumn {
  return right ? { label, right: true, width } : { label, width };
}

/** Excel refuses `[]:*?/\` in a sheet name and anything past 31 characters; two sheets never share one. */
function sheetName(base: string, taken: Set<string>): string {
  const clean = base.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet";
  let name = clean;
  for (let index = 2; taken.has(name.toLowerCase()); index += 1) {
    const suffix = ` (${index})`;
    name = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
  }
  taken.add(name.toLowerCase());
  return name;
}

function pharmaciesCell(pharmacies: PotentialBoardView["customers"][number]["pharmacies"]): string {
  return pharmacies
    .map((pharmacy) => {
      const notes = [pharmacy.byHand ? "added by hand" : "from the system", pharmacy.satoCode ?? (pharmacy.waitingForSatoCode ? "not linked yet, waiting for its Sato code" : "")].filter(Boolean);
      return `${pharmacy.name} (${notes.join(", ")})`;
    })
    .join(" · ");
}

/** One line's summary: its districts, then its reps, a column per product. A territory with nobody on it is said apart. */
function writeLineSummary(sheet: ExcelJS.Worksheet, line: string, territories: ReadonlyArray<PotentialTerritory>): void {
  const working = workingTerritories(territories);
  const vacant = vacantTerritories(territories);
  const vacantCustomers = sumPotential(vacant).customers;
  const total = sumPotential(working);
  const families = Object.keys(total.potential).sort((left, right) => left.localeCompare(right));
  const figures = (counts: PotentialCounts): CellValue[] => {
    const share = filledShare(counts);
    const from = pharmaciesFrom(everyDay(counts.days));
    return [
      counts.customers,
      counts.withPharmacies,
      from.system,
      from.hand,
      counts.ready,
      counts.filled,
      share === null ? "" : `${share.toFixed(1)}%`,
      ...families.map((family) => counts.potential[family] ?? 0),
      counts.totalRx,
    ];
  };
  const figureColumns = [
    column("Customers", 11, true),
    column("With pharmacies", 12, true),
    column("Pharmacies from the system", 14, true),
    column("Pharmacies added by hand", 14, true),
    column("Ready to fill", 11, true),
    column("Potential filled", 11, true),
    column("Filled %", 10, true),
    ...families.map((family) => column(family, Math.max(10, family.length + 2), true)),
    column("Total Rx a month", 12, true),
  ];

  const teams = teamsOf(working).map((team) => ({ ...team, ...sumPotential(working.filter((row) => row.teamId === team.teamId)) }));
  const next = writeHouseTable(sheet, 1, {
    columns: [column("District manager", 28), column("District", 28), column("Reps started", 28), ...figureColumns],
    rows: orderPotential(teams, "filled", (team) => team.teamName).map((team) => [team.teamManager ?? "Seat vacant", team.teamName, `${team.repsStarted} of ${team.reps}`, ...figures(team)]),
    title: `${line} · by district`,
    totals: [`${line} total`, "", `${total.repsStarted} of ${total.reps}`, ...figures(total)],
  });
  writeHouseTable(sheet, next + 1, {
    columns: [column("Rep", 28), column("Territory", 28), column("District manager", 28), ...figureColumns],
    rows: orderPotential(working, "filled", (row) => row.repName ?? "").map((row) => [row.repName, row.areaName, row.teamManager ?? "Seat vacant", ...figures(row)]),
    title: `${line} · by rep`,
    totals: [`${line} total`, "", "", ...figures(total)],
    ...(vacant.length > 0
      ? { note: `${vacant.length} vacant ${vacant.length === 1 ? "territory" : "territories"} with ${vacantCustomers} ${vacantCustomers === 1 ? "customer" : "customers"} not counted here.` }
      : {}),
  });
}

/** The days the daily sheets add up (null: every day since the start), and today in Cairo. */
export type PotentialWorkbookDays = { period: PotentialPeriod | null; today: string };

/** One line's progress over the days picked: by day, by rep, then every rep's own days, so a manager can filter either. */
function writeLineDaily(sheet: ExcelJS.Worksheet, line: string, territories: ReadonlyArray<PotentialTerritory>, { period, today }: PotentialWorkbookDays): void {
  const working = workingTerritories(territories);
  const { days } = sumPotential(working);
  const rows = dayRows(days, period, today);
  const picked: PotentialPeriod = period ?? rows.map((row) => row.day).reverse();
  const total = progressIn(days, picked);
  const families = Object.keys(total.potential).sort((left, right) => left.localeCompare(right));
  const figures = (progress: PotentialProgress): CellValue[] => [
    progress.filled,
    progress.withPharmacies,
    progress.links,
    progress.waiting,
    pharmaciesFrom(progress).system,
    pharmaciesFrom(progress).hand,
    ...families.map((family) => progress.potential[family] ?? 0),
    progress.totalRx,
  ];
  const figureColumns = [
    column("Customers filled", 11, true),
    column("Given pharmacies", 12, true),
    column("Pharmacies linked", 12, true),
    column("Waiting for a Sato code", 14, true),
    column("Pharmacies from the system", 14, true),
    column("Pharmacies added by hand", 14, true),
    ...families.map((family) => column(family, Math.max(10, family.length + 2), true)),
    column("Total Rx a month", 12, true),
  ];
  const onDay = (day: string) => working.filter((row) => daysWorked(row.days, [day]) > 0);
  const totals: CellValue[] = [`${line} total`, "", "", ...figures(total)];
  const when = picked.length > 0 ? periodText(picked) : "no progress yet";

  const afterDays = writeHouseTable(sheet, 1, {
    columns: [column("Day", 28), column("Reps with progress", 28), column("Reps with none", 28), ...figureColumns],
    rows: rows.map(({ day, progress }) => [periodText([day]), `${onDay(day).length} of ${working.length}`, `${working.length - onDay(day).length} of ${working.length}`, ...figures(progress)]),
    title: `${line} · day by day · ${when}`,
    totals,
  });
  const added = working.map((row) => ({ ...row, progress: progressIn(row.days, picked) }));
  const afterReps = writeHouseTable(sheet, afterDays + 1, {
    columns: [column("Rep", 28), column("Territory", 28), column("Days with progress", 28), ...figureColumns],
    rows: orderProgress(added, "filled", (row) => row.repName ?? "").map((row) => [row.repName, row.areaName, `${daysWorked(row.days, picked)} of ${picked.length}`, ...figures(row.progress)]),
    title: `${line} · by rep · ${when}`,
    totals,
  });
  writeHouseTable(sheet, afterReps + 1, {
    columns: [column("Day", 28), column("Rep", 28), column("Territory", 28), ...figureColumns],
    rows: rows.flatMap(({ day }) =>
      orderProgress(
        onDay(day).map((row) => ({ ...row, progress: progressIn(row.days, [day]) })),
        "filled",
        (row) => row.repName ?? "",
      ).map((row) => [periodText([day]), row.repName, row.areaName, ...figures(row.progress)]),
    ),
    title: `${line} · each rep on each day · ${when}`,
    totals,
  });
}

export async function buildPotentialBoardWorkbook(view: PotentialWorkbookView, preparedFor: string, generatedAtIso: string, daily: PotentialWorkbookDays): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const generated = new Date(generatedAtIso).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" });
  const validated = Object.values(view.validatedByLine).reduce((sum, count) => sum + count, 0);
  const empty = Object.values(view.emptyByLine).reduce((sum, count) => sum + count, 0);

  buildHouseCoverSheet(workbook, {
    confidentialNote: "This workbook names customers, the reps who see them and the prescriptions each rep expects from them. It is for the people who read the Customer potential board, and goes to nobody else.",
    rows: [
      ["Whose customers", view.scopeText],
      ["Chosen on the screen", view.chosenText],
      ["Lines", view.lines.join(", ") || "None"],
      ["Validated PM customers", String(validated)],
      [view.listed ? "Customers listed" : "With a potential or a pharmacy", String(view.customers.length)],
      ["Nothing filled yet", String(empty)],
      ["Pharmacies linked", String(view.pharmacies.length)],
      ["From the system, by hand", "Whether the rep chose the pharmacy from the list the system offered, or added it by hand. A pharmacy still waiting for its Sato code is in these two."],
      ["Potential", "Prescriptions a month for each product, as the rep set it on the customer's page."],
      ["Daily sheets", `${daily.period ? periodText(daily.period) : "Every day since the start"}. The other sheets show where each customer stands today.`],
      ["Prepared for", preparedFor],
      ["Generated", `${generated} (Cairo)`],
    ],
    subtitle: "Prescriptions a month per product, and the pharmacies near each customer",
    title: "Customer potential",
  });

  const taken = new Set<string>(["cover"]);
  for (const line of view.lines) {
    const summary = workbook.addWorksheet(sheetName(`${line} summary`, taken), { properties: { defaultRowHeight: 18 } });
    summary.views = [{ showGridLines: false }];
    writeLineSummary(summary, line, view.territories.filter((row) => row.lineName === line));

    const progress = workbook.addWorksheet(sheetName(`${line} daily`, taken), { properties: { defaultRowHeight: 18 } });
    progress.views = [{ showGridLines: false }];
    writeLineDaily(progress, line, view.territories.filter((row) => row.lineName === line), daily);

    const families = view.familiesByLine[line] ?? [];
    const customers = view.customers.filter((customer) => customer.lineName === line);
    const sheet = workbook.addWorksheet(sheetName(`${line} customers`, taken), { properties: { defaultRowHeight: 18 } });
    sheet.views = [{ showGridLines: false }];
    const columns: TableColumn[] = [
      column("Rep", 26),
      column("Territory", 28),
      column("Customer", 32),
      ...families.map((family) => column(family, Math.max(10, family.length + 2), true)),
      column("Total Rx a month", 12, true),
      column("Pharmacies", 48),
    ];
    const rows: CellValue[][] = customers.map((customer) => {
      const byFamily = new Map(customer.potential.map((entry) => [entry.family, entry.rxPerMonth]));
      return [
        customer.repName ?? "Seat vacant",
        customer.territoryName,
        customer.customerName,
        ...families.map((family) => byFamily.get(family) ?? ""),
        customer.totalRx,
        pharmaciesCell(customer.pharmacies),
      ];
    });
    const totals: CellValue[] = [
      `${line} total`,
      "",
      `${customers.length} customers`,
      ...families.map((family) => customers.reduce((sum, customer) => sum + (customer.potential.find((entry) => entry.family === family)?.rxPerMonth ?? 0), 0)),
      customers.reduce((sum, customer) => sum + customer.totalRx, 0),
      `${view.emptyByLine[line] ?? 0} of ${view.validatedByLine[line] ?? 0} validated PM customers have nothing filled yet`,
    ];
    writeHouseTable(sheet, 1, {
      columns,
      rows,
      title: `${line} · prescriptions a month by customer`,
      totals,
    });
  }

  const pharmacySheet = workbook.addWorksheet(sheetName("Pharmacies", taken), { properties: { defaultRowHeight: 18 } });
  pharmacySheet.views = [{ showGridLines: false }];
  writeHouseTable(pharmacySheet, 1, {
    columns: [
      column("Pharmacy", 32),
      column("Sato code", 12),
      column("Line", 14),
      column("Customers linked", 10, true),
      column("From the system", 10, true),
      column("Added by hand", 10, true),
      column("Customers", 48),
      column("Prescriptions a month by product", 48),
      column("Total Rx a month", 12, true),
    ],
    rows: view.pharmacies.map((pharmacy) => [
      pharmacy.pharmacyName,
      pharmacy.satoCode ?? "",
      pharmacy.lineNames.join(", "),
      pharmacy.customers.length,
      pharmacy.customers.filter((customer) => !customer.byHand).length,
      pharmacy.customers.filter((customer) => customer.byHand).length,
      pharmacy.customers.map((customer) => (customer.repName ? `${customer.customerName} (${customer.repName})` : customer.customerName)).join(" · "),
      potentialText(pharmacy.potential),
      pharmacy.totalRx,
    ]),
    title: "Pharmacies · every customer linked to each, potentials added up",
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
