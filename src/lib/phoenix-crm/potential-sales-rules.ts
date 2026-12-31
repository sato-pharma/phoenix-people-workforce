/**
 * Phoenix CRM — Potential vs sales (owner, 17 Dec 2026).
 *
 * His words: *"A REP PUT DR SAMPLE 5RX SAGINKGO AND 10 ROYAFLOXACIN AND CHOSE THE PHARMACIES ... I WANT THIS PAGE TO
 * CONSIDER THE 5RX SAGINKGO AS A TARGET OF 5 BOXES SAGINKGO .. SO SHOW EACH DR % PER PRODUCT PER MONTH STARTING JULY
 * 2026 AND WILL HIGHLIGHT THE PHARMACIES ACTUALLY PAID FROM THE PHS DIDNOT ... ALSO U WILL ADD ACTUAL CONTRIBUTION OF
 * THIS DR TO RESPONSIBLE REP TOTAL SALES IN THIS MONTH"*. A pharmacy linked to several customers: *"Split by
 * prescriptions"*. Who opens it: the Customer potential board's readers, each in his own scope, and every rep for
 * his own customers.
 *
 * THE RULES, each decided here and nowhere else:
 *   - A customer's prescriptions a month for a product are that product's TARGET in boxes, every month: 1 Rx = 1 box.
 *     The potential saved today stands for every month shown, July 2026 included.
 *   - A product is its FAMILY (`source_of_sales_products.family`, the name the potential is saved under); the boxes of
 *     a family's strengths are added, because the target is said in boxes of the product. Nothing is ever added
 *     ACROSS products.
 *   - The sales are the PUBLISHED Monthly Closing's own (`phx_closing_customer_products_for_pairs`), read through the
 *     distributor codes of the pharmacies the rep linked. A month that is not published for the customer's line is
 *     "not closed yet", never a zero.
 *   - EVERYTHING THE PHARMACY BOUGHT, from every distributor and by direct order (owner, 24 Dec 2026): the other codes
 *     Phoenix is certain are the same pharmacy are added to the ones it was linked by (`same-shop-rules.ts`).
 *   - ONE SHOP: links that share a code, or the same pharmacy, are one shop. Its boxes and value of a product are split
 *     between every customer linked to it, company-wide, by their prescriptions of that product. A customer with no
 *     prescription of a product takes none of it.
 *   - An Ibn Sina code is one pharmacy on all three of its channels (IS, IS-S, IS-L), whichever one it is filed under.
 *   - A code that is not proof of a shop on its own (EP-PHS) counts only with its brick; El Qema (QM) never counts.
 *   - The CONTRIBUTION is the customer's share of the value sold in the areas his rep's seat held that month, over that
 *     seat's whole sales in the month (`phx_monthly_achievement`). No sales on the seat → no share, never 0%.
 *   - A pharmacy with no code on file is "No code on file", never "did not buy".
 *   - CNS ONLY: a pharmacy's boxes of a product are its invoiced boxes PLUS its Office share — the area's Office boxes of
 *     that product, divided by the pharmacy's own share of the area's own sales of it (`withOfficeShare`). The closing's
 *     Office rule is only read; this step down to the pharmacy is this page's own.
 *
 * Pure — no read and no server, React or Next import — so the rules are tested without a database.
 */

import { runSteps, runStepsPaced } from "@/lib/platform/yield-to-event-loop";
import { OTHER_SHOP_BOOKS, namedShopSalesOf, type OtherShopBook } from "@/lib/venues/shop-books";

/**
 * The three lines the closing tracks, as this page names them. Its own copy on purpose: Customer 360's code may not be
 * imported outside it (its verdict is advisory and never reaches another path — tests/customer-360-wiring.test.ts).
 */
export const POTENTIAL_SALES_LINES = [
  { code: "cns", label: "CNS", officialLine: "CNS" },
  { code: "pedia", label: "Pedia", officialLine: "Pedia" },
  { code: "anti_infective", label: "Anti Infective", officialLine: "Anti Infective" },
] as const;

export type PotentialSalesLineCode = (typeof POTENTIAL_SALES_LINES)[number]["code"];

/** A seat's or place's line name as the page's line code; null for a line the closing does not track. */
export function potentialSalesLineCode(raw: string | null | undefined): PotentialSalesLineCode | null {
  const key = String(raw ?? "").trim().toLowerCase().replace(/[-\s]+/g, "_");
  if (key === "cns") return "cns";
  if (key === "pedia") return "pedia";
  if (key === "anti_infective" || key === "anti_inf" || key === "antiinfective") return "anti_infective";
  return null;
}

export const POTENTIAL_SALES_FROM = "2026-07";
export const POTENTIAL_SALES_PAGE_ROWS = 25;
export const POTENTIAL_SALES_PATHS = {
  admin: "/admin/phoenix-crm/potential-sales",
  portal: "/employee-portals/potential-sales",
} as const;

export const POTENTIAL_SALES_AUDIENCE =
  "Potential vs sales is for the reps, for their own customers, and for district managers and above, SFE, the Training Manager, the Marketing Manager, product managers and the System Administrator.";

/** The one sentence that says what a target is. */
export const TARGET_RULE_TEXT =
  "Each prescription a month is a target of one box of that product, every month. The potential saved today stands for every month shown. A pharmacy shared by several customers is split between them by their prescriptions. A pharmacy's boxes are what it bought from every distributor and by direct order. In CNS the boxes are the pharmacy's own invoiced rows in the monthly closing; with the Office switch on, they also include its share of its area's Office boxes of that product, by its own sales of it.";

// ── Codes ──────────────────────────────────────────────────────────────────────────────────────

/** One distributor code of a shop, as the closing files it. `codeKey` is `pharmacyCodeKey`'s form. */
export type SalesPair = { distributorCode: string; codeKey: string; brickId: string | null };

