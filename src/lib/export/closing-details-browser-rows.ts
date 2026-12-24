import type { BrowserFilterColumn } from "@/lib/export/browser-filter";
import type { NamedClosingDetailRow } from "@/lib/sales/closing-details-distributor-names";
// Value import from the dependency-free leaf, so this file stays safe in a client bundle.
import { countsInClosingHeadline } from "@/lib/sales/closing-headline";
import { distributorCompanyName } from "@/lib/sales/distributor-company";

// ─── Monthly Closing → Details, as a flat table for the browser filter ───────
//
// The rows are the Details tab's own rows — `loadMonthlyClosingDetails`, unpaged, with the
// distributor named by `nameClosingDetailDistributors` — the same loader the Details tab, its
// Export XLSX and the scoped workbook's Data sheet all read. This file only PICKS fields off each
// row and lays them out in a fixed column order. It adds no figure, prices nothing and sums
// nothing: `units` IS `row.qty`, `bonusUnits` IS `row.bonusQty`, `salesValue` IS `row.salesValue`,
// exactly as the closing engine resolved them (resolveClosingDetailSalesValue).
//
// Geography is shown by NAME (owner, 2026-10-26: "never use code always use name"); distributor,
// customer and product codes stay, as on every closing workbook. The brick falls back to its id only
// when the master has no name for it — the Details table's own rule.

export const CLOSING_DETAILS_BROWSER_COLUMNS = [
  { key: "invoiceDate", label: "Invoice date", kind: "text" },
  // The company, which the filter picks on, then the file the row came in.
  { key: "distributor", label: "Distributor", kind: "text" },
  { key: "distributorFile", label: "Distributor file", kind: "text" },
  { key: "region", label: "Region", kind: "text" },
  { key: "area", label: "Area", kind: "text" },
  { key: "brick", label: "Brick", kind: "text" },
  { key: "customerCode", label: "Customer code", kind: "text" },
  { key: "customer", label: "Customer", kind: "text" },
  { key: "address", label: "Address", kind: "text" },
  { key: "productCode", label: "Product code", kind: "text" },
  { key: "product", label: "Product", kind: "text" },
  { key: "family", label: "Family", kind: "text" },
  { key: "channel", label: "Channel", kind: "text" },
  { key: "inClosing", label: "In the closing", kind: "text" },
  { key: "units", label: "Units", kind: "figure" },
  { key: "bonusUnits", label: "Bonus units", kind: "figure" },
  { key: "salesValue", label: "Sales value (EGP)", kind: "figure" },
] as const satisfies readonly BrowserFilterColumn[];

export type ClosingDetailsBrowserColumnKey = (typeof CLOSING_DETAILS_BROWSER_COLUMNS)[number]["key"];

export type ClosingDetailsBrowserCell = string | number;

/** What the "In the closing" column says for one row. */
export function closingDetailsInClosingLabel(row: Pick<NamedClosingDetailRow, "exclusions" | "includedInClosing" | "isConfidential" | "isDirect">): string {
  if (countsInClosingHeadline(row)) return "Yes";
  return row.exclusions.length > 0 ? `No: ${row.exclusions.join(", ")}` : "No";
}

/** One Details row as cells, in CLOSING_DETAILS_BROWSER_COLUMNS order. Copies; computes nothing. */
export function projectClosingDetailRow(row: NamedClosingDetailRow): ClosingDetailsBrowserCell[] {
  const cells: Record<ClosingDetailsBrowserColumnKey, ClosingDetailsBrowserCell> = {
    invoiceDate: row.invoiceDate ?? "",
    // A row whose name the source mask left blank stays blank: never fall back to its code.
    distributor: row.distributorName && distributorCompanyName(row.distributorCode, row.distributorName),
    distributorFile: row.distributorName,
    region: row.operationalRegionName || row.regionName,
    area: row.areaName,
    brick: row.brickName || row.brickId,
    customerCode: row.clientCode,
    customer: row.clientName,
    address: row.clientAddress,
    productCode: row.productCode,
    product: row.productName,
    family: row.family,
    channel: row.isDirect ? "Direct" : "Distributor",
    inClosing: closingDetailsInClosingLabel(row),
    units: row.qty,
    bonusUnits: row.bonusQty,
    salesValue: row.salesValue,
  };
  return CLOSING_DETAILS_BROWSER_COLUMNS.map((column) => cells[column.key]);
}

/** What the rows route answers with. */
export type ClosingDetailsBrowserRowsPayload = {
  line: string;
  period: string;
  columns: readonly BrowserFilterColumn[];
  rows: ClosingDetailsBrowserCell[][];
};
