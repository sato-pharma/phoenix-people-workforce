/**
 * Phoenix CRM — which codes are one pharmacy, for Potential vs sales (owner, 24 Dec 2026).
 *
 * His words: *"the pharmacies calculate the sales for this pharmacy from all distributors, not just Ibn Sina or POS …
 * even if direct order to this pharmacy to be calculated"*. A linked pharmacy carries the one or two codes it was
 * linked by. This says which OTHER codes are the same pharmacy, so everything it bought is read: every distributor's
 * code, and the Sato code its direct orders are booked under. Only the SALES are widened. What a rep may link, the
 * links themselves and the saved potential are not touched.
 *
 * `phx_same_shop_codes` gathers groups of codes held together by one record; the rules here decide, in this order:
 *   venue      a verified direct-order pharmacy: its distributor codes, its Sato code, those of venues merged into it
 *   marketing  a marketing pharmacy's distributor codes
 *   crm        a Phoenix CRM pharmacy's distributor links ("ONE SHOP, OR NO DISTRIBUTOR LINK", 13 Nov 2026)
 *   place      sheet shops at one Google place, under names that agree
 *   name       one name in one brick, held by ONE shop at every distributor — his own rule for a pharmacy named on a
 *              visit (18 Oct 2026, customer-360/pharmacy-matcher.ts, which may not be imported outside Customer 360)
 *
 * 🔴 CERTAIN, OR NOT COUNTED. A pharmacy is never given another pharmacy's boxes on a guess:
 *   - Two codes of one distributor under one name in one brick are two shops, and the name says nothing.
 *   - A pharmacy keeps the code it already has at a distributor; only a distributor it has no code at is added.
 *   - A name says where the shop is, or it is not sure: the place one row writes after the name must be the other row's
 *     too, or the brick's own ("الشفاء - حجازة" is not the "الشفاء" of the next village). Measured on production on 24 Dec
 *     2026 against the shops placed on the map: 391 pairs tied by name and 130 by a CRM link, every one the same place;
 *     without this line six were another village's shop.
 *   - A warehouse is never a pharmacy's other code (`classifyCustomerChannel`).
 *   - Two linked pharmacies that hold different codes at one distributor are two shops, and no tie may join them.
 *
 * Pure — no read and no server, React or Next import.
 */

import { pharmacyNamesAgree } from "@/lib/phoenix-crm/customer-potential-rules";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { DIRECT_ORDER_DISTRIBUTOR, groupShops, NEVER_COUNTED, pairKey, salesPair, type SalesLink, type SalesPair } from "@/lib/phoenix-crm/potential-sales-rules";
import { classifyCustomerChannel } from "@/lib/sales/customer-channel";
import { SHOP_BOOK_CODES, shopBookOf } from "@/lib/venues/shop-books";

// ── The name ───────────────────────────────────────────────────────────────────────────────────

/** The words every pharmacy's name carries. `phx_shop_name_key` holds the same list. */
const PHARMACY_WORDS: ReadonlySet<string> = new Set(["صيدليه", "صيدليات", "اجزخانه", "ص", "ل", "ه", "pharmacy", "pharmacies", "pharma", "ph", "phcy"]);

/** A shorter key names no shop. */
export const SHOP_NAME_MIN_KEY = 3;

/** A text's words, folded as `phoenix_crm_fold_name` folds a name, without "ال" and with "عبد" joined to its name. */
function shopWords(text: string): string[] {
  return customerNameKey(text)
    .replace(/(^| )عبد (?=\S)/g, "$1عبد")
    .split(" ")
    .map((word) => (word.startsWith("عبدال") && word.length > 6 ? `عبد${word.slice(5)}` : word.startsWith("ال") && word.length > 3 ? word.slice(2) : word))
    .filter((word) => word.length > 0 && !PHARMACY_WORDS.has(word));
}

/**
 * The words that NAME the shop: the first part of what the sheet writes that says anything. A distributor writes the
 * place after the name, behind a dash, a slash or a bracket ("الايمان - منشأة القناطر", "شيرين جابر / اكتوبر").
 */
