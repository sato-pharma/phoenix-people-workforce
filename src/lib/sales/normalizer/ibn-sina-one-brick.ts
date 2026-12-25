import { SalesWorkflowError } from "@/lib/sales/contracts";
import { expandDistributorCompanies } from "@/lib/sales/distributor-company";
import { addressTokenOverlap, customerAddressTokens, normalizeCustomerNameKey } from "@/lib/sales/normalizer/customer-normalize";
import { normalizeCodeKey, numericCanonicalKey } from "@/lib/sales/normalizer/resolvers";
import { SAME_ADDRESS_MIN } from "@/lib/sales/normalizer/same-pharmacy-brick";
import type { getSupabaseAdmin } from "@/lib/supabase/server";

// One Ibn Sina pharmacy, one brick, in every list Ibn Sina sends (owner, 25 Dec 2026: "Build that", of
// "make the upload keep every Ibn Sina copy on the brick I saved"). Its files number their customers from
// ONE list, so a brick he ruled on in one of them is that pharmacy's brick in the others too.
//
// Why: a copy he had not ruled on was filed by the district Ibn Sina prints, and "MARAKEZ SOHAG KEBLY" is
// Sohag city to us. The Lacto file of 20 November alone put 86 pharmacies he had ruled on in a second area.
//
// 🔴 The other copy FOLLOWS the ruling and never becomes one: it is not stored at confidence 100, so when he
// changes his mind on the one he ruled, the others go with it at the next upload.
// 🔴 Two of his rulings on two bricks say nothing here: each list keeps its own.

export const IBN_SINA_LISTS: readonly string[] = expandDistributorCompanies(["IS"]);
/** How a copy that followed a ruling is stored; master-map/tree.ts says it in words. */
export const IBN_SINA_ONE_BRICK_SOURCE = "matched-ibn-sina-ruling";

export type IbnSinaRuling = { address: string; brickId: string; customerName: string };
export type IbnSinaRulingRow = { address?: unknown; brick_id?: unknown; customer_code?: unknown; customer_name?: unknown; distributor_code?: unknown };

/** The pharmacy's number in Ibn Sina's one list, or nothing for any other distributor. */
function ibnSinaCode(distributorCode: unknown, customerCode: unknown): string {
  if (!IBN_SINA_LISTS.includes(normalizeCodeKey(distributorCode))) return "";
  return numericCanonicalKey(customerCode) ?? normalizeCodeKey(customerCode);
}

export function indexIbnSinaRulings(rows: readonly IbnSinaRulingRow[]): Map<string, IbnSinaRuling[]> {
  const byCode = new Map<string, IbnSinaRuling[]>();
  for (const row of rows) {
    const code = ibnSinaCode(row.distributor_code, row.customer_code);
    const brickId = normalizeCodeKey(row.brick_id);
    if (!code || !brickId) continue;
    const ruling = { address: String(row.address ?? "").trim(), brickId, customerName: String(row.customer_name ?? "").trim() };
    byCode.set(code, [...(byCode.get(code) ?? []), ruling]);
  }
  return byCode;
}

/** A number is reused now and then: a different name at a different address is a different pharmacy. */
function isAnotherPharmacy(ruling: IbnSinaRuling, customerName: string, addresses: readonly string[]): boolean {
  const theirs = normalizeCustomerNameKey(ruling.customerName);
  const ours = normalizeCustomerNameKey(customerName);
  if (!theirs || !ours || theirs === ours) return false;
  const ruled = customerAddressTokens(ruling.address);
  return !addresses.some((address) => addressTokenOverlap(customerAddressTokens(address), ruled) >= SAME_ADDRESS_MIN);
}

/** The brick he ruled for this pharmacy in any of Ibn Sina's lists, or null when that settles nothing. */
export function ibnSinaRuledBrick(
  row: { addresses?: readonly string[]; customerCode: string; customerName?: string; distributorCode: string },
  rulings: ReadonlyMap<string, readonly IbnSinaRuling[]> | undefined,
): string | null {
  const code = rulings?.size ? ibnSinaCode(row.distributorCode, row.customerCode) : "";
  const known = code ? rulings!.get(code) ?? [] : [];
  if (new Set(known.map((ruling) => ruling.brickId)).size !== 1) return null;
  const same = known.some((ruling) => !isAnotherPharmacy(ruling, row.customerName ?? "", row.addresses ?? []));
  return same ? known[0]!.brickId : null;
}

const PAGE = 1000;

/**
 * His rulings in Ibn Sina's lists, keyset-paged like the customer map beside it. 🔴 It fails loudly: read as
 * "no rulings", one timeout would file every copy by its district again and store that.
 */
export async function loadIbnSinaRulings(supabase: ReturnType<typeof getSupabaseAdmin>): Promise<IbnSinaRulingRow[]> {
  const rows: IbnSinaRulingRow[] = [];
  for (let cursor = 0; ;) {
    const { data, error } = await supabase
      .from("source_of_sales_customer_map")
      .select("id,distributor_code,customer_code,customer_name,address,brick_id")
      .eq("active", true).eq("confidence", 100).in("distributor_code", [...IBN_SINA_LISTS])
      .gt("id", cursor).order("id", { ascending: true }).limit(PAGE);
    if (error) {
      throw new SalesWorkflowError("ibn_sina_rulings_unavailable", `Could not read the saved Ibn Sina bricks, so the sheet was not read. Try again. ${error.message}`, 500);
    }
    const page = (data ?? []) as unknown as (IbnSinaRulingRow & { id: number })[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
    cursor = Number(page[page.length - 1]!.id);
  }
}
