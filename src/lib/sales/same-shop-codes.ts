/**
 * Every group of distributor codes Phoenix holds as one shop, for the codes asked — the read behind Potential vs sales'
 * "everything the pharmacy bought" (owner, 24 Dec 2026). `phx_same_shop_codes` gathers them from the direct-order
 * pharmacies, the marketing pharmacies, the Phoenix CRM pharmacies' distributor links, the shops placed on the map and
 * the distributors' own customer lists; `src/lib/phoenix-crm/same-shop-rules.ts` decides which are one shop.
 *
 * It lives in the sales layer beside `closing-customer-products.ts`, because Phoenix CRM's own server code calls only
 * its own `phoenix_crm_*` functions (`tests/phoenix-crm-boundary.test.ts`).
 */

import { SAME_SHOP_KINDS, type SameShopGroup, type SameShopKind } from "@/lib/phoenix-crm/same-shop-rules";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

const text = (value: unknown): string | null => {
  const out = String(value ?? "").trim();
  return out.length > 0 ? out : null;
};

const isKind = (value: unknown): value is SameShopKind => (SAME_SHOP_KINDS as readonly unknown[]).includes(value);

/** The function's `[kind, group, distributor, code, brick, name, address, brick name]` rows as groups. */
export function sameShopGroupsOf(rows: unknown): SameShopGroup[] {
  if (!Array.isArray(rows)) throw new Error("The pharmacies' other distributor codes could not be read.");
  const groups = new Map<string, SameShopGroup>();
  for (const row of rows as unknown[][]) {
    const [kind, id, distributorCode, customerCode, brickId, name, address, brickName] = row;
    if (!isKind(kind)) continue;
    const key = `${kind}|${String(id)}`;
    const group = groups.get(key) ?? { kind, id: String(id), codes: [] };
    group.codes.push({
      distributorCode: String(distributorCode ?? ""),
      customerCode: String(customerCode ?? ""),
      brickId: text(brickId),
      name: text(name) ?? "",
      address: text(address),
      brickName: text(brickName),
    });
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** The groups holding any of `pairs`. One jsonb value comes back, so no row cap can cut it. */
export async function loadSameShopGroups(pairs: ReadonlyArray<{ distributorCode: string; codeKey: string }>): Promise<SameShopGroup[]> {
  const asked = [...new Set(pairs.map((pair) => `${pair.distributorCode}|${pair.codeKey}`))];
  if (asked.length === 0) return [];
  const { data, error } = await getSupabaseAdmin().rpc("phx_same_shop_codes", { p_pairs: asked });
  if (error) throw toQueryError(error);
  return sameShopGroupsOf(data);
}