/** A distributor whose code alone is not one shop: it counts only with its brick (customer-identity/suggestions). */
export const CODE_NEEDS_BRICK: ReadonlySet<string> = new Set(["EP-PHS"]);

/** El Qema: masked from every sales read (closing-source-mask). */
export const NEVER_COUNTED: ReadonlySet<string> = new Set(["QM"]);

/** The distributor channels a typed code reaches: Pharma Overseas files under PS and PS-T, Ibn Sina under three. */
export const TYPED_CODE_CHANNELS = {
  pharma_overseas: ["PS", "PS-T"],
  ibn_sina: ["IS", "IS-S", "IS-L"],
} as const;

/** `pharmacyCodeKey`: spaces, case and leading zeros dropped. */
export function salesCodeKey(code: string): string {
  return code.replace(/\s+/g, "").toLowerCase().replace(/^0+(?=.)/, "");
}

/**
 * A pair that may be read: a distributor and a code, a brick where the distributor needs one, never El Qema. A code of
 * zeros alone ("0", "0000", typed to get past the box) is no code: read as one, it made 14 pharmacies one shop.
 */
export function salesPair(distributorCode: unknown, code: unknown, brickId: unknown = null): SalesPair | null {
  const distributor = String(distributorCode ?? "").trim().toUpperCase();
  const key = salesCodeKey(String(code ?? ""));
  const brick = String(brickId ?? "").trim() || null;
  if (!distributor || !key || !/[1-9]/.test(key) || NEVER_COUNTED.has(distributor)) return null;
  if (CODE_NEEDS_BRICK.has(distributor) && !brick) return null;
  return { distributorCode: distributor, codeKey: key, brickId: CODE_NEEDS_BRICK.has(distributor) ? brick : null };
}

/** A box the rep typed: one cell can hold two codes ("805681/1520695", "829575 \ 1533576"). */
export function typedCodePairs(kind: keyof typeof TYPED_CODE_CHANNELS, raw: unknown): SalesPair[] {
  const codes = String(raw ?? "")
    .split(/[/\\,;|]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return codes.flatMap((code) => TYPED_CODE_CHANNELS[kind].flatMap((distributor) => salesPair(distributor, code) ?? []));
}

/**
 * The pairs of a code already filed under ONE distributor: a Phoenix CRM pharmacy's distributor link, a marketing
 * pharmacy's mapped code, a direct-order venue's code. An Ibn Sina code is the same pharmacy on all three of its channels
 * and is billed on whichever one the product ships through, so it is read on every one, as a typed code is (owner,
 * 24 Dec 2026: "Count all three Ibn Sina channels in Potential vs sales"). Read on its own channel alone, a pharmacy
 * filed under IS hid everything it bought on IS-S and IS-L. Every other distributor is read as it is filed; the tender
 * channel (IS-T) is not one of the three.
 */
export function filedCodePairs(distributorCode: unknown, code: unknown, brickId: unknown = null): SalesPair[] {
  const filed = salesPair(distributorCode, code, brickId);
  if (!filed) return [];
  const channels: readonly string[] = TYPED_CODE_CHANNELS.ibn_sina;
  return channels.includes(filed.distributorCode) ? channels.map((channel) => ({ ...filed, distributorCode: channel })) : [filed];
}

/**
 * The pairs of a CNS link's other-distributor codes, "<book>:<code>[/<code>]" each (owner, 18 Dec 2026: "any
 * distributor. CNS only."): every channel of that company's book, as a typed code reaches both of its own. An entry
 * of no known book, or of Ibn Sina or Pharma Overseas (their own columns hold those), is read as nothing. A shop the
 * owner named with its own channel and brick (`EVERY_LINES_NAMED_SHOPS`' `sales`, an EP-PHS shop) is read from that
 * pair alone.
 */
export function otherBookPairs(entries: unknown): SalesPair[] {
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    const text = String(entry ?? "");
    const at = text.indexOf(":");
    const book = at > 0 ? text.slice(0, at) : "";
    if (!Object.prototype.hasOwnProperty.call(OTHER_SHOP_BOOKS, book)) return [];
    const channels: readonly string[] = OTHER_SHOP_BOOKS[book as OtherShopBook];
    return text
      .slice(at + 1)
      .split(/[/\\,;|]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .flatMap((code) => {
        // 🔴 A shop the owner named off the book's own channels (EP-PHS) is read from its channel and brick alone.
        const named = namedShopSalesOf(book, code);
        if (named) return [salesPair(named.distributorCode, code, named.brickId)].flatMap((pair) => pair ?? []);
        return channels.flatMap((distributor) => salesPair(distributor, code) ?? []);
      });
  });
}

/** The key one closing row and one pair share. */
export function pairKey(pair: Pick<SalesPair, "distributorCode" | "codeKey" | "brickId">): string {
  return `${pair.distributorCode}|${pair.codeKey}|${CODE_NEEDS_BRICK.has(pair.distributorCode) ? (pair.brickId ?? "") : ""}`;
}

// ── Shops ──────────────────────────────────────────────────────────────────────────────────────

/** One pharmacy link of a customer, with every code it reaches the closing by. */
export type SalesLink = {
  customerId: string;
  pharmacyKey: string;
  pharmacyName: string;
  pairs: SalesPair[];
  /** A direct-order pharmacy whose Sato code is not on it yet. */
  waiting: boolean;
};

export type SalesShop = { shopId: string; name: string; pairs: SalesPair[]; customers: Set<string> };

/** Which shop each link is, and every shop with its codes and customers. Shared by every reader of one read: never change it. */
export type ShopGrouping = { shopOf: (link: SalesLink) => string; shops: Map<string, SalesShop> };

