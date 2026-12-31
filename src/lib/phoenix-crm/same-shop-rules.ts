/**
 * Phoenix CRM — which codes are one pharmacy, for Potential vs sales (owner, 24 Dec 2026).
 *
 * His words: *"the pharmacies calculate the sales for this pharmacy from all distributors, not just Ibn Sina or POS …
 * even if direct order to this pharmacy to be calculated"*. A linked pharmacy carries the one or two codes it was
 * linked by. This says which OTHER codes are the same pharmacy, so everything it bought is read: every distributor's
 * code, and the Sato code its direct orders are booked under. Only the SALES are widened. What a rep may link, the
 * links themselves and the saved potential are not touched.
 *
 * `phx_pharmacy_record_codes` gathers groups of codes held together by one record; the rules here decide, in this order:
 *   venue      a verified direct-order pharmacy: its distributor codes, its Sato code, those of venues merged into it
 *   marketing  a marketing pharmacy's distributor codes
 *   register   a pharmacy of the pharmacy register (src/lib/pharmacy-register), which judges the name, the address and how
 *              common the name is, over every distributor's list
 *   crm        a Phoenix CRM pharmacy's distributor links ("ONE SHOP, OR NO DISTRIBUTOR LINK", 13 Nov 2026)
 *
 * 🔴 A NAME FOUND ONCE IN A BRICK NO LONGER TIES A CODE BY ITSELF. It did for the first hours of 24 Dec 2026, and the map
 * could not judge it: a sheet shop is placed on the map by searching its name, so two namesakes land on one point. For a
 * name that 16 to 40 other bricks hold, about 1 such pair in 4 is two pharmacies. The register asks for the address too.
 * Two shops on one point of the map were tied the same way, and went with it.
 *
 * 🔴 CERTAIN, OR NOT COUNTED. A pharmacy is never given another pharmacy's boxes on a guess:
 *   - A pharmacy keeps the code it already has at a distributor; only a distributor it has no code at is added. The
 *     register alone may add a second code there: it knows a distributor that wrote one pharmacy down twice.
 *   - A rep's link says where the shop is, or it is not sure: the place one row writes after the name must be the other
 *     row's too, or the brick's own ("الشفاء - حجازة" is not the "الشفاء" of the next village).
 *   - Two linked pharmacies that hold different codes at one distributor are two shops, and no tie may join them, unless
 *     the register holds both codes as one pharmacy.
 *
 * Pure — no read and no server, React or Next import.
 */

import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { DIRECT_ORDER_DISTRIBUTOR, groupShops, NEVER_COUNTED, pairKey, salesPair, type SalesLink, type SalesPair } from "@/lib/phoenix-crm/potential-sales-rules";
import { runSteps, runStepsPaced } from "@/lib/platform/yield-to-event-loop";
import { SHOP_BOOK_CODES, shopBookOf } from "@/lib/venues/shop-books";

// ── The name ───────────────────────────────────────────────────────────────────────────────────

/** The words every pharmacy's name carries. */
const PHARMACY_WORDS: ReadonlySet<string> = new Set(["صيدليه", "صيدليات", "اجزخانه", "ص", "ل", "ه", "pharmacy", "pharmacies", "pharma", "ph", "phcy"]);

/** Fewer letters name no shop. */
const SHOP_NAME_MIN_LETTERS = 3;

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
    if (words.join("").length >= SHOP_NAME_MIN_LETTERS) return words;
  }
  return shopWords(name);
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

/** Strongest first: a tie a person made comes before one the sheets made. */
export const SAME_SHOP_KINDS = ["venue", "marketing", "register", "crm"] as const;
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

/**
 * Each company's codes in a set of pairs, as `identity` names them. A direct order is not a company's list: a shop may
 * hold several Sato codes.
 */
function codesByCompany(pairs: ReadonlyArray<SalesPair>, identity: (pair: SalesPair) => string = (pair) => pair.codeKey): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const pair of pairs) {
    const company = companyOf(pair.distributorCode);
    if (!company || company === DIRECT_ORDER_DISTRIBUTOR) continue;
    out.set(company, (out.get(company) ?? new Set<string>()).add(identity(pair)));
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
  // The register's own decision, two codes of one distributor included.
  if (group.kind === "register") return byCompany;
  if (group.kind === "venue" || group.kind === "marketing") {
    return new Map([...byCompany].filter(([company, codes]) => oneShopAt(company, codes)));
  }
  const anchors = group.codes.filter((code) => pairsOf(code).some((pair) => held.has(pairKey(pair))));
  const samePlace = (code: SameShopCode) => anchors.some((anchor) => placeAgrees(anchor, code) && placeAgrees(code, anchor));
  return new Map([...byCompany].filter(([company, codes]) => oneShopAt(company, codes) && codes.every(samePlace)));
}

