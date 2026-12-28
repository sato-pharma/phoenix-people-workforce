import { westernDigits } from "@/lib/phone/digits";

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