/**
 * Links that share a pharmacy or any code are ONE shop. Union-find, so a chain of shared codes is one shop too. A shop's
 * id is the first of its codes and pharmacies in text order.
 *
 * 🔴 COMPANY-WIDE IT IS ~20,000 LINKS AND ~100,000 CODES, ON THE PAGE SERVER'S ONE THREAD. Every code is spelled once
 * and carried as a number after that: joined as text it took half a second, and one open of Potential vs sales asked
 * for it four times (31 Dec 2026). The company's own grouping is held with the company's links
 * (`server/potential-sales.ts`), never worked out again per reader.
 */
export function groupShops(links: ReadonlyArray<SalesLink>): ShopGrouping {
  const names: string[] = [];
  const parent: number[] = [];
  const add = (name: string): number => {
    names.push(name);
    parent.push(parent.length);
    return parent.length - 1;
  };
  const find = (node: number): number => {
    let root = node;
    while (parent[root] !== root) root = parent[root];
    for (let at = node; at !== root; ) {
      const next = parent[at];
      parent[at] = root;
      at = next;
    }
    return root;
  };
  const join = (left: number, right: number) => {
    const a = find(left);
    const b = find(right);
    if (a !== b) {
      if (names[a] < names[b]) parent[b] = a;
      else parent[a] = b;
    }
  };
  const pharmacies = new Map<string, number>();
  const codes = new Map<string, number>();
  const codesOf: number[][] = [];
  for (const link of links) {
    let pharmacy = pharmacies.get(link.pharmacyKey);
    if (pharmacy === undefined) {
      pharmacy = add(`p:${link.pharmacyKey}`);
      pharmacies.set(link.pharmacyKey, pharmacy);
    }
    const own: number[] = [];
    for (const pair of link.pairs) {
      const key = pairKey(pair);
      let code = codes.get(key);
      if (code === undefined) {
        code = add(`c:${key}`);
        codes.set(key, code);
      }
      join(pharmacy, code);
      own.push(code);
    }
    codesOf.push(own);
  }
  const shopOf = (link: SalesLink): string => {
    const pharmacy = pharmacies.get(link.pharmacyKey);
    return pharmacy === undefined ? `p:${link.pharmacyKey}` : names[find(pharmacy)];
  };
  const shops = new Map<string, SalesShop>();
  // A code belongs to one shop, so whether it is on its shop yet is one mark a code.
  const listed = new Set<number>();
  links.forEach((link, at) => {
    const shopId = shopOf(link);
    let shop = shops.get(shopId);
    if (!shop) {
      shop = { shopId, name: link.pharmacyName, pairs: [], customers: new Set<string>() };
      shops.set(shopId, shop);
    }
    shop.customers.add(link.customerId);
    const own = codesOf[at];
    link.pairs.forEach((pair, index) => {
      if (listed.has(own[index])) return;
      listed.add(own[index]);
      shop.pairs.push(pair);
    });
  });
  return { shopOf, shops };
}

// ── Sales ──────────────────────────────────────────────────────────────────────────────────────

/** One row of `phx_closing_customer_products_for_pairs`. */
export type ClosingProductRow = {
  period: string;
  distributorCode: string;
  codeKey: string;
  brickId: string | null;
  areaCode: string | null;
  productCode: string;
  units: number;
  value: number;
};

type FamilySale = { units: number; value: number; byArea: Map<string, number> };

/** What each shop bought, per month and family. A row no shop holds is dropped. */
export function shopSales(rows: ReadonlyArray<ClosingProductRow>, shopOfPair: ReadonlyMap<string, string>, familyOf: (productCode: string) => string | null): Map<string, Map<string, Map<string, FamilySale>>> {
  const out = new Map<string, Map<string, Map<string, FamilySale>>>();
  for (const row of rows) {
    const shopId = shopOfPair.get(pairKey(row));
    const family = familyOf(row.productCode);
    if (!shopId || !family) continue;
    const months = out.get(shopId) ?? new Map<string, Map<string, FamilySale>>();
    const families = months.get(row.period) ?? new Map<string, FamilySale>();
    const sale = families.get(family) ?? { units: 0, value: 0, byArea: new Map<string, number>() };
    sale.units += row.units;
    sale.value += row.value;
    const area = row.areaCode ?? "";
    sale.byArea.set(area, (sale.byArea.get(area) ?? 0) + row.value);
    families.set(family, sale);
    months.set(row.period, families);
    out.set(shopId, months);
  }
  return out;
}

// ── The Office share (CNS) ─────────────────────────────────────────────────────────────────────

/**
 * The lines whose closing carries an Office channel spread over the areas — CNS only.
 *
 * His words (17 Dec 2026): *"IN CNS WHEN COUNTING THE ACTUAL PER DR PER PH INCLUDE THE OFFICE SHARE FOR THIS PH FOR THIS
 * PRODUCT SO TO BE CUSTOMER INVOICED ROWS OF THE TAGGED PRODUCT + OFFICE SHARE FOR THIS CUSTOMER THIS PRODUCT"*; how
 * the area's Office is divided: *"BY ITS OWN PRODUCT SALES BUT DO NOT TOUCH THE CLOSING RULE, WORK WITH THIS RULE HERE
 * ONLY"*. So the locked Office golden rule (`office-allocation.ts`) is only READ — the area's Office boxes of each
 * product come from the published closing's own Office grid — and the step from the area down to one pharmacy is this
 * page's rule and nobody else's.
 */
export const OFFICE_SHARE_LINES: ReadonlySet<string> = new Set(["cns"]);

/** A direct order is outside the closing's retail grid, so it neither takes nor weighs in an Office share. */
export const DIRECT_ORDER_DISTRIBUTOR = "DIRECTREQ";