function namingWords(name: string): string[] {
  for (const part of name.split(/[-–—_/\\(ـ]/)) {
    const words = shopWords(part);
    if (words.join("").length >= SHOP_NAME_MIN_KEY) return words;
  }
  return shopWords(name);
}

/** The database's `phx_shop_name_key`, step for step; "" is no name and never a key. */
export function shopNameKey(name: string): string {
  const key = namingWords(name).join("");
  return key.length >= SHOP_NAME_MIN_KEY ? key : "";
}

/** Words a sheet writes after a name that say nothing about where the shop is. */
const NOT_A_PLACE: ReadonlySet<string> = new Set(["جديده", "حديثه", "نقدي", "قطاعي", "شارع", "مركز", "مدينه", "فرع"]);

/** The place a row writes after its name, when it writes one. */
function writtenPlace(name: string): string[] {
  const naming = new Set(namingWords(name));
  return shopWords(name).filter((word) => word.length >= 3 && !naming.has(word) && !NOT_A_PLACE.has(word));
}

function holdsWord(word: string, words: ReadonlyArray<string>): boolean {
  return words.some((other) => other === word || (other.length >= 4 && word.includes(other)) || (word.length >= 4 && other.includes(word)));
}

/** Whether the place written in `row`'s name is one `other` writes too, or their brick's own name. */
function placeAgrees(row: SameShopCode, other: SameShopCode): boolean {
  const place = writtenPlace(row.name);
  const known = [...shopWords(other.name), ...shopWords(other.address ?? ""), ...shopWords(row.brickName ?? "")];
  return place.length === 0 || place.some((word) => holdsWord(word, known));
}

// ── The groups ─────────────────────────────────────────────────────────────────────────────────

/** Strongest first: a tie a person made comes before one a name made. */
export const SAME_SHOP_KINDS = ["venue", "marketing", "crm", "place", "name"] as const;
export type SameShopKind = (typeof SAME_SHOP_KINDS)[number];

/** One code in a group, as its own sheet or record writes the shop. */
export type SameShopCode = { distributorCode: string; customerCode: string; brickId: string | null; name: string; address: string | null; brickName: string | null };

/** Codes one record holds together. */
export type SameShopGroup = { kind: SameShopKind; id: string; codes: SameShopCode[] };

/** EPDA's pharmacies list files its own codes, each with its brick, so it is a book of its own here. */
const EPDA_PHARMACIES = "EP-PHS";

/** The company whose list a code is on; null for a channel this page does not tie (a tender, the Office, El Qema). */
function companyOf(distributorCode: string): string | null {
  const code = distributorCode.trim().toUpperCase();
  if (NEVER_COUNTED.has(code)) return null;
  if (code === DIRECT_ORDER_DISTRIBUTOR || code === EPDA_PHARMACIES) return code;
  return shopBookOf(code);
}

/** The pairs a tied code is read by: every channel of its company's list, as a code the rep typed is. */
function pairsOf(code: SameShopCode): SalesPair[] {
  const book = shopBookOf(code.distributorCode);
  const channels: readonly string[] = book ? SHOP_BOOK_CODES[book] : [code.distributorCode];
  return channels.flatMap((channel) => salesPair(channel, code.customerCode, code.brickId) ?? []);
}

/** Each company's codes in a set of pairs. A direct order is not a company's list: a shop may hold several Sato codes. */
function codesByCompany(pairs: ReadonlyArray<SalesPair>): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const pair of pairs) {
    const company = companyOf(pair.distributorCode);
    if (!company || company === DIRECT_ORDER_DISTRIBUTOR) continue;
    out.set(company, (out.get(company) ?? new Set<string>()).add(pair.codeKey));
  }
  return out;
}

/** Whether two shops hold different codes at one company, which makes them two shops. */
function areTwoShops(left: ReadonlyMap<string, ReadonlySet<string>>, right: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  return [...left].some(([company, codes]) => {
    const others = right.get(company);
    return others !== undefined && ![...codes].some((code) => others.has(code));
  });
}

