import { westernDigits } from "@/lib/phone/digits";
import { distributorCompanyCode, expandDistributorCompanies } from "@/lib/sales/distributor-company";

/**
 * What the "not in the database" form's pharmacy search does with a typed CODE (owner, 28 Dec 2026).
 *
 * The box searched names only, so an Ibn Sina code typed off an invoice answered "No pharmacy matches"
 * for a customer who was on the distributor's list all along.
 */

/** The typed text as a customer code, digits as 0–9 — or null when it can only be a name. */
export function typedCustomerCode(typed: string): string | null {
  const code = westernDigits(typed).trim();
  return /^[A-Za-z0-9-]{2,}$/.test(code) && /\d/.test(code) ? code : null;
}

/**
 * The customer lists one choice of distributor searches, the chosen one first (owner, 28 Dec 2026: "Search all
 * Ibn Sina"). Ibn Sina's files share ONE numbering, so whichever of them was chosen, all are searched. No other
 * company is widened: a code in EPDA's pharmacies file or EGD's branch file is some other shop's in the main one.
 */
export function customerListsToSearch(distributorCode: string): string[] {
  if (distributorCompanyCode(distributorCode) !== "IS") return [distributorCode];
  return [...new Set([distributorCode, ...expandDistributorCompanies(["IS"])])];
}

/**
 * A customer who is in several of those lists, once: the copy that has a name, then the list chosen first. The row
 * kept says which list it is from, because a sale is matched on that very pair.
 */
export function oneRowPerCustomer<Row extends { customer_code?: unknown; customer_name?: unknown; distributor_code?: unknown }>(
  rows: readonly Row[],
  lists: readonly string[],
): Row[] {
  const rank = (row: Row) =>
    (String(row.customer_name ?? "").trim() ? 0 : lists.length) + Math.max(lists.indexOf(String(row.distributor_code ?? "")), 0);
  const kept = new Map<string, Row>();
  for (const row of rows) {
    const key = String(row.customer_code ?? "");
    const before = kept.get(key);
    if (!before || rank(row) < rank(before)) kept.set(key, row);
  }
  return [...kept.values()];
}

const withoutLeadingZeros = (code: string) => code.trim().toLowerCase().replace(/^0+(?=.)/, "");

/**
 * Code matches first: the very code (Pharma Overseas pads its own with zeros nobody types), then the codes
 * that start with it, then the rest; the name matches follow in their own order. One row per code.
 */
export function mergeCodeAndNameMatches<Row extends { customer_code?: unknown }>(
  typedCode: string,
  codeRows: readonly Row[],
  nameRows: readonly Row[],
): Row[] {
  const wanted = withoutLeadingZeros(typedCode);
  const rank = (row: Row) => {
    const code = withoutLeadingZeros(String(row.customer_code ?? ""));
    if (code === wanted) return 0;
    return code.startsWith(wanted) ? 1 : 2;
  };
  const byCode = codeRows.map((row, index) => ({ index, rank: rank(row), row }));
  byCode.sort((a, b) => a.rank - b.rank || a.index - b.index);
  const seen = new Set<string>();
  return [...byCode.map((entry) => entry.row), ...nameRows].filter((row) => {
    const key = String(row.customer_code ?? "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