/** One area's Office of one product in one month, and the area's own (non-Office) boxes of it — the share's base. */
export type OfficeAreaProduct = { officeUnits: number; officeValue: number; baseUnits: number };

export function officeCellKey(period: string, areaCode: string, productCode: string): string {
  return `${period}|${areaCode.trim().toUpperCase()}|${productCode.trim().toUpperCase()}`;
}

/**
 * Each invoiced row with its Office share added: the area's Office boxes (and value) of that product that month, times
 * the row's own boxes over the area's own boxes of it. A row that bought none, or returned more than it bought, takes
 * no Office; an area with no own sales of the product gives none. `foldArea` re-keys the row's area onto the row the
 * closing matrix renders (CNS's single Qena).
 */
export function withOfficeShare(
  rows: ReadonlyArray<ClosingProductRow>,
  office: ReadonlyMap<string, OfficeAreaProduct>,
  foldArea: (areaCode: string, period: string) => string,
): ClosingProductRow[] {
  return rows.map((row) => {
    if (row.distributorCode === DIRECT_ORDER_DISTRIBUTOR || !(row.units > 0) || !row.areaCode) return row;
    const cell = office.get(officeCellKey(row.period, foldArea(row.areaCode, row.period), row.productCode));
    if (!cell || !(cell.baseUnits > 0) || !(cell.officeUnits > 0)) return row;
    const share = Math.min(1, row.units / cell.baseUnits);
    return { ...row, units: row.units + cell.officeUnits * share, value: row.value + Math.max(0, cell.officeValue) * share };
  });
}

// ── Months ─────────────────────────────────────────────────────────────────────────────────────

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function monthName(period: string): string {
  const month = Number(period.slice(5, 7));
  return `${MONTH_NAMES[month - 1] ?? period} ${period.slice(0, 4)}`;
}

export function shortMonthName(period: string): string {
  const month = Number(period.slice(5, 7));
  return (MONTH_NAMES[month - 1] ?? period).slice(0, 3);
}

/** A half year, "2026-H2": January to June or July to December. */
export type SalesHalf = string;

export function halfOf(period: string): SalesHalf {
  return `${period.slice(0, 4)}-H${Number(period.slice(5, 7)) <= 6 ? 1 : 2}`;
}

export function monthsOfHalf(half: SalesHalf): string[] {
  const year = half.slice(0, 4);
  const first = half.endsWith("H1") ? 1 : 7;
  return Array.from({ length: 6 }, (_, index) => `${year}-${String(first + index).padStart(2, "0")}`);
}

export function halfName(half: SalesHalf): string {
  const months = monthsOfHalf(half);
  return `${shortMonthName(months[0])} – ${shortMonthName(months[5])} ${half.slice(0, 4)}`;
}

/** Every half from July 2026 to the one holding `today`, the newest first. */
export function halvesUpTo(today: string): SalesHalf[] {
  const halves: SalesHalf[] = [];
  for (let at = halfOf(POTENTIAL_SALES_FROM); at <= halfOf(today); ) {
    halves.unshift(at);
    at = at.endsWith("H1") ? `${at.slice(0, 4)}-H2` : `${Number(at.slice(0, 4)) + 1}-H1`;
  }
  return halves;
}

// ── The customers ──────────────────────────────────────────────────────────────────────────────

export type SalesCustomerInput = {
  customerId: string;
  customerName: string;
  seatId: string;
  /** The closing's line code (`potentialSalesLineCode`); null for a line the closing does not track. */
  lineCode: string | null;
  lineName: string;
  areaName: string;
  repName: string | null;
  teamId: string;
  /** The brick of the customer's validated place; null while none is known. */
  brickId?: string | null;
  brickName?: string | null;
  /** Prescriptions a month per family; zero and missing families carry no target. */
  potential: Record<string, number>;
};

export type ProductMonth = { boxes: number; percent: number | null };
export type PharmacyMonthState = "bought" | "other" | "none" | "no-code" | "waiting";
/** `boxes` is what the shop bought of the customer's products; `split` is the customer's own share of it, by prescriptions. */
export type PharmacyMonth = { state: PharmacyMonthState; boxes: Record<string, number>; split: Record<string, number> };
export type ContributionMonth = { value: number; seatValue: number | null; share: number | null };

export type PotentialSalesCustomer = {
  customerId: string;
  customerName: string;
  seatId: string;
  lineName: string;
  areaName: string;
  repName: string | null;
  teamId: string;
  brickId: string | null;
  brickName: string | null;
  /** The months of the window and whether each is published for this customer's line. */
  months: Array<{ period: string; closed: boolean }>;
  products: Array<{ family: string; rx: number; months: Record<string, ProductMonth> }>;
  contribution: Record<string, ContributionMonth>;
  pharmacies: Array<{ key: string; name: string; hasCode: boolean; waiting: boolean; sharedWith: number; months: Record<string, PharmacyMonth> }>;
  /** The split value in the newest published month of the window, for the order. */
  newestValue: number;
};

/** The seat's sales in a month, and the areas it held, from `phx_monthly_achievement`. Keyed `seatId|period`. */
export type SeatMonthSales = ReadonlyMap<string, { value: number; areas: ReadonlySet<string> }>;

export function percentOf(boxes: number, rx: number): number | null {
  return rx > 0 ? (boxes / rx) * 100 : null;
}

type PotentialSalesInput = {
  customers: ReadonlyArray<SalesCustomerInput>;
  links: ReadonlyArray<SalesLink>;
  /** `groupShops(links)`, when the caller holds it already. */
  grouping?: ShopGrouping;
  rows: ReadonlyArray<ClosingProductRow>;
  familyOf: (productCode: string) => string | null;
  months: ReadonlyArray<string>;
  /** `lineCode|period` of every published month. */
  published: ReadonlySet<string>;
  seatSales: SeatMonthSales;
  wanted: ReadonlySet<string>;
};