/** What `group` gives a shop that holds `held` of its codes: the group's codes at each company, or nothing. */
function offeredBy(group: SameShopGroup, held: ReadonlySet<string>): Map<string, SameShopCode[]> {
  const byCompany = new Map<string, SameShopCode[]>();
  for (const code of group.codes) {
    const company = companyOf(code.distributorCode);
    if (company) byCompany.set(company, [...(byCompany.get(company) ?? []), code]);
  }
  const codeKeys = (codes: ReadonlyArray<SameShopCode>) => new Set(codes.flatMap((code) => pairsOf(code).map((pair) => pair.codeKey)));
  const oneShopAt = (company: string, codes: ReadonlyArray<SameShopCode>) => company === DIRECT_ORDER_DISTRIBUTOR || codeKeys(codes).size === 1;
  if (group.kind === "venue" || group.kind === "marketing") {
    return new Map([...byCompany].filter(([company, codes]) => oneShopAt(company, codes)));
  }
  const anchors = group.codes.filter((code) => pairsOf(code).some((pair) => held.has(pairKey(pair))));
  const samePlace = (code: SameShopCode) => anchors.some((anchor) => placeAgrees(anchor, code) && placeAgrees(code, anchor));
  if (group.kind === "crm") {
    return new Map([...byCompany].filter(([company, codes]) => oneShopAt(company, codes) && codes.every(samePlace)));
  }
  if (group.kind === "place") {
    const agreeing = [...byCompany].map(([company, codes]) => [company, codes.filter((code) => anchors.some((anchor) => pharmacyNamesAgree(anchor.name, code.name)))] as const);
    return new Map(agreeing.filter(([company, codes]) => codes.length > 0 && oneShopAt(company, codes)));
  }
  // A name: one shop at EVERY company and one direct-order pharmacy, or it is two shops' name and says nothing.
  const twoShops = [...byCompany.values()].some((codes) => codeKeys(codes).size !== 1);
  const warehouse = group.codes.some((code) => classifyCustomerChannel(code.name, code.customerCode, code.distributorCode) === "store");
  if (twoShops || warehouse) return new Map();
  return new Map([...byCompany].filter(([, codes]) => codes.every(samePlace)));
}

/**
 * Every link with the other codes of its pharmacy added. A link's own pairs stay first and untouched; a link with no code
 * is returned as it is, because nothing says which shop it is.
 */
export function withSameShopCodes(links: ReadonlyArray<SalesLink>, groups: ReadonlyArray<SameShopGroup>): SalesLink[] {
  const { shopOf, shops } = groupShops(links);
  const groupsOfPair = new Map<string, SameShopGroup[]>();
  for (const group of groups) {
    for (const key of new Set(group.codes.flatMap((code) => pairsOf(code).map(pairKey)))) groupsOfPair.set(key, [...(groupsOfPair.get(key) ?? []), group]);
  }

  const added = new Map<string, SalesPair[]>();
  for (const shop of shops.values()) {
    const held = new Set(shop.pairs.map(pairKey));
    const companies = new Set(codesByCompany(shop.pairs).keys());
    const own = [...new Set(shop.pairs.flatMap((pair) => groupsOfPair.get(pairKey(pair)) ?? []))];
    own.sort((left, right) => SAME_SHOP_KINDS.indexOf(left.kind) - SAME_SHOP_KINDS.indexOf(right.kind) || left.id.localeCompare(right.id));
    const extra: SalesPair[] = [];
    for (const group of own) {
      for (const [company, codes] of offeredBy(group, held)) {
        if (companies.has(company)) continue;
        if (company !== DIRECT_ORDER_DISTRIBUTOR) companies.add(company);
        extra.push(...codes.flatMap(pairsOf).filter((pair) => !held.has(pairKey(pair))));
      }
    }
    if (extra.length > 0) added.set(shop.shopId, [...new Map(extra.map((pair) => [pairKey(pair), pair])).values()]);
  }

  // 🔴 A code that two linked pharmacies would both be read by joins them into one shop (`groupShops`), so it is taken by
  // neither when they hold different codes at one distributor.
  const claims = new Map<string, Set<string>>();
  for (const shop of shops.values()) for (const pair of [...shop.pairs, ...(added.get(shop.shopId) ?? [])]) claims.set(pairKey(pair), (claims.get(pairKey(pair)) ?? new Set<string>()).add(shop.shopId));
  const companiesOf = new Map([...shops.values()].map((shop) => [shop.shopId, codesByCompany(shop.pairs)]));
  const joinsTwo = (key: string): boolean => {
    const ids = [...(claims.get(key) ?? [])];
    return ids.some((left, at) => ids.slice(at + 1).some((right) => areTwoShops(companiesOf.get(left) ?? new Map(), companiesOf.get(right) ?? new Map())));
  };

  return links.map((link) => {
    const extra = link.pairs.length > 0 ? (added.get(shopOf(link)) ?? []).filter((pair) => !joinsTwo(pairKey(pair))) : [];
    return extra.length > 0 ? { ...link, pairs: [...link.pairs, ...extra] } : link;
  });
}
