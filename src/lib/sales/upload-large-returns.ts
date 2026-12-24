import { plural } from "@/lib/format/plural";
import { applyEpdaBonusDeduction } from "@/lib/sales/import-epda-bonus-deduction";
import type { CodedRow } from "@/lib/sales/normalizer/types";
import { periodProseLabel } from "@/lib/sales/periods";
import type { ValidationFinding } from "@/lib/sales/upload-validation";

// Large returns, named on the day the month is uploaded (owner, 2026-12-24: "Add the warning").
//
// A customer can buy a large order one month and send nearly all of it back the next, and until this the
// month said nothing: it was found weeks later, by asking. A return is ordinary, so a small one is never
// mentioned: a line is one product from one customer worth EGP 3,000 or more, which names a handful a file.
// It never blocks: the rows import exactly as the file has them.
//
// 🔴 Units are counted per product, never across products, and every pack sent back is counted, not the
// returns minus the new purchases: a customer who returns 160 and buys 60 returned 160.
// Pure, no I/O.

export const LARGE_RETURN_VALUE = 3000;
const MAX_ENTRIES = 12;

/** The lines a manager answers for. Head Office products are followed nowhere, so they are not named here. */
const FOLLOWED_LINES: ReadonlySet<string> = new Set(["CNS", "Pedia", "Anti Infective"]);

type ReturnRow = Pick<
  CodedRow,
  "areaCode" | "clientCode" | "clientName" | "distributorCode" | "invoiceDate" | "isDirect" | "officialLine" | "productCode" | "productName" | "qty" | "value"
>;

export type LargeReturn = {
  clientCode: string;
  clientName: string;
  productCode: string;
  productName: string;
  /** Units sent back in this file. */
  returned: number;
  /** Units bought in this file, returns not taken off. */
  bought: number;
  /** What the returned units are worth. */
  value: number;
};

/** What the same customers bought the month before, sales minus returns, by `purchaseKey`. */
export type PriorMonthPurchases = { period: string; uploaded: boolean; units: ReadonlyMap<string, number> };

export function purchaseKey(clientCode: string, productCode: string): string {
  return `${clientCode.trim()}|${productCode.trim().toUpperCase()}`;
}

/** Every large return in a file, the most valuable first. EPDA's rows are read as they will be stored. */
export function findLargeReturns(rows: readonly ReturnRow[]): LargeReturn[] {
  const found = new Map<string, LargeReturn>();
  for (const row of applyEpdaBonusDeduction([...rows], (r) => r.invoiceDate)) {
    if (row.isDirect || !FOLLOWED_LINES.has(row.officialLine) || !Number.isFinite(row.qty)) continue;
    const clientCode = (row.clientCode ?? "").trim();
    const clientName = (row.clientName ?? "").trim();
    if (!clientCode && !clientName) continue;
    const key = purchaseKey(clientCode || clientName, row.productCode);
    const line = found.get(key) ?? { clientCode, clientName, productCode: row.productCode, productName: row.productName, returned: 0, bought: 0, value: 0 };
    line.clientName ||= clientName;
    if (row.qty < 0) {
      line.returned -= row.qty;
      line.value += Number.isFinite(row.value) ? Math.abs(row.value) : 0;
    } else {
      line.bought += row.qty;
    }
    found.set(key, line);
  }
  return [...found.values()].filter((line) => line.value >= LARGE_RETURN_VALUE).sort((a, b) => b.value - a.value);
}

const units = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const egp = (n: number) => `EGP ${Math.round(n).toLocaleString("en-US")}`;

function describe(line: LargeReturn, prior: PriorMonthPurchases | null): string {
  const bought = [line.bought > 0 ? `${units(line.bought)} in this file` : "none in this file"];
  // A customer with no code cannot be looked up in the month before, so nothing is said about that month.
  if (prior?.uploaded && line.clientCode) {
    const before = prior.units.get(purchaseKey(line.clientCode, line.productCode)) ?? 0;
    bought.push(`${before > 0 ? units(before) : "none"} in ${periodProseLabel(prior.period)}`);
  }
  return `${line.productName}: ${units(line.returned)} returned, ${egp(line.value)}. Bought ${bought.join(" and ")}.`;
}

/** The warning, or null when the file has no large return. */
export function largeReturnsFinding(lines: readonly LargeReturn[], prior: PriorMonthPurchases | null): ValidationFinding | null {
  if (lines.length === 0) return null;
  const customers = new Set(lines.map((line) => line.clientCode || line.clientName)).size;
  const total = lines.reduce((sum, line) => sum + line.value, 0);
  const more = lines.length - MAX_ENTRIES;
  const notes = [
    `${customers} ${plural(customers, "customer")} returned ${egp(total)} of goods, counting only a product worth ${egp(LARGE_RETURN_VALUE)} or more.`,
    more > 0 ? `The ${MAX_ENTRIES} largest are listed and ${more} smaller ${more === 1 ? "one is" : "ones are"} not.` : "",
    prior && !prior.uploaded ? `${periodProseLabel(prior.period)} is not uploaded for this distributor, so what they bought then is not shown.` : "",
  ];
  return {
    code: "large_returns",
    severity: "warning",
    title: "Large returns",
    detail: notes.filter(Boolean).join(" "),
    count: lines.length,
    sampleRows: [],
    entries: lines.slice(0, MAX_ENTRIES).map((line) => ({
      who: line.clientName || line.clientCode,
      what: `${line.clientName && line.clientCode ? `(${line.clientCode}) ` : ""}${describe(line, prior)}`,
    })),
    fixHint: "You can import the file as it is. If one looks wrong, ask the distributor: a cancelled invoice looks the same as a return.",
  };
}