/**
 * Every customer's month by month against his potential. `customers` and `links` are COMPANY-WIDE — the split of a
 * shared pharmacy needs everyone linked to it — and `wanted` names the customers to answer for.
 */
export function buildPotentialSales(input: PotentialSalesInput): PotentialSalesCustomer[] {
  return runSteps(potentialSalesSteps(input));
}

/** The same answer, a little at a time: for the whole company it held the page server for 1.4 s in one go. */
export function buildPotentialSalesPaced(input: PotentialSalesInput): Promise<PotentialSalesCustomer[]> {
  return runStepsPaced(potentialSalesSteps(input));
}

function* potentialSalesSteps(input: PotentialSalesInput): Generator<void, PotentialSalesCustomer[]> {
  const { shopOf, shops } = input.grouping ?? groupShops(input.links);
  const shopOfPair = new Map<string, string>();
  for (const shop of shops.values()) for (const pair of shop.pairs) shopOfPair.set(pairKey(pair), shop.shopId);
  yield;
  const sales = shopSales(input.rows, shopOfPair, input.familyOf);
  yield;
  const byId = new Map(input.customers.map((customer) => [customer.customerId, customer]));
  const rxOf = (customerId: string, family: string) => Math.max(0, byId.get(customerId)?.potential[family] ?? 0);

  // Each shop's prescriptions per family, over every customer linked to it.
  const shopRx = new Map<string, Map<string, number>>();
  for (const shop of shops.values()) {
    yield;
    const totals = new Map<string, number>();
    for (const customerId of shop.customers) {
      for (const [family, rx] of Object.entries(byId.get(customerId)?.potential ?? {})) if (rx > 0) totals.set(family, (totals.get(family) ?? 0) + rx);
    }
    shopRx.set(shop.shopId, totals);
  }

  const linksOf = new Map<string, SalesLink[]>();
  for (const link of input.links) {
    if (!input.wanted.has(link.customerId)) continue;
    const list = linksOf.get(link.customerId) ?? [];
    list.push(link);
    linksOf.set(link.customerId, list);
  }

  const out: PotentialSalesCustomer[] = [];
  for (const customerId of input.wanted) {
    yield;
    const customer = byId.get(customerId);
    if (!customer) continue;
    const families = Object.entries(customer.potential)
      .filter(([, rx]) => rx > 0)
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
    if (families.length === 0) continue;
    const months = input.months.map((period) => ({ period, closed: customer.lineCode !== null && input.published.has(`${customer.lineCode}|${period}`) }));
    const closed = months.filter((month) => month.closed).map((month) => month.period);

    // The customer's shops, each once.
    const held = new Map<string, { link: SalesLink; waiting: boolean }>();
    for (const link of linksOf.get(customerId) ?? []) {
      const shopId = shopOf(link);
      const before = held.get(shopId);
      held.set(shopId, { link: before?.link ?? link, waiting: (before?.waiting ?? true) && link.waiting });
    }

    const boxes = new Map<string, Map<string, number>>();
    const value = new Map<string, number>();
    const valueInSeat = new Map<string, number>();
    const pharmacies: PotentialSalesCustomer["pharmacies"] = [];
    for (const [shopId, { link, waiting }] of held) {
      const shop = shops.get(shopId) as SalesShop;
      const hasCode = shop.pairs.length > 0;
      const totals = shopRx.get(shopId) ?? new Map<string, number>();
      const others = [...shop.customers].filter((other) => other !== customerId && families.some(([family]) => rxOf(other, family) > 0)).length;
      const pharmacyMonths: Record<string, PharmacyMonth> = {};
      for (const period of closed) {
        const bought = sales.get(shopId)?.get(period);
        const mine: Record<string, number> = {};
        const split: Record<string, number> = {};
        for (const [family, rx] of families) {
          const sale = bought?.get(family);
          if (!sale || sale.units === 0) continue;
          mine[family] = sale.units;
          const share = rx / (totals.get(family) || rx);
          split[family] = sale.units * share;
          const perPeriod = boxes.get(family) ?? new Map<string, number>();
          perPeriod.set(period, (perPeriod.get(period) ?? 0) + sale.units * share);
          boxes.set(family, perPeriod);
          value.set(period, (value.get(period) ?? 0) + sale.value * share);
          const areas = input.seatSales.get(`${customer.seatId}|${period}`)?.areas;
          let inSeat = 0;
          for (const [area, areaValue] of sale.byArea) if (areas?.has(area)) inSeat += areaValue;
          valueInSeat.set(period, (valueInSeat.get(period) ?? 0) + inSeat * share);
        }
        const state: PharmacyMonthState = !hasCode
          ? waiting
            ? "waiting"
            : "no-code"
          : Object.values(mine).some((units) => units > 0)
            ? "bought"
            : bought && [...bought.values()].some((sale) => sale.units !== 0)
              ? "other"
              : "none";
        pharmacyMonths[period] = { state, boxes: mine, split };
      }
      pharmacies.push({ key: shopId, name: link.pharmacyName, hasCode, waiting: !hasCode && waiting, sharedWith: others, months: pharmacyMonths });
    }
    pharmacies.sort((left, right) => Number(right.hasCode) - Number(left.hasCode) || left.name.localeCompare(right.name));

    const contribution: Record<string, ContributionMonth> = {};
    for (const period of closed) {
      const seat = input.seatSales.get(`${customer.seatId}|${period}`);
      const seatValue = seat && seat.value > 0 ? seat.value : null;
      const mine = valueInSeat.get(period) ?? 0;
      contribution[period] = { value: mine, seatValue, share: seatValue === null ? null : (mine / seatValue) * 100 };
    }

    out.push({
      customerId,
      customerName: customer.customerName,
      seatId: customer.seatId,
      lineName: customer.lineName,
      areaName: customer.areaName,
      repName: customer.repName,
      teamId: customer.teamId,
      brickId: customer.brickId ?? null,
      brickName: customer.brickName ?? null,
      months,
      products: families.map(([family, rx]) => ({
        family,
        rx,
        months: Object.fromEntries(
          closed.map((period) => {
            const sold = boxes.get(family)?.get(period) ?? 0;
            return [period, { boxes: sold, percent: percentOf(sold, rx) }];
          }),
        ),
      })),
      contribution,
      pharmacies,
      newestValue: closed.length > 0 ? (value.get(closed[closed.length - 1]) ?? 0) : 0,
    });
  }
  return out;
}

