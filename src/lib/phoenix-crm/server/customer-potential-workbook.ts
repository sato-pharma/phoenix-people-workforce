/**
 * The Customer potential board as one workbook (owner, 13 Dec 2026): a cover, one sheet per line with a column
 * per product family (each customer's prescriptions a month), and one sheet of pharmacies with every customer
 * linked to each and their potentials added up per product. Built from the board's own view, so the file holds
 * exactly what the reader's screen holds.
 */

import ExcelJS from "exceljs";

import { buildHouseCoverSheet, writeHouseTable, type CellValue, type TableColumn } from "@/lib/export/house-table-workbook";
import { potentialText } from "@/lib/phoenix-crm/customer-potential-rules";
import type { PotentialBoardView } from "@/lib/phoenix-crm/server/customer-potential-board";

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
    .map((pharmacy) => (pharmacy.satoCode ? `${pharmacy.name} (${pharmacy.satoCode})` : pharmacy.waitingForSatoCode ? `${pharmacy.name} (not linked yet, waiting for its Sato code)` : pharmacy.name))
    .join(" · ");
}

export async function buildPotentialBoardWorkbook(view: PotentialBoardView, preparedFor: string, generatedAtIso: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const generated = new Date(generatedAtIso).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Cairo" });
  const validated = Object.values(view.validatedByLine).reduce((sum, count) => sum + count, 0);
  const empty = Object.values(view.emptyByLine).reduce((sum, count) => sum + count, 0);

  buildHouseCoverSheet(workbook, {
    confidentialNote: "This workbook names customers, the reps who see them and the prescriptions each rep expects from them. It is for the people who read the Customer potential board, and goes to nobody else.",
    rows: [
      ["Whose customers", view.scopeText],
      ["Lines", view.lines.join(", ") || "None"],
      ["Validated PM customers", String(validated)],
      ["With a potential or a pharmacy", String(view.customers.length)],
      ["Nothing filled yet", String(empty)],
      ["Pharmacies linked", String(view.pharmacies.length)],
      ["Potential", "Prescriptions a month for each product, as the rep set it on the customer's page."],
      ["Prepared for", preparedFor],
      ["Generated", `${generated} (Cairo)`],
    ],
    subtitle: "Prescriptions a month per product, and the pharmacies near each customer",
    title: "Customer potential",
  });

  const taken = new Set<string>(["cover"]);
  for (const line of view.lines) {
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
      column("Customers", 48),
      column("Prescriptions a month by product", 48),
      column("Total Rx a month", 12, true),
    ],
    rows: view.pharmacies.map((pharmacy) => [
      pharmacy.pharmacyName,
      pharmacy.satoCode ?? "",
      pharmacy.lineNames.join(", "),
      pharmacy.customers.length,
      pharmacy.customers.map((customer) => (customer.repName ? `${customer.customerName} (${customer.repName})` : customer.customerName)).join(" · "),
      potentialText(pharmacy.potential),
      pharmacy.totalRx,
    ]),
    title: "Pharmacies · every customer linked to each, potentials added up",
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
