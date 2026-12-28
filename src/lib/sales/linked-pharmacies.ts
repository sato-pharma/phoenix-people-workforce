/**
 * Which distributor accounts are one pharmacy, for the lists that count a pharmacy once (owner, 28 Dec 2026).
 *
 * No rule of its own: the records are `loadSameShopGroups`' and the decision is `withSameShopCodes`', exactly as
 * Potential vs sales reads them, so the two can never disagree about what a pharmacy is linked to. An account that
 * nothing links to another is left out of the answer and stands alone.
 */

import { filedCodePairs, groupShops, type SalesLink } from "@/lib/phoenix-crm/potential-sales-rules";
import { withSameShopCodes, type SameShopGroup } from "@/lib/phoenix-crm/same-shop-rules";
import { loadSameShopGroups } from "@/lib/sales/same-shop-codes";
import { pharmacyKeyOf } from "@/lib/sales/sos-pharmacy-actions";

export type AccountRow = { distributorCode: string; clientCode: string; brickId: string };

/** Each account once, with every code it is filed under. */
function accountLinks(rows: readonly AccountRow[]): SalesLink[] {
  const accounts = new Map<string, { row: AccountRow; bricks: Set<string> }>();
  for (const row of rows) {
    if (!String(row.clientCode ?? "").trim()) continue;
    const key = pharmacyKeyOf(row);
    const held = accounts.get(key) ?? { row, bricks: new Set<string>() };
    held.bricks.add(String(row.brickId ?? "").trim().toUpperCase());
    accounts.set(key, held);
  }
  return [...accounts].map(([key, { row, bricks }]) => {
    const pairs = filedCodePairs(row.distributorCode, row.clientCode, row.brickId);
    // A code that is one shop only with its brick, seen in two bricks, is two shops under one code: never linked.
    const isTwoShops = bricks.size > 1 && pairs.some((pair) => pair.brickId !== null);
    return { customerId: key, pharmacyKey: key, pharmacyName: key, pairs: isTwoShops ? [] : pairs, waiting: false };
  });
}

/** Account → its pharmacy, for the accounts that share a pharmacy with another one here. */
export function linkedPharmaciesOf(links: readonly SalesLink[], groups: readonly SameShopGroup[]): Map<string, string> {
  const widened = withSameShopCodes(links, groups);
  const { shopOf, shops } = groupShops(widened);
  const linked = new Map<string, string>();
  for (const link of widened) {
    const shopId = shopOf(link);
    if ((shops.get(shopId)?.customers.size ?? 0) > 1) linked.set(link.pharmacyKey, shopId);
  }
  return linked;
}

export async function loadLinkedPharmacies(rows: readonly AccountRow[]): Promise<Map<string, string>> {
  const links = accountLinks(rows);
  // One channel of a company's list asks for them all (`phx_pharmacy_record_codes` matches by company).
  return linkedPharmaciesOf(links, await loadSameShopGroups(links.flatMap((link) => link.pairs.slice(0, 1))));
}