// ── The summary ────────────────────────────────────────────────────────────────────────────────

export type PotentialSalesSummary = {
  customers: number;
  products: Array<{ family: string; customers: number; target: number; months: Record<string, ProductMonth> }>;
  pharmacies: Record<string, { bought: number; notBought: number; noCode: number }>;
  contribution: Record<string, ContributionMonth>;
};

/** What the choice adds up to. Boxes are added within ONE product only; the contribution by value. */
export function summarisePotentialSales(customers: ReadonlyArray<PotentialSalesCustomer>, seatSales: SeatMonthSales): PotentialSalesSummary {
  const products = new Map<string, { family: string; customers: number; target: number; months: Record<string, ProductMonth> }>();
  const shopsByMonth = new Map<string, Map<string, PharmacyMonthState>>();
  const value = new Map<string, number>();
  const seatsByMonth = new Map<string, Set<string>>();
  for (const customer of customers) {
    for (const product of customer.products) {
      const row = products.get(product.family) ?? { family: product.family, customers: 0, target: 0, months: {} };
      row.customers += 1;
      row.target += product.rx;
      for (const [period, month] of Object.entries(product.months)) {
        const at = (row.months[period] ??= { boxes: 0, percent: null });
        at.boxes += month.boxes;
      }
      products.set(product.family, row);
    }
    for (const pharmacy of customer.pharmacies) {
      for (const [period, month] of Object.entries(pharmacy.months)) {
        const states = shopsByMonth.get(period) ?? new Map<string, PharmacyMonthState>();
        // A shop counts as bought in a month if it bought for ANY customer of the choice.
        const before = states.get(pharmacy.key);
        if (before !== "bought") states.set(pharmacy.key, month.state);
        shopsByMonth.set(period, states);
      }
    }
    for (const [period, month] of Object.entries(customer.contribution)) {
      value.set(period, (value.get(period) ?? 0) + month.value);
      const seats = seatsByMonth.get(period) ?? new Set<string>();
      seats.add(customer.seatId);
      seatsByMonth.set(period, seats);
    }
  }
  // A month a product's customers have closed gets its percent against the whole target of those customers.
  for (const row of products.values()) {
    for (const [period, month] of Object.entries(row.months)) {
      const target = customers.reduce((sum, customer) => sum + (customer.months.some((entry) => entry.period === period && entry.closed) ? (customer.products.find((product) => product.family === row.family)?.rx ?? 0) : 0), 0);
      month.percent = percentOf(month.boxes, target);
    }
  }
  const pharmacies: PotentialSalesSummary["pharmacies"] = {};
  for (const [period, states] of shopsByMonth) {
    const counts = { bought: 0, notBought: 0, noCode: 0 };
    for (const state of states.values()) {
      if (state === "bought") counts.bought += 1;
      else if (state === "no-code" || state === "waiting") counts.noCode += 1;
      else counts.notBought += 1;
    }
    pharmacies[period] = counts;
  }
  const contribution: Record<string, ContributionMonth> = {};
  for (const [period, mine] of value) {
    const seatValue = [...(seatsByMonth.get(period) ?? [])].reduce((sum, seatId) => sum + (seatSales.get(`${seatId}|${period}`)?.value ?? 0), 0);
    contribution[period] = { value: mine, seatValue: seatValue > 0 ? seatValue : null, share: seatValue > 0 ? (mine / seatValue) * 100 : null };
  }
  return {
    customers: customers.length,
    products: [...products.values()].sort((left, right) => right.target - left.target || left.family.localeCompare(right.family)),
    pharmacies,
    contribution,
  };
}

// ── Brick by brick ─────────────────────────────────────────────────────────────────────────────

/*
 * His words (17 Dec 2026): every rep sees his area grouped by bricks, and under each brick the customers with their
 * potential and their achievement, so he can tell whether the brick is gaining him sales or losing them, and inside it
 * which customers and which pharmacies really help, to work more on the others.
 *
 * One month at a time, because the closing is monthly. A brick's target of a product is its customers' prescriptions of
 * it; its boxes are their split boxes. Boxes are never added ACROSS products, so a brick is judged by how many of its
 * products reach their target, and by the value it brings in the rep's own areas as a share of his month.
 */

export type BrickStanding = "at-target" | "part" | "below" | "not-closed";

export type BrickProduct = { family: string; target: number; boxes: number; percent: number | null };

export type BrickCustomer = {
  customerId: string;
  customerName: string;
  products: BrickProduct[];
  /** The customer's split value in the rep's own areas this month. */
  value: number;
  /** Any of his products bought this month. */
  helping: boolean;
  /** At least one of his pharmacies carries a code the closing can be read by. */
  hasCode: boolean;
  /** The pharmacies linked to the customer, opened under the name (owner, 17 Dec 2026). The boxes are this customer's split only. */
  pharmacies: BrickCustomerPharmacy[];
};

export type BrickPharmacyState = "bought" | "none" | "no-code" | "waiting";