/**
 * Every link with the other codes of its pharmacy added. A link's own pairs stay first and untouched; a link with no code
 * is returned as it is, because nothing says which shop it is.
 */
export function withSameShopCodes(links: ReadonlyArray<SalesLink>, groups: ReadonlyArray<SameShopGroup>): SalesLink[] {
  return runSteps(sameShopSteps(links, groups));
}

/** The same answer for the whole company's links, a little at a time: in one go it held the page server for 0.7 s. */
export function withSameShopCodesPaced(links: ReadonlyArray<SalesLink>, groups: ReadonlyArray<SameShopGroup>): Promise<SalesLink[]> {
  return runStepsPaced(sameShopSteps(links, groups));
}

function* sameShopSteps(links: ReadonlyArray<SalesLink>, groups: ReadonlyArray<SameShopGroup>): Generator<void, SalesLink[]> {
  const { shopOf, shops } = groupShops(links);
  const groupsOfPair = new Map<string, SameShopGroup[]>();
  for (const group of groups) {
    yield;
    for (const key of new Set(group.codes.flatMap((code) => pairsOf(code).map(pairKey)))) groupsOfPair.set(key, [...(groupsOfPair.get(key) ?? []), group]);
  }

  const added = new Map<string, SalesPair[]>();
  for (const shop of shops.values()) {
    yield;
    const held = new Set(shop.pairs.map(pairKey));
    const companies = new Set(codesByCompany(shop.pairs).keys());
    const own = [...new Set(shop.pairs.flatMap((pair) => groupsOfPair.get(pairKey(pair)) ?? []))];
    own.sort((left, right) => SAME_SHOP_KINDS.indexOf(left.kind) - SAME_SHOP_KINDS.indexOf(right.kind) || left.id.localeCompare(right.id));
    const extra: SalesPair[] = [];
    for (const group of own) {
      for (const [company, codes] of offeredBy(group, held)) {
        const isHeld = (code: SameShopCode) => pairsOf(code).some((pair) => held.has(pairKey(pair)));
        // At a distributor it has a code at, only the register may add, and only beside that very code.
        const isItsOwn = companies.has(company);
        if (isItsOwn && !(group.kind === "register" && codes.some(isHeld))) continue;
        if (company !== DIRECT_ORDER_DISTRIBUTOR) companies.add(company);
        const fresh = isItsOwn ? codes.filter((code) => !isHeld(code)) : codes;
        extra.push(...fresh.flatMap(pairsOf).filter((pair) => !held.has(pairKey(pair))));
      }
    }
    if (extra.length > 0) added.set(shop.shopId, [...new Map(extra.map((pair) => [pairKey(pair), pair])).values()]);
  }

  // 🔴 A code that two linked pharmacies would both be read by joins them into one shop (`groupShops`), so it is taken by
  // neither when they hold different codes at one distributor.
  const claims = new Map<string, Set<string>>();
  for (const shop of shops.values()) {
    yield;
    for (const pair of [...shop.pairs, ...(added.get(shop.shopId) ?? [])]) claims.set(pairKey(pair), (claims.get(pairKey(pair)) ?? new Set<string>()).add(shop.shopId));
  }
  const registered = new Map(groups.filter((group) => group.kind === "register").flatMap((group) => group.codes.flatMap((code) => pairsOf(code).map((pair) => [pairKey(pair), `register|${group.id}`] as const))));
  yield;
  const onePharmacy = (pair: SalesPair) => registered.get(pairKey(pair)) ?? pair.codeKey;
  const companiesOf = new Map([...shops.values()].map((shop) => [shop.shopId, codesByCompany(shop.pairs, onePharmacy)]));
  const joinsTwo = (key: string): boolean => {
    const ids = [...(claims.get(key) ?? [])];
    return ids.some((left, at) => ids.slice(at + 1).some((right) => areTwoShops(companiesOf.get(left) ?? new Map(), companiesOf.get(right) ?? new Map())));
  };
  yield;
  // Decided once a shop, not once a link: one pharmacy is linked by many customers.
  const given = new Map([...added].map(([shopId, extra]) => [shopId, extra.filter((pair) => !joinsTwo(pairKey(pair)))]));

  return links.map((link) => {
    const extra = link.pairs.length > 0 ? (given.get(shopOf(link)) ?? []) : [];
    return extra.length > 0 ? { ...link, pairs: [...link.pairs, ...extra] } : link;
  });
}
