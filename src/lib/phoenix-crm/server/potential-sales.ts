/**
 * Phoenix CRM — reading Potential vs sales (owner, 17 Dec 2026). The rules, the words and the address are in
 * `potential-sales-rules.ts`; this file only reads.
 *
 * WHO OPENS IT. His words: *"SAME AS CUSTOMER POTENTIAL BUT EVERYONE HIS SCOPE AND ALSO REPS EVERYONE OPEN THEIR
 * SCOPE"*. So the Customer potential board's readers (`potentialBoardAudience`, `boardSeats`), each in his own scope,
 * and every rep for the customers of his own territories. A test persona opens nothing.
 *
 * WHAT IS READ COMPANY-WIDE, AND WHY. A pharmacy shared by customers of different reps is split between them by
 * prescriptions, so every saved potential and every pharmacy link is read, whoever's they are. Only the customers of
 * the reader's choice are answered for, and only their shops' sales are read from the closing.
 */

import { unstable_cache } from "next/cache";

import { CLOSING_STORE_SPLIT_CACHE_TAG, SALES_ACHIEVEMENT_STAMPED_CACHE_TAG } from "@/lib/dashboard/invalidation";
import { forbiddenError } from "@/lib/http/api-errors";
import { shopsOnProbe, type ApprovalShopProbe, type ProbeLinkRow } from "@/lib/phoenix-crm/approval-potential-rules";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { chosenTerritories } from "@/lib/phoenix-crm/potential-dashboard-rules";
import {
  brickMonths,
  buildPotentialSalesPaced,
  filedCodePairs,
  groupByBrick,
  groupShops,
  halfOf,
  halvesUpTo,
  monthsOfHalf,
  OFFICE_SHARE_LINES,
  officeCellKey,
  orderAndPage,
  POTENTIAL_SALES_AUDIENCE,
  POTENTIAL_SALES_FROM,
  POTENTIAL_SALES_LINES,
  potentialSalesLineCode,
  salesPair,
  summarisePotentialSales,
  otherBookPairs,
  typedCodePairs,
  withOfficeShare,
  type ClosingProductRow,
  type OfficeAreaProduct,
  type PotentialSalesBricks,
  type PotentialSalesCustomer,
  type PotentialSalesPage,
  type PotentialSalesQuery,
  type SalesCustomerInput,
  type SalesHalf,
  type SalesLink,
  type SalesPair,
  type SalesPlace,
  type ShopGrouping,
} from "@/lib/phoenix-crm/potential-sales-rules";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import type { PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { boardSeats, potentialBoardAudience } from "@/lib/phoenix-crm/server/customer-potential-board";
import { numberOrNull, selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { heldPotentialSalesBasis } from "@/lib/phoenix-crm/server/potential-sales-basis-cache";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { peopleToName, placesOf } from "@/lib/phoenix-crm/server/potential-territories";
import { withSameShopCodesPaced } from "@/lib/phoenix-crm/same-shop-rules";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { yieldToEventLoop } from "@/lib/platform/yield-to-event-loop";
import { foldAreaCodeForLine } from "@/lib/sales/closing-area-merges";
import { loadClosingCustomerProducts } from "@/lib/sales/closing-customer-products";
import { loadSameShopGroups } from "@/lib/sales/same-shop-codes";
import { loadMonthlyClosingPartsWithStoreSplit } from "@/lib/sales/monthly-closing-with-store-split";
import type { MonthlyClosingMatrix } from "@/lib/sales/monthly-distributor-import";
import { loadAchievementRange, loadPublishedPeriodKeys } from "@/lib/sales/vs-target";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/**
 * How wide a reader reads. A rep reads his own territories; everybody else the board's audience. A test login reads
 * as the person it mirrors (owner, 21 Dec 2026: "Show it to tests"); the page still reads real entries only.
 */
export function potentialSalesAudience(viewer: Pick<PhoenixCrmViewer, "isSuperAdmin" | "isSfeManager" | "role" | "managerSeats" | "ownTerritories">): PotentialSalesPage["audience"] | null {
  const board = potentialBoardAudience(viewer);
  if (board) return board;
  return viewer.ownTerritories.some((seat) => seat.tier === "REP") ? "own" : null;
}

export function canReadPotentialSales(viewer: PhoenixCrmViewer): boolean {
  return potentialSalesAudience(viewer) !== null;
}

async function readerSeats(viewer: PhoenixCrmViewer, audience: PotentialSalesPage["audience"]): Promise<OrgSeat[]> {
  if (audience === "own") return viewer.ownTerritories.filter((seat) => seat.tier === "REP");
  return boardSeats(viewer, audience);
}

/**
 * The lists `phoenix_crm_potential_sales_rows` answers with, each row an array in this order: change one, change both.
 * One request for the whole company: it was read a thousand rows at a time, 95 requests and 12 of a fresh open's 16
 * seconds (25 Dec 2026).
 */
const COMPANY_LISTS = {
  customers: ["id", "name", "seat_id"],
  potentials: ["customer_id", "seat_id", "product_family", "rx_per_month"],
  links: ["customer_id", "pharmacy_key", "pharmacy_name", "source_kind", "source_id", "pharma_overseas_code", "ibn_sina_code", "other_distributor_codes", "direct_order", "direct_order_pharmacy_id", "sato_code"],
  crm_links: ["crm_customer_id", "distributor_code", "customer_code"],
  crm_codes: ["crm_customer_id", "distributor", "code"],
  marketing: ["pharmacy_id", "mapped_distributor_code", "mapped_customer_code", "mapped_brick_id"],
  venue_codes: ["pharmacy_id", "distributor_code", "customer_code", "mapped_brick_id"],
  merged: ["id", "merged_into_pharmacy_id", "phoenix_pharmacy_code"],
  merged_twice: ["id", "merged_into_pharmacy_id", "phoenix_pharmacy_code"],
} as const;

type CompanyRows = Record<keyof typeof COMPANY_LISTS, Row[]>;

/** The answer as named rows. A list that is missing or malformed throws: it must never read as "nothing linked". */
export function companyRowsOf(answer: unknown): CompanyRows {
  const lists = (answer ?? {}) as Record<string, unknown>;
  const rows = Object.entries(COMPANY_LISTS).map(([list, columns]) => {
    const held = lists[list];
    if (!Array.isArray(held)) throw new Error(`Could not read the company's potentials and pharmacies: no list of ${list}.`);
    return [
      list,
      held.map((cells: unknown): Row => {
        if (!Array.isArray(cells) || cells.length !== columns.length) throw new Error(`Could not read the company's potentials and pharmacies: a row of ${list} is not ${columns.length} cells.`);
        return Object.fromEntries(columns.map((column, at) => [column, cells[at]]));
      }),
    ];
  });
  return Object.fromEntries(rows) as CompanyRows;
}

/**
 * Every active, real PM customer with a saved potential, company-wide, with their potentials, the pharmacy links still on
 * them and the codes of those pharmacies.
 */
async function readCompany(): Promise<CompanyRows> {
  const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_potential_sales_rows");
  if (error) throw new Error(`Could not read the company's potentials and pharmacies: ${error.message}`);
  await yieldToEventLoop();
  return companyRowsOf(data);
}

/**
 * Every code each link reaches the closing by: what the rep typed on it; a Phoenix CRM pharmacy's distributor links and
 * codes; a marketing pharmacy's master-resolved codes; a direct-order venue's codes, its Sato code (DIRECTREQ) and the
 * old Sato codes of the venues merged into it (customer-360 `server/sources.ts`). A code filed under one Ibn Sina channel
 * is read on all three (`filedCodePairs`).
 */
function linksWithCodes(company: CompanyRows): SalesLink[] {
  // A venue merged into a merged venue still belongs to the survivor; two hops are read, which is every chain today.
  const survivorOf = new Map<string, string>();
  for (const row of company.merged) survivorOf.set(String(row.id), String(row.merged_into_pharmacy_id));
  for (const row of company.merged_twice) survivorOf.set(String(row.id), survivorOf.get(String(row.merged_into_pharmacy_id)) ?? String(row.merged_into_pharmacy_id));

  const pairsBy = new Map<string, SalesPair[]>();
  const add = (key: string, pairs: ReadonlyArray<SalesPair>) => {
    if (pairs.length > 0) pairsBy.set(key, [...(pairsBy.get(key) ?? []), ...pairs]);
  };
  for (const row of company.crm_links) add(`crm:${row.crm_customer_id}`, filedCodePairs(row.distributor_code, row.customer_code));
  for (const row of company.crm_codes) {
    const kind = row.distributor === "ibn_sina" ? "ibn_sina" : row.distributor === "pharma_overseas" ? "pharma_overseas" : null;
    if (kind) add(`crm:${row.crm_customer_id}`, typedCodePairs(kind, row.code));
  }
  for (const row of company.marketing) add(`mkt:${row.pharmacy_id}`, filedCodePairs(row.mapped_distributor_code, row.mapped_customer_code, row.mapped_brick_id));
  for (const row of company.venue_codes) {
    const venue = survivorOf.get(String(row.pharmacy_id)) ?? String(row.pharmacy_id);
    add(`dop:${venue}`, filedCodePairs(row.distributor_code, row.customer_code, row.mapped_brick_id));
  }
  for (const row of [...company.merged, ...company.merged_twice]) add(`dop:${survivorOf.get(String(row.id))}`, filedCodePairs("DIRECTREQ", row.phoenix_pharmacy_code));

  return company.links.map((row): SalesLink => {
    const satoCode = textOrNull(row.sato_code);
    const venue = textOrNull(row.direct_order_pharmacy_id);
    const source = textOrNull(row.source_id);
    const pairs = [
      ...typedCodePairs("pharma_overseas", row.pharma_overseas_code),
      ...typedCodePairs("ibn_sina", row.ibn_sina_code),
      // A CNS link of another distributor's sheet (owner, 18 Dec 2026): every channel of that company's book.
      ...otherBookPairs(row.other_distributor_codes),
      ...(satoCode ? [salesPair("DIRECTREQ", satoCode)].flatMap((pair) => pair ?? []) : []),
      ...(venue ? (pairsBy.get(`dop:${venue}`) ?? []) : []),
      ...(source && row.source_kind === "crm_pharmacy" ? (pairsBy.get(`crm:${source}`) ?? []) : []),
      ...(source && row.source_kind === "marketing_pharmacy" ? (pairsBy.get(`mkt:${source}`) ?? []) : []),
    ];
    return {
      customerId: String(row.customer_id),
      pharmacyKey: String(row.pharmacy_key),
      pharmacyName: textOrNull(row.pharmacy_name) ?? "Unnamed pharmacy",
      pairs,
      waiting: row.direct_order === true && !satoCode,
    };
  });
}

/** The closing's product rows for `pairs`, per line over that line's published months. */
async function readClosing(pairs: ReadonlyArray<SalesPair>, periodsByLine: ReadonlyMap<string, string[]>): Promise<ClosingProductRow[]> {
  const asked = pairs.map((pair) => ({ brickId: pair.brickId, clientCode: pair.codeKey, distributorCode: pair.distributorCode }));
  const reads = POTENTIAL_SALES_LINES.map((line) => loadClosingCustomerProducts(line.officialLine, periodsByLine.get(line.code) ?? [], asked));
  return (await Promise.all(reads)).flat().map((row) => ({ ...row, codeKey: pharmacyCodeKey(row.codeKey) }));
}

/** A grid's area rows, per (area, product), keyed by product code — never by column position. */
function areaCells(matrix: MonthlyClosingMatrix, period: string): Map<string, { units: number; value: number }> {
  const codes = matrix.columns.map((column) => column.productCode);
  const out = new Map<string, { units: number; value: number }>();
  for (const region of matrix.regions) {
    for (const area of region.areas) {
      area.cells.forEach((cell, index) => {
        const productCode = codes[index];
        if (!productCode) return;
        const key = officeCellKey(period, area.areaCode, productCode);
        const entry = out.get(key) ?? { units: 0, value: 0 };
        entry.units += cell.salesUnits;
        entry.value += cell.salesValue;
        out.set(key, entry);
      });
    }
  }
  return out;
}

/**
 * One published month's Office boxes and value of each (area, product), and the area's own (non-Office) boxes of it,
 * read through the closing's own loader — so the Office respread and the owner's one-month exceptions are already in
 * it, and nothing of the closing rule is recomputed here.
 *
 * Cached a day: one CNS month is the whole company's closing (five to nine seconds a month, measured), and a published month
 * moves only when it is unpublished, re-split or re-priced — a publish, an unpublish, a store-split rebuild and a price
 * edit expire it at once (`onClosingPublicationChanged`, the price edit's stamped-cache tag). The time is the backstop.
 */
const loadOfficeMonth = unstable_cache(
  async (officialLine: string, period: string): Promise<Array<[string, OfficeAreaProduct]>> => {
    const parts = await loadMonthlyClosingPartsWithStoreSplit({ line: officialLine, period });
    if (parts.combined.period !== period || !parts.office) return [];
    const office = areaCells(parts.office, period);
    return [...areaCells(parts.retail, period)].map(([key, retail]) => {
      const taken = office.get(key) ?? { units: 0, value: 0 };
      return [key, { officeUnits: taken.units, officeValue: taken.value, baseUnits: retail.units - taken.units }];
    });
  },
  ["phoenix-crm-potential-sales-office"],
  { revalidate: 24 * 60 * 60, tags: [CLOSING_STORE_SPLIT_CACHE_TAG, SALES_ACHIEVEMENT_STAMPED_CACHE_TAG] },
);

/** Every published month in `periodsByLine` on a line with an Office channel (CNS), as one map. */
async function readOffice(periodsByLine: ReadonlyMap<string, string[]>): Promise<Map<string, OfficeAreaProduct>> {
  const reads: Array<Promise<Array<[string, OfficeAreaProduct]>>> = [];
  for (const line of POTENTIAL_SALES_LINES) {
    if (!OFFICE_SHARE_LINES.has(line.code)) continue;
    for (const period of periodsByLine.get(line.code) ?? []) reads.push(loadOfficeMonth(line.officialLine, period));
  }
  return new Map((await Promise.all(reads)).flat());
}

/**
 * Each customer's brick, from his validated place — resolved and frozen at capture. A customer with places in two bricks
 * (three of 914 on 17 Dec 2026) is filed under his first place.
 */
async function readBricks(customerIds: ReadonlyArray<string>): Promise<Map<string, { brickId: string | null; brickName: string | null }>> {
  const rows = await selectByIds<Row>("phoenix_crm_places", "id, customer_id, brick_id, brick_name, created_at", "customer_id", customerIds, (query) => query.eq("status", "active").eq("is_test", false));
  const first = new Map<string, Row>();
  for (const row of rows) {
    const customerId = String(row.customer_id);
    const held = first.get(customerId);
    if (!textOrNull(row.brick_name) && !textOrNull(row.brick_id)) continue;
    if (!held || String(row.created_at ?? "") < String(held.created_at ?? "")) first.set(customerId, row);
  }
  return new Map([...first].map(([customerId, row]) => [customerId, { brickId: textOrNull(row.brick_id), brickName: textOrNull(row.brick_name) }]));
}

/**
 * The brick view. One rep's area at a time — a rep's own, or the rep a manager picked — because a brick is somebody's
 * patch; a wider choice is asked to pick a rep first.
 */
function bricksOf(listed: ReadonlyArray<PotentialSalesCustomer>, asked: PotentialSalesQuery, ownOrOneRep: boolean, seatSales: Map<string, { value: number; areas: Set<string> }>): PotentialSalesBricks {
  if (!ownOrOneRep) return { state: "choose-rep" };
  const months = brickMonths(listed);
  if (months.length === 0) return { state: "not-closed" };
  const month = asked.month && months.includes(asked.month) ? asked.month : months[months.length - 1];
  return { state: "shown", month, months, bricks: groupByBrick(listed, month, seatSales) };
}

async function readFamilies(): Promise<Map<string, string>> {
  const rows = await fetchAllRowsKeyset<Row>(() => getSupabaseAdmin().from("source_of_sales_products").select("product_code, family"), {
    cursorColumn: "product_code",
    cursorOf: (row) => (row.product_code == null ? null : String(row.product_code)),
  });
  return new Map(rows.flatMap((row) => (textOrNull(row.family) ? [[String(row.product_code), String(row.family)] as [string, string]] : [])));
}

function found(typed: string): (...texts: Array<string | null | undefined>) => boolean {
  const plain = typed.trim().toLowerCase();
  const folded = plain ? customerNameKey(plain) : "";
  return (...texts) =>
    plain.length === 0 ||
    texts.some((text) => Boolean(text) && (String(text).toLowerCase().includes(plain) || (folded.length > 0 && customerNameKey(String(text)).includes(folded))));
}

/** The published months, as `lineCode|period`, from July 2026 to the month that last ended. */
async function readPublished(cairoToday: string): Promise<Set<string>> {
  const lastEnded = previousPeriod(cairoToday.slice(0, 7));
  const keys = lastEnded >= POTENTIAL_SALES_FROM ? await loadPublishedPeriodKeys(POTENTIAL_SALES_FROM, lastEnded) : new Set<string>();
  const published = new Set<string>();
  for (const key of keys) {
    const [line, period] = key.split("|");
    const code = potentialSalesLineCode(line);
    if (code && period) published.add(`${code}|${period}`);
  }
  return published;
}

/** The half asked for when it is offered, else the half of the newest published month, else the newest half. */
function chosenHalf(halves: ReadonlyArray<SalesHalf>, published: ReadonlySet<string>, asked: SalesHalf | null): SalesHalf {
  const newestClosed = [...published].map((key) => key.split("|")[1]).sort().pop() ?? null;
  return asked && halves.includes(asked) ? asked : newestClosed ? halfOf(newestClosed) : halves[0];
}

/**
 * Each of the company's customers with their potentials added up — the split of a shared pharmacy needs them all.
 * Names, line, area and rep are left blank for the caller to fill on the customers it answers for.
 */
function companyCustomers(company: CompanyRows): SalesCustomerInput[] {
  const potentialByCustomer = new Map<string, { seatId: string; potential: Record<string, number> }>();
  for (const row of company.potentials) {
    const customerId = String(row.customer_id);
    const entry = potentialByCustomer.get(customerId) ?? { seatId: String(row.seat_id), potential: {} };
    const family = String(row.product_family);
    entry.potential[family] = (entry.potential[family] ?? 0) + Math.max(0, numberOrNull(row.rx_per_month) ?? 0);
    potentialByCustomer.set(customerId, entry);
  }
  // Only an active, real PM customer weighs in a split or is listed: a customer taken off the list takes no share. The
  // read answers with those alone.
  return [...potentialByCustomer].map(([customerId, entry]) => ({
    customerId,
    customerName: "",
    seatId: entry.seatId,
    lineCode: null,
    lineName: "",
    areaName: "",
    repName: null,
    teamId: "",
    potential: entry.potential,
  }));
}

/**
 * The links of the active customers only: a customer taken off the list takes no share of a shop. Each carries every
 * code Phoenix is certain is the same pharmacy, so its sales are what it bought from every distributor and by direct
 * order (owner, 24 Dec 2026; `same-shop-rules.ts`).
 */
async function activeLinks(company: CompanyRows): Promise<SalesLink[]> {
  const links = linksWithCodes(company);
  const groups = await loadSameShopGroups(links.flatMap((link) => link.pairs));
  return withSameShopCodesPaced(links, groups);
}

/** The company-wide read both readers start from. */
type CompanyBasis = {
  /** The links as they are filed, for the approval windows' own shop. */
  linkRows: Row[];
  customerRows: Row[];
  customers: SalesCustomerInput[];
  links: SalesLink[];
  /** The links as shops, worked out once for every reader of this copy. */
  grouping: ShopGrouping;
};

/** The heavy steps are apart, so the server answers everyone else between them (`yield-to-event-loop.ts`). */
async function readCompanyBasis(): Promise<CompanyBasis> {
  const company = await readCompany();
  await yieldToEventLoop();
  const customers = companyCustomers(company);
  await yieldToEventLoop();
  const links = await activeLinks(company);
  await yieldToEventLoop();
  return { customerRows: company.customers, customers, grouping: groupShops(links), linkRows: company.links, links };
}

/**
 * The company-wide read, held five minutes and cleared by every potential or link write (`potential-sales-basis-cache.ts`).
 * Each reader gets its OWN customers: both loaders fill names, line, area and rep onto them in place, and a held copy
 * must never carry one reader's answer into the next. The rows and links are only read, never changed, downstream.
 */
/** One reader's own copy of the held basis: fresh customers (and their potentials), the shared rows and links as they are. */
export function oneReadersBasis<T extends { customers: SalesCustomerInput[] }>(basis: T): T {
  return { ...basis, customers: basis.customers.map((customer) => ({ ...customer, potential: { ...customer.potential } })) };
}

async function companyBasis(): Promise<CompanyBasis> {
  return oneReadersBasis(await heldPotentialSalesBasis(readCompanyBasis));
}

/**
 * The figures of `wanted` over `months`: their shops' closing rows, the CNS Office share when asked, and each seat's
 * month — then `buildPotentialSales`. The page and the approval windows both come through here, so they cannot differ.
 */
async function figuresOf(input: {
  /** Every active customer's links with their codes (`activeLinks`). */
  links: SalesLink[];
  grouping: ShopGrouping;
  customers: SalesCustomerInput[];
  wanted: ReadonlySet<string>;
  months: ReadonlyArray<string>;
  published: ReadonlySet<string>;
  office: boolean;
  families: ReadonlyMap<string, string>;
}): Promise<{ all: PotentialSalesCustomer[]; periodsByLine: Map<string, string[]>; seatSales: Map<string, { value: number; areas: Set<string> }> }> {
  const { customers, grouping, links, wanted, months, published } = input;
  const byId = new Map(customers.map((customer) => [customer.customerId, customer]));
  // Only the shops of the wanted customers are read from the closing; the split still sees every customer on them.
  const { shopOf, shops } = grouping;
  const wantedShops = new Set(links.filter((link) => wanted.has(link.customerId)).map(shopOf));
  const pairs = [...wantedShops].flatMap((shopId) => shops.get(shopId)?.pairs ?? []);
  const periodsByLine = new Map<string, string[]>();
  for (const line of POTENTIAL_SALES_LINES) {
    if (![...wanted].some((id) => byId.get(id)?.lineCode === line.code)) continue;
    periodsByLine.set(line.code, months.filter((period) => published.has(`${line.code}|${period}`)));
  }
  const closedMonths = months.filter((period) => [...published].some((key) => key.endsWith(`|${period}`)));
  const [invoiced, office, achievement] = await Promise.all([
    readClosing(pairs, periodsByLine),
    // The Office is read only when the switch is on — off is the closing's own invoiced rows.
    input.office ? readOffice(periodsByLine) : Promise.resolve(new Map<string, OfficeAreaProduct>()),
    closedMonths.length > 0 ? loadAchievementRange(closedMonths[0], closedMonths[closedMonths.length - 1]) : Promise.resolve([]),
  ]);
  // CNS with the switch on: each invoiced row with its Office share added (his rule, this page only).
  const rows = office.size > 0 ? withOfficeShare(invoiced, office, (areaCode, period) => foldAreaCodeForLine("cns", areaCode, period)) : invoiced;
  const seatSales = new Map<string, { value: number; areas: Set<string> }>();
  for (const row of achievement) {
    if (!row.repSeatId) continue;
    const key = `${row.repSeatId}|${row.period}`;
    const entry = seatSales.get(key) ?? { value: 0, areas: new Set<string>() };
    entry.value += row.actualValue;
    if (row.areaCode) entry.areas.add(row.areaCode);
    seatSales.set(key, entry);
  }
  const all = await buildPotentialSalesPaced({ customers, grouping, links, rows, familyOf: (code) => input.families.get(code) ?? null, months, published, seatSales, wanted });
  return { all, periodsByLine, seatSales };
}

/** Read the page. Real entries only — a test persona never reaches it. */
export async function loadPotentialSales(viewer: PhoenixCrmViewer, asked: PotentialSalesQuery): Promise<PotentialSalesPage> {
  const audience = potentialSalesAudience(viewer);
  if (!audience) throw forbiddenError(POTENTIAL_SALES_AUDIENCE);
  const seats = await readerSeats(viewer, audience);
  const halves = halvesUpTo(viewer.cairoToday.slice(0, 7));

  const [names, basis, families, published] = await Promise.all([loadPeopleNames(peopleToName(viewer.org, seats)), companyBasis(), readFamilies(), readPublished(viewer.cairoToday)]);
  const half = chosenHalf(halves, published, asked.half);
  const months = monthsOfHalf(half);

  const places: SalesPlace[] = placesOf(viewer.org, seats, (hrId) => nameOf(names, hrId));
  const inReach = chosenTerritories(places, asked).length > 0 ? asked : { ...asked, line: null, team: null, rep: null };
  const query = { ...inReach, half };
  const chosen = new Map(chosenTerritories(places, query).map((place) => [place.seatId, place]));
  const seatById = new Map(seats.map((seat) => [seat.seatId, seat]));

  // The customers with a potential: company-wide for the split, their names only for the choice.
  const { customers, customerRows, grouping, links } = basis;
  const byId = new Map(customers.map((customer) => [customer.customerId, customer]));
  const wanted = new Set<string>();
  for (const row of customerRows) {
    const customer = byId.get(String(row.id));
    const place = chosen.get(String(row.seat_id));
    if (!customer || !place || !Object.values(customer.potential).some((rx) => rx > 0)) continue;
    const seat = seatById.get(place.seatId);
    Object.assign(customer, {
      customerName: String(row.name ?? ""),
      lineCode: potentialSalesLineCode(seat?.lineCode ?? seat?.lineName ?? place.lineName),
      lineName: place.lineName,
      areaName: place.areaName,
      repName: place.repName,
      teamId: place.teamId,
    });
    wanted.add(customer.customerId);
  }

  if (asked.view === "bricks") {
    const bricks = await readBricks([...wanted]);
    for (const customerId of wanted) Object.assign(byId.get(customerId) as SalesCustomerInput, bricks.get(customerId) ?? { brickId: null, brickName: null });
  }

  const { all, periodsByLine, seatSales } = await figuresOf({ links, grouping, customers, wanted, months, published, office: asked.office, families });
  const match = found(query.find);
  await yieldToEventLoop();
  const listed = all.filter((customer) => match(customer.customerName, customer.repName, customer.areaName, ...customer.pharmacies.map((pharmacy) => pharmacy.name)));
  const { rows: page, ...rest } = orderAndPage(listed, query.page);
  await yieldToEventLoop();
  return {
    audience,
    scopeText: audience === "own" ? "Your customers" : audience === "team" ? "Your team's customers" : audience === "line" ? "The customers of your line" : "Every line's customers",
    query: { ...query, page: rest.page },
    halves,
    places,
    months: months.map((period) => ({ period, closedLines: POTENTIAL_SALES_LINES.filter((line) => published.has(`${line.code}|${period}`)).map((line) => line.label) })),
    summary: summarisePotentialSales(listed, seatSales),
    customers: page,
    ...rest,
    withoutCodes: listed.filter((customer) => !customer.pharmacies.some((pharmacy) => pharmacy.hasCode)).length,
    officeApplies: [...periodsByLine.keys()].some((code) => OFFICE_SHARE_LINES.has(code)),
    bricks: query.view === "bricks" ? bricksOf(listed, query, audience === "own" || chosen.size === 1, seatSales) : null,
  };
}

/**
 * The same figures for the customers named, whoever's they are — the approval windows' read (owner, 18 Dec 2026: "the
 * customer potential must appear in the approvers window … his pharmacies, his achievement in every pharmacy").
 * The page's own window (the half of the newest published month), its split and its CNS default (the invoiced rows,
 * Office off). `customerIds` are always answered for; `probe` adds every customer on a shop the request is for, and
 * marks that shop on each. The CALLER authorizes: this reads as the system.
 */
export type CustomerPotentialSalesRead = {
  half: SalesHalf;
  customers: Array<{ customer: PotentialSalesCustomer; asked: boolean; onProbe: boolean; probeShops: string[] }>;
};

export async function loadPotentialSalesOfCustomers(input: { customerIds: ReadonlyArray<string | null | undefined>; probe: ApprovalShopProbe; cairoToday: string }): Promise<CustomerPotentialSalesRead> {
  const asked = new Set(input.customerIds.flatMap((id) => (id ? [String(id)] : [])));
  const probing = input.probe.pairKeys.size + input.probe.venueIds.size + input.probe.marketingPharmacyIds.size > 0;
  const halves = halvesUpTo(input.cairoToday.slice(0, 7));
  if (asked.size === 0 && !probing) return { half: halves[0], customers: [] };
  const [org, basis, families, published] = await Promise.all([loadPhoenixCrmOrg(), companyBasis(), readFamilies(), readPublished(input.cairoToday)]);
  const half = chosenHalf(halves, published, null);
  const months = monthsOfHalf(half);

  const { customers, customerRows, grouping, linkRows, links } = basis;
  const byId = new Map(customers.map((customer) => [customer.customerId, customer]));
  const { shopOf, shops } = grouping;
  const rawByKey = new Map(linkRows.map((row) => [`${row.customer_id}|${row.pharmacy_key}`, row]));
  const rowsOfShop = new Map<string, ProbeLinkRow[]>();
  for (const link of links) {
    const raw = rawByKey.get(`${link.customerId}|${link.pharmacyKey}`);
    const list = rowsOfShop.get(shopOf(link)) ?? [];
    list.push({ sourceKind: textOrNull(raw?.source_kind), sourceId: textOrNull(raw?.source_id), directOrderPharmacyId: textOrNull(raw?.direct_order_pharmacy_id) });
    rowsOfShop.set(shopOf(link), list);
  }
  const probeShops = probing ? shopsOnProbe(shops, rowsOfShop, input.probe) : new Set<string>();
  const onProbe = new Set([...probeShops].flatMap((shopId) => [...(shops.get(shopId)?.customers ?? [])]));

  const hasRx = (customerId: string) => Object.values(byId.get(customerId)?.potential ?? {}).some((rx) => rx > 0);
  const wantedRows = customerRows.filter((row) => (asked.has(String(row.id)) || onProbe.has(String(row.id))) && hasRx(String(row.id)));
  const seats = wantedRows.flatMap((row) => org.seats.get(String(row.seat_id)) ?? []);
  const [names, bricks] = await Promise.all([loadPeopleNames(peopleToName(org, seats)), readBricks(wantedRows.map((row) => String(row.id)))]);
  const placeOf = new Map(placesOf(org, seats, (hrId) => nameOf(names, hrId)).map((place) => [place.seatId, place]));
  const wanted = new Set<string>();
  for (const row of wantedRows) {
    const customer = byId.get(String(row.id)) as SalesCustomerInput;
    const seat = org.seats.get(String(row.seat_id));
    const place = placeOf.get(String(row.seat_id));
    Object.assign(customer, {
      customerName: String(row.name ?? ""),
      lineCode: potentialSalesLineCode(seat?.lineCode ?? seat?.lineName ?? place?.lineName),
      lineName: place?.lineName ?? "No line",
      areaName: place?.areaName ?? "Territory",
      repName: place?.repName ?? null,
      teamId: place?.teamId ?? "",
      ...(bricks.get(customer.customerId) ?? { brickId: null, brickName: null }),
    });
    wanted.add(customer.customerId);
  }
  if (wanted.size === 0) return { half, customers: [] };

  const { all } = await figuresOf({ links, grouping, customers, wanted, months, published, office: false, families });
  return {
    half,
    customers: all.map((customer) => ({
      customer,
      asked: asked.has(customer.customerId),
      onProbe: onProbe.has(customer.customerId),
      probeShops: customer.pharmacies.filter((pharmacy) => probeShops.has(pharmacy.key)).map((pharmacy) => pharmacy.key),
    })),
  };
}

function previousPeriod(period: string): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}