/** One pharmacy linked to one customer this month. `state` is null when the month is not closed for his line. */
export type BrickCustomerPharmacy = {
  key: string;
  name: string;
  state: BrickPharmacyState | null;
  /** His own share of what it bought of his products, split by prescriptions. */
  boxes: Record<string, number>;
  /** How many OTHER customers (anywhere) share this pharmacy with him. */
  sharedWith: number;
};

function customerPharmacies(customer: PotentialSalesCustomer, period: string, closed: boolean): BrickCustomerPharmacy[] {
  return customer.pharmacies
    .map((pharmacy): BrickCustomerPharmacy => {
      const month = pharmacy.months[period];
      const boxes: Record<string, number> = {};
      for (const [family, units] of Object.entries(month?.split ?? {})) if (units > 0) boxes[family] = units;
      const state: BrickPharmacyState | null = !pharmacy.hasCode
        ? pharmacy.waiting
          ? "waiting"
          : "no-code"
        : !closed || !month
          ? null
          : Object.keys(boxes).length > 0
            ? "bought"
            : "none";
      return { key: pharmacy.key, name: pharmacy.name, state, boxes, sharedWith: pharmacy.sharedWith };
    })
    .sort((left, right) => BRICK_PHARMACY_ORDER[left.state ?? "none"] - BRICK_PHARMACY_ORDER[right.state ?? "none"] || left.name.localeCompare(right.name));
}

export type BrickPharmacy = {
  key: string;
  name: string;
  state: BrickPharmacyState;
  /** The boxes it sold for this brick's customers, by product, split by prescriptions. */
  boxes: Record<string, number>;
  /** How many of this brick's customers it is linked to. */
  customers: number;
};

export type BrickGroup = {
  key: string;
  brickName: string;
  areaName: string;
  repName: string | null;
  lineName: string;
  closed: boolean;
  standing: BrickStanding;
  products: BrickProduct[];
  productsAtTarget: number;
  value: number;
  /** The brick's value over the rep's whole sales this month; null when the seat sold nothing. */
  share: number | null;
  customers: BrickCustomer[];
  pharmacies: BrickPharmacy[];
};

export const BRICK_NOT_KNOWN = "Brick not known yet";

export function brickStanding(products: ReadonlyArray<BrickProduct>, closed: boolean): BrickStanding {
  if (!closed) return "not-closed";
  const at = products.filter((product) => (product.percent ?? 0) >= 100).length;
  return at === products.length && at > 0 ? "at-target" : at > 0 ? "part" : "below";
}

/** Every month of the window that is closed for at least one of the customers, oldest first. */
export function brickMonths(customers: ReadonlyArray<PotentialSalesCustomer>): string[] {
  const closed = new Set<string>();
  for (const customer of customers) for (const month of customer.months) if (month.closed) closed.add(month.period);
  return [...closed].sort();
}

const BRICK_PHARMACY_ORDER: Record<BrickPharmacyState, number> = { bought: 0, none: 1, waiting: 2, "no-code": 3 };

/** The customers of one choice, one month, grouped by their seat and brick. The biggest value first. */
export function groupByBrick(customers: ReadonlyArray<PotentialSalesCustomer>, period: string, seatSales: SeatMonthSales): BrickGroup[] {
  type Building = { group: BrickGroup; seatId: string; targets: Map<string, BrickProduct>; shops: Map<string, BrickPharmacy & { states: Set<PharmacyMonthState> }> };
  const groups = new Map<string, Building>();
  for (const customer of customers) {
    const key = `${customer.seatId}|${customer.brickId ?? customer.brickName ?? ""}`;
    const building: Building =
      groups.get(key) ??
      {
        group: {
          key,
          brickName: customer.brickName ?? BRICK_NOT_KNOWN,
          areaName: customer.areaName,
          repName: customer.repName,
          lineName: customer.lineName,
          closed: false,
          standing: "not-closed",
          products: [],
          productsAtTarget: 0,
          value: 0,
          share: null,
          customers: [],
          pharmacies: [],
        },
        seatId: customer.seatId,
        targets: new Map(),
        shops: new Map(),
      };
    groups.set(key, building);
    const closed = customer.months.some((month) => month.period === period && month.closed);
    if (!closed) {
      building.group.customers.push({
        customerId: customer.customerId,
        customerName: customer.customerName,
        products: customer.products.map((product) => ({ family: product.family, target: product.rx, boxes: 0, percent: null })),
        value: 0,
        helping: false,
        hasCode: customer.pharmacies.some((pharmacy) => pharmacy.hasCode),
        pharmacies: customerPharmacies(customer, period, false),
      });
      continue;
    }
    building.group.closed = true;
    const products = customer.products.map((product) => {
      const month = product.months[period];
      const boxes = month?.boxes ?? 0;
      const total = building.targets.get(product.family) ?? { family: product.family, target: 0, boxes: 0, percent: null };
      total.target += product.rx;
      total.boxes += boxes;
      building.targets.set(product.family, total);
      return { family: product.family, target: product.rx, boxes, percent: percentOf(boxes, product.rx) };
    });
    const value = customer.contribution[period]?.value ?? 0;
    building.group.value += value;
    building.group.customers.push({
      customerId: customer.customerId,
      customerName: customer.customerName,
      products,
      value,
      helping: products.some((product) => product.boxes > 0),
      hasCode: customer.pharmacies.some((pharmacy) => pharmacy.hasCode),
      pharmacies: customerPharmacies(customer, period, true),
    });
    for (const pharmacy of customer.pharmacies) {
      const month = pharmacy.months[period];
      if (!month) continue;
      const shop: BrickPharmacy & { states: Set<PharmacyMonthState> } = building.shops.get(pharmacy.key) ?? { key: pharmacy.key, name: pharmacy.name, state: "none", boxes: {}, customers: 0, states: new Set<PharmacyMonthState>() };
      shop.customers += 1;
      shop.states.add(month.state);
      for (const [family, boxes] of Object.entries(month.split ?? {})) if (boxes !== 0) shop.boxes[family] = (shop.boxes[family] ?? 0) + boxes;
      building.shops.set(pharmacy.key, shop);
    }
  }

  const out: BrickGroup[] = [];
  for (const { group, seatId, targets, shops } of groups.values()) {
    group.products = [...targets.values()]
      .map((product) => ({ ...product, percent: percentOf(product.boxes, product.target) }))
      .sort((left, right) => right.target - left.target || left.family.localeCompare(right.family));
    group.productsAtTarget = group.products.filter((product) => (product.percent ?? 0) >= 100).length;
    group.standing = brickStanding(group.products, group.closed);
    const seatValue = seatSales.get(`${seatId}|${period}`)?.value ?? 0;
    group.share = group.closed && seatValue > 0 ? (group.value / seatValue) * 100 : null;
    group.customers.sort((left, right) => Number(right.helping) - Number(left.helping) || right.value - left.value || left.customerName.localeCompare(right.customerName));
    group.pharmacies = [...shops.values()]
      .map(({ states, ...shop }): BrickPharmacy => ({
        ...shop,
        state: Object.values(shop.boxes).some((boxes) => boxes > 0) ? "bought" : states.has("no-code") ? "no-code" : states.has("waiting") ? "waiting" : "none",
      }))
      .sort((left, right) => BRICK_PHARMACY_ORDER[left.state] - BRICK_PHARMACY_ORDER[right.state] || left.name.localeCompare(right.name));
    out.push(group);
  }
  return out.sort((left, right) => Number(right.closed) - Number(left.closed) || right.value - left.value || left.brickName.localeCompare(right.brickName));
}

