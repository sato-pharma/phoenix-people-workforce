/**
 * The Monthly Closing's own customer rows, product kept, for a set of distributor code pairs — the read behind Phoenix
 * CRM's Potential vs sales (owner, 17 Dec 2026). `phx_closing_customer_products_for_pairs` holds the closing's rules
 * (`supabase/migrations/20261217063635_closing_customer_products_for_pairs.sql`); this only calls it, in slices.
 *
 * It lives in the sales layer, beside Customer 360's `phx_closing_customers_for_pairs` reader, because Phoenix CRM's own
 * server code calls only its own `phoenix_crm_*` functions (`tests/phoenix-crm-boundary.test.ts`).
 */

import { getSupabaseAdmin, rpcAll } from "@/lib/supabase/server";

/**
 * The most code pairs one call carries. A call goes through all of the line's rows of those months however few pairs it
 * is asked for, so six calls of 1,500 for one CNS manager took 2.6 to 3.3 s and one of 9,000 takes 0.85 (25 Dec 2026).
 */
export const CLOSING_PAIRS_PER_CALL = 15_000;

export type ClosingCustomerPair = { distributorCode: string; clientCode: string; brickId: string | null };

export type ClosingCustomerProductRow = {
  period: string;
  distributorCode: string;
  /** The code as the function files it: lower case, without its leading zeros. */
  codeKey: string;
  areaCode: string | null;
  brickId: string | null;
  productCode: string;
  units: number;
  value: number;
};

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  const out = String(value ?? "").trim();
  return out.length > 0 ? out : null;
}

function amount(value: unknown): number {
  const out = Number(value);
  return Number.isFinite(out) ? out : 0;
}

/**
 * One line's rows over `periods` for `pairs`. Pass the line as the closing names it ("CNS", "Anti Infective"), and only
 * published months — the function does not decide that.
 */
export async function loadClosingCustomerProducts(officialLine: string, periods: ReadonlyArray<string>, pairs: ReadonlyArray<ClosingCustomerPair>): Promise<ClosingCustomerProductRow[]> {
  if (periods.length === 0 || pairs.length === 0) return [];
  const db = getSupabaseAdmin();
  const payload = pairs.map((pair) => ({ brick_id: pair.brickId, client_code: pair.clientCode, distributor_code: pair.distributorCode }));
  const calls: Array<Promise<Row[]>> = [];
  for (let at = 0; at < payload.length; at += CLOSING_PAIRS_PER_CALL) {
    calls.push(
      rpcAll<Row>(db, "phx_closing_customer_products_for_pairs", { p_line: officialLine, p_pairs: payload.slice(at, at + CLOSING_PAIRS_PER_CALL), p_periods: [...periods] }, [
        "period",
        "distributor_code",
        "code_key",
        "area_code",
        "brick_id",
        "product_code",
      ]),
    );
  }
  return (await Promise.all(calls)).flat().map((row) => ({
    period: String(row.period),
    distributorCode: String(row.distributor_code ?? "").toUpperCase(),
    codeKey: String(row.code_key ?? ""),
    areaCode: text(row.area_code),
    brickId: text(row.brick_id),
    productCode: String(row.product_code ?? ""),
    units: amount(row.units),
    value: amount(row.value),
  }));
}