/** The page's brick view: the month shown, the months that can be picked, and the bricks — or why there are none. */
export type PotentialSalesBricks =
  | { state: "shown"; month: string; months: string[]; bricks: BrickGroup[] }
  | { state: "choose-rep" }
  | { state: "not-closed" };

// ── The page's address ─────────────────────────────────────────────────────────────────────────

/**
 * `office`: CNS only — on adds each pharmacy's Office share; off (the default) shows its own invoiced closing rows.
 * `view`: customer by customer (the default) or brick by brick; `month` is the brick view's month and `brick` the brick open
 * in it, so Back and a shared link both land on the same brick.
 */
export type PotentialSalesView = "customers" | "bricks";
export type PotentialSalesQuery = { line: string | null; team: string | null; rep: string | null; half: SalesHalf | null; find: string; page: number; office: boolean; view: PotentialSalesView; month: string | null; brick: string | null };

type RawParams = Record<string, string | string[] | undefined>;

export function readPotentialSalesQuery(params: RawParams): PotentialSalesQuery {
  const one = (key: string): string | null => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 120) || null;
  };
  const half = one("half");
  const month = one("month");
  const page = Number(one("page") ?? "1");
  return {
    line: one("line"),
    team: one("team"),
    rep: one("rep"),
    half: half && /^\d{4}-H[12]$/.test(half) ? half : null,
    find: (one("find") ?? "").slice(0, 80),
    page: Number.isInteger(page) && page > 0 ? page : 1,
    office: one("office") === "1",
    view: one("view") === "bricks" ? "bricks" : "customers",
    month: month && /^\d{4}-\d{2}$/.test(month) ? month : null,
    brick: one("view") === "bricks" ? one("brick") : null,
  };
}

export function potentialSalesQueryString(query: Partial<PotentialSalesQuery>): string {
  const params = new URLSearchParams();
  for (const key of ["line", "team", "rep", "half", "find"] as const) if (query[key]) params.set(key, String(query[key]));
  if (query.office) params.set("office", "1");
  if (query.view === "bricks") {
    params.set("view", "bricks");
    if (query.month) params.set("month", query.month);
    if (query.brick) params.set("brick", query.brick);
  }
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** One place the pickers name: a territory with its line, district and rep. */
export type SalesPlace = { seatId: string; areaName: string; lineName: string; teamId: string; teamName: string; teamManager: string | null; repName: string | null };

export type PotentialSalesPage = {
  /** "own" for a rep reading his own customers. */
  audience: "own" | "team" | "line" | "company";
  scopeText: string;
  query: PotentialSalesQuery & { half: SalesHalf };
  halves: SalesHalf[];
  places: SalesPlace[];
  months: Array<{ period: string; closedLines: string[] }>;
  summary: PotentialSalesSummary;
  customers: PotentialSalesCustomer[];
  page: number;
  pages: number;
  total: number;
  /** The customers of the choice with a potential but no pharmacy holding a code. */
  withoutCodes: number;
  /** The choice holds a line whose pharmacies can carry an Office share (CNS), so the switch is offered. */
  officeApplies: boolean;
  /** The brick view, only when it is asked for. */
  bricks: PotentialSalesBricks | null;
};

/** One page of the customers, the highest sales of the newest published month first. */
export function orderAndPage(customers: ReadonlyArray<PotentialSalesCustomer>, page: number, size = POTENTIAL_SALES_PAGE_ROWS): { rows: PotentialSalesCustomer[]; page: number; pages: number; total: number } {
  const sorted = [...customers].sort(
    (left, right) =>
      right.newestValue - left.newestValue ||
      right.products.reduce((sum, product) => sum + product.rx, 0) - left.products.reduce((sum, product) => sum + product.rx, 0) ||
      left.customerName.localeCompare(right.customerName),
  );
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const at = Math.min(Math.max(1, page), pages);
  return { rows: sorted.slice((at - 1) * size, at * size), page: at, pages, total: sorted.length };
}
