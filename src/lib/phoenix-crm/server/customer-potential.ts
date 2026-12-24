/**
 * Phoenix CRM — a PM customer's potential per product and the pharmacies linked to him, on his page
 * (owner, 13 Dec 2026). The rules are `customer-potential-rules.ts`; this file reads and writes them.
 *
 * WHO DOES WHAT
 *   - The territory's rep fills an EMPTY potential box and links pharmacies (`territoryForRepWrite`). A box
 *     he saved, and a pharmacy he linked, are his no longer: he can neither change nor remove them.
 *   - The people the owner named read the same section, read only (`readsPotentialOnCustomerPage`): the
 *     District Manager and the managers above him, SFE and the Super Admin, each through the list's own seat
 *     gate. The CEO reads it too since 17 Dec 2026 ("everydm and above").
 *   - The territory's reviewer (the rep's manager) writes the Sato code of a direct-order pharmacy the
 *     system could not match (`canReviewTerritory`). Until then that pharmacy is NOT linked: it holds its
 *     place on the customer and waits (`isPharmacyLinked`). The moment a Sato code is on a link — found by
 *     the system or written by the manager — the pharmacy's Pharma Overseas and Ibn Sina codes are read from
 *     the direct-order desk and put on it (`withDeskCodes`), so the rep never gives them for a direct-order
 *     pharmacy (owner, 13 Dec 2026).
 *   - The System Administrator alone changes or removes a saved box or a linked pharmacy, and corrects a
 *     Sato code (`canOverrideDecision`, real entries only).
 *
 * 🔴 THE SCREEN NEVER SENDS A PHARMACY'S PLACE. A recommended pharmacy comes back as the key the server
 * gave it, and the server finds it again from its own sources before measuring it, so no number typed or
 * edited in a browser can put a pharmacy inside 1,500 m. A pharmacy added by hand carries the phone's own
 * captured reading, read by the same parser as Add a pharmacy (`parsePharmacyPin`).
 *
 * 🔴 PHOENIX NEVER MAKES A SATO CODE HERE. A direct-order pharmacy already holds its code (`SATO_CODE_SHAPE`) from the
 * direct-order desk; this file finds it or takes it from the manager, and refuses a code no direct-order
 * pharmacy holds.
 */

import { logError } from "@/lib/observability/log";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { parsePharmacyPin } from "@/lib/phoenix-crm/entry-rules";
import { isUsableFix } from "@/lib/phoenix-crm/geo";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { parsePharmacyCodes, pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import {
  CANNOT_CHANGE_LATER,
  MANUAL_PHARMACY_NEEDS,
  NO_CLINIC_FOR_PHARMACIES,
  ONLY_PM_VALIDATED,
  PHARMACIES_FULL,
  PHARMACY_LINK_RADIUS_METERS,
  POTENTIAL_LOCKED,
  POTENTIAL_RX_MAX,
  firstAlreadySaved,
  heldTwinOf,
  isPharmacyLinked,
  linkCodesFromDesk,
  linkedPharmacyCount,
  linkKeyOf,
  linkKeysOf,
  matchDirectOrderPharmacy,
  nearestClinicMeters,
  normalizeSatoCode,
  SATO_CODE_EXAMPLES,
  parsePotentialEntries,
  pharmaciesStillNeeded,
  pharmacyTooFarText,
  potentialAlreadySavedText,
  recommendPharmacies,
  searchBox,
  slotsLeft,
  type GeoPointLike,
  type PharmacyCandidate,
  type PharmacySighting,
  type PharmacySourceKind,
} from "@/lib/phoenix-crm/customer-potential-rules";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import {
  canOverrideDecision,
  canReviewTerritory,
  canWriteAsRep,
  readTestFlag,
  territoryForRepWrite,
  territoryForView,
  type PhoenixCrmViewer,
} from "@/lib/phoenix-crm/server/access";
import { numberOrNull, selectByIds, textOrNull, throwIfError } from "@/lib/phoenix-crm/server/db";
import { readsPotentialOnCustomerPage } from "@/lib/phoenix-crm/server/customer-potential-board";
import { loadCodesOnFile } from "@/lib/phoenix-crm/server/pharmacy-details";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { lineProductsByFamily, type LineProductFamily } from "@/lib/phoenix-crm/server/products";
import {
  findDirectOrderPharmacyByCode,
  loadDirectOrderPharmacyRefs,
  readDirectOrderDistributorCodes,
  readDirectOrderValidationsInBox,
  readMarketingDirectOrderVenues,
  readMarketingPharmaciesInBox,
} from "@/lib/direct-orders/pharmacy-sightings";
import { retryReadOnceOnTimeout } from "@/lib/phoenix-crm/read-retry";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { potentialStage, type PotentialStage } from "@/lib/phoenix-crm/potential-dashboard-rules";
import { customerStates } from "@/lib/phoenix-crm/server/potential-territories";
import { forgetPotentialSalesBasis } from "@/lib/phoenix-crm/server/potential-sales-basis-cache";
import { eachBookIsOneShop, isEveryLinesBook, isOfferedToEveryLine, isShopBook, linksAnyDistributor, SHOP_BOOK_NAME, shopDisplayName, shopLinkKey, type ShopBook } from "@/lib/venues/distributor-shop-location";
import { readDistributorShopsInBox, type LocatedShop } from "@/lib/venues/distributor-shop-location-service";
import { codesPlacedByAPerson } from "@/lib/venues/pharmacy-location-on-file";

type Row = Record<string, unknown>;

const POTENTIALS = "phoenix_crm_customer_potentials";
const LINKS = "phoenix_crm_customer_pharmacy_links";
const LINK_COLUMNS =
  "id, customer_id, seat_id, origin, source_kind, source_id, pharmacy_key, pharmacy_name, pharma_overseas_code, ibn_sina_code, other_distributor_codes, direct_order, direct_order_pharmacy_id, sato_code, sato_code_by_hr_id, sato_code_at, distance_meters, linked_by_hr_id, linked_at";

export type { CustomerPotentialView, LinkedPharmacy, PotentialBox, RecommendedPharmacy } from "@/lib/phoenix-crm/customer-potential-rules";
import type { CustomerPotentialView, LinkedPharmacy, PotentialBox, RecommendedPharmacy, SheetShopCodes } from "@/lib/phoenix-crm/customer-potential-rules";

const SOURCE_TEXT: Record<PharmacySourceKind | "manual", string> = {
  linked: "Linked to another customer",
  crm_pharmacy: "On a Phoenix CRM list",
  marketing_pharmacy: "A marketing pharmacy",
  direct_order: "A direct-order pharmacy",
  // Said from the link's own codes where they are known (`sheetSourceText`); this is the fallback.
  distributor_address: "On a distributor's customer list",
  manual: "Added by hand",
};

/** Which distributor's list a shop of the sheets stands on. Its code is not said: the rep never asked for one. */
export function sheetSourceText(codes: SheetShopCodes): string {
  const names = [
    ...(codes.pharmaOverseas ? [SHOP_BOOK_NAME.pharma_overseas] : []),
    ...(codes.ibnSina ? [SHOP_BOOK_NAME.ibn_sina] : []),
    ...otherBooksOf(codes.others).map((entry) => SHOP_BOOK_NAME[entry.book]),
  ];
  if (names.length === 0) return SOURCE_TEXT.distributor_address;
  if (names.length === 1) return `On the ${names[0]} list`;
  return `On the ${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} lists`;
}

/** A link's other-distributor codes, "<book>:<code>[/<code>]" each, read back; an entry of no known book is left out. */
export function otherBooksOf(entries: readonly string[] | null | undefined): Array<{ book: ShopBook; codes: string }> {
  return (entries ?? []).flatMap((entry) => {
    const at = String(entry).indexOf(":");
    const book = at > 0 ? String(entry).slice(0, at) : "";
    const codes = at > 0 ? String(entry).slice(at + 1).trim() : "";
    return isShopBook(book) && !isEveryLinesBook(book) && codes ? [{ book, codes }] : [];
  });
}

function otherCodesOf(row: Row): string[] {
  return Array.isArray(row.other_distributor_codes) ? row.other_distributor_codes.map(String) : [];
}

function sourceTextOf(kind: string): string {
  return SOURCE_TEXT[kind as keyof typeof SOURCE_TEXT] ?? SOURCE_TEXT.manual;
}

function customerIdOf(raw: unknown): string {
  const customerId = typeof raw === "string" ? raw.trim() : "";
  if (!isUuid(customerId)) throw validationError("Choose a customer.");
  return customerId;
}

type CustomerRow = { id: string; name: string; listType: string; status: string };

async function readCustomer(seat: OrgSeat, isTest: boolean, customerId: string): Promise<CustomerRow> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_customers")
    .select("id, name, list_type, status")
    .eq("id", customerId)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .maybeSingle();
  throwIfError(error);
  if (!data) throw notFoundError("This customer is not on this territory's list. Reload the page.");
  const row = data as Row;
  return { id: String(row.id), name: String(row.name ?? ""), listType: String(row.list_type ?? ""), status: String(row.status ?? "") };
}

function applies(customer: CustomerRow): boolean {
  return customer.listType === "PM" && customer.status === "active";
}

/** One customer's active clinics that carry a usable location. */
async function readClinicsOf(seat: OrgSeat, isTest: boolean, customerId: string): Promise<GeoPointLike[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_places")
    .select("lat, lon, pin_lat, pin_lon")
    .eq("customer_id", customerId)
    .eq("seat_id", seat.seatId)
    .eq("is_test", isTest)
    .eq("status", "active");
  throwIfError(error);
  const clinics: GeoPointLike[] = [];
  for (const row of (data ?? []) as Row[]) {
    if (isUsableFix(row.lat, row.lon)) clinics.push({ lat: Number(row.lat), lon: Number(row.lon) });
    else if (isUsableFix(row.pin_lat, row.pin_lon)) clinics.push({ lat: Number(row.pin_lat), lon: Number(row.pin_lon) });
  }
  return clinics;
}

/**
 * The real customer a test customer was copied from: the same seat and the same carried-over contact. Null for a
 * test customer added by hand, which has no twin.
 */
async function realTwinOf(seat: OrgSeat, testCustomerId: string): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  const own = await supabase.from("phoenix_crm_customers").select("reference_contact_crm_id").eq("id", testCustomerId).eq("is_test", true).maybeSingle();
  throwIfError(own.error);
  const ref = (own.data as Row | null)?.reference_contact_crm_id;
  if (ref === null || ref === undefined) return null;
  const twin = await supabase
    .from("phoenix_crm_customers")
    .select("id")
    .eq("seat_id", seat.seatId)
    .eq("reference_contact_crm_id", ref)
    .eq("list_type", "PM")
    .eq("is_test", false)
    .limit(1)
    .maybeSingle();
  throwIfError(twin.error);
  return twin.data ? String((twin.data as Row).id) : null;
}

/**
 * The clinics the pharmacies are looked for around. A test customer whose own clinic was never captured stands
 * on its real twin's clinics (owner, 21 Dec 2026: the recommendations did not show on test accounts — 905 of
 * the 1,004 test PM customers had no located clinic, while every real one had). Read only: nothing is written
 * onto the twin, and what the test account links stays a test entry.
 */
async function readClinics(seat: OrgSeat, isTest: boolean, customerId: string): Promise<GeoPointLike[]> {
  const clinics = await readClinicsOf(seat, isTest, customerId);
  if (clinics.length > 0 || !isTest) return clinics;
  const twin = await realTwinOf(seat, customerId);
  return twin ? readClinicsOf(seat, false, twin) : clinics;
}

async function readActiveLinks(customerId: string): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin().from(LINKS).select(LINK_COLUMNS).eq("customer_id", customerId).is("removed_at", null).order("linked_at");
  throwIfError(error);
  return (data ?? []) as Row[];
}

async function readPotentials(customerId: string): Promise<Row[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(POTENTIALS)
    .select("id, product_family, rx_per_month, entered_by_hr_id, entered_at, changed_at")
    .eq("customer_id", customerId);
  throwIfError(error);
  return (data ?? []) as Row[];
}

// ── Where pharmacies stand ─────────────────────────────────────────────────────────────────────

/**
 * Every pharmacy with a known location inside the box: a Phoenix CRM pharmacy's pin, a marketing
 * pharmacy's captured location, and a direct-order pharmacy's validation photo (its captured reading when
 * the photo carries none). A marketing pharmacy linked to a direct-order pharmacy carries that pharmacy's
 * Sato code. Each one says whether it is VALIDATED: `recommendPharmacies` offers only those, while
 * `matchDirectOrderPharmacy` still reads them all. A box about 3 km across holds tens of pharmacies, so the reads are not paged.
 *
 * The marketing and direct-order reads are Direct Orders' own (`@/lib/direct-orders/pharmacy-sightings`), and the
 * shops placed from a distributor's sheet are `@/lib/venues`': outside its tables Phoenix CRM reads only the
 * organogram, people's names and the product list.
 */
export async function loadPharmacySightings(
  clinics: ReadonlyArray<GeoPointLike>,
  radiusMeters = PHARMACY_LINK_RADIUS_METERS + 100,
  options: { anyDistributor?: boolean } = {},
): Promise<PharmacySighting[]> {
  const box = searchBox(clinics, radiusMeters);
  return box ? loadPharmacySightingsInBox(box, options) : [];
}

/** The same inside a box the caller drew: Customer Validation reads a whole area's at once (owner, 24 Dec 2026). */
export async function loadPharmacySightingsInBox(box: ShopSearchBox, options: { anyDistributor?: boolean } = {}): Promise<PharmacySighting[]> {
  const supabase = getSupabaseAdmin();
  const [sheetShops, crm, everyMarketingRow, validationRows, linked] = await Promise.all([
    // 🔴 Another distributor's shop is the CNS line's alone (owner, 18 Dec 2026: "CNS only"): for any other line only
    // Ibn Sina's and Pharma Overseas' are read on, and the few shops he named for every line (22 Dec 2026).
    readSheetShopSightingsInBox(box, readDistributorShopsInBox, (shops) =>
      sheetShopSightings(options.anyDistributor ? shops : shops.filter((shop) => isOfferedToEveryLine(shop))),
    ),
    supabase
      .from("phoenix_crm_customers")
      .select("id, name, pharmacy_pin_lat, pharmacy_pin_lon")
      .eq("list_type", "Pharmacy")
      .eq("is_test", false)
      .gte("pharmacy_pin_lat", box.minLat)
      .lte("pharmacy_pin_lat", box.maxLat)
      .gte("pharmacy_pin_lon", box.minLon)
      .lte("pharmacy_pin_lon", box.maxLon),
    readMarketingPharmaciesInBox(box),
    readDirectOrderValidationsInBox(box),
    // Pharmacies already linked to another customer — a pharmacy added by hand stands only here.
    supabase
      .from(LINKS)
      .select(`${LINK_COLUMNS}, lat, lon, accuracy_meters, captured_at`)
      .is("removed_at", null)
      .eq("is_test", false)
      .gte("lat", box.minLat)
      .lte("lat", box.maxLat)
      .gte("lon", box.minLon)
      .lte("lon", box.maxLon),
  ]);
  throwIfError(crm.error);
  throwIfError(linked.error);

  // 🔴 A marketing pharmacy validated at the shop's own Google point is that shop, not a second sighting of it: offered
  // as Marketing's, the link would keep Google's point past its 30 days. The sheet's shop speaks for both.
  const sheetSpots = new Set(sheetShops.map((shop) => `${shop.lat}|${shop.lon}`));
  const marketingRows = everyMarketingRow.filter((row) => !sheetSpots.has(`${row.lat}|${row.lon}`));

  // The marketing pharmacies that ARE a direct-order pharmacy, through the venue link the transfer saved.
  const venueByMarketing = await readMarketingDirectOrderVenues(marketingRows.map((row) => row.id));

  const directOrderIds = new Set<string>([
    ...venueByMarketing.values(),
    ...validationRows.map((row) => row.pharmacyId).filter(Boolean),
    // A nursery linked to another customer is still a nursery: its own record says so.
    ...((linked.data ?? []) as Row[]).map((row) => textOrNull(row.direct_order_pharmacy_id)).filter((id): id is string => Boolean(id)),
  ]);
  const [directOrders, codesOnFile] = await Promise.all([
    loadDirectOrderPharmacyRefs([...directOrderIds]),
    // A CRM pharmacy is validated by its location and a distributor code; its pin alone is not enough.
    loadCodesOnFile(((crm.data ?? []) as Row[]).map((row) => String(row.id))),
  ]);

  const sightings: PharmacySighting[] = [];
  for (const row of (crm.data ?? []) as Row[]) {
    sightings.push({
      kind: "crm_pharmacy",
      id: String(row.id),
      name: String(row.name ?? ""),
      lat: Number(row.pharmacy_pin_lat),
      lon: Number(row.pharmacy_pin_lon),
      directOrderPharmacyId: null,
      satoCode: null,
      validated: codesOnFile.has(String(row.id)),
      nursery: false,
    });
  }
  for (const row of marketingRows) {
    const linkedPharmacy = directOrders.get(venueByMarketing.get(row.id) ?? "") ?? null;
    sightings.push({
      kind: "marketing_pharmacy",
      id: row.id,
      name: row.name,
      lat: row.lat,
      lon: row.lon,
      directOrderPharmacyId: linkedPharmacy?.id ?? null,
      satoCode: linkedPharmacy?.code ?? null,
      validated: row.validated || linkedPharmacy?.verified === true,
      nursery: row.nursery || linkedPharmacy?.nursery === true,
    });
  }
  const seenLinks = new Set<string>();
  for (const row of (linked.data ?? []) as Row[]) {
    const key = String(row.pharmacy_key ?? "");
    if (!key || seenLinks.has(key) || !isUsableFix(row.lat, row.lon)) continue;
    seenLinks.add(key);
    sightings.push({
      kind: "linked",
      id: String(row.id),
      name: String(row.pharmacy_name ?? ""),
      lat: Number(row.lat),
      lon: Number(row.lon),
      directOrderPharmacyId: textOrNull(row.direct_order_pharmacy_id),
      satoCode: textOrNull(row.sato_code),
      linkKey: key,
      validated: Boolean(textOrNull(row.sato_code) ?? textOrNull(row.pharma_overseas_code) ?? textOrNull(row.ibn_sina_code)) || otherBooksOf(otherCodesOf(row)).length > 0,
      nursery: directOrders.get(textOrNull(row.direct_order_pharmacy_id) ?? "")?.nursery === true,
    });
  }
  const seenDirect = new Set<string>();
  for (const row of validationRows) {
    const pharmacy = directOrders.get(row.pharmacyId);
    if (!pharmacy || seenDirect.has(pharmacy.id)) continue;
    const photo = isUsableFix(row.photoLat, row.photoLon);
    const lat = photo ? Number(row.photoLat) : Number(row.capturedLat);
    const lon = photo ? Number(row.photoLon) : Number(row.capturedLon);
    if (!isUsableFix(lat, lon)) continue;
    seenDirect.add(pharmacy.id);
    sightings.push({ kind: "direct_order", id: pharmacy.id, name: pharmacy.name || row.claimedName, lat, lon, directOrderPharmacyId: pharmacy.id, satoCode: pharmacy.code, validated: pharmacy.verified, nursery: pharmacy.nursery });
  }
  return [...sightings, ...sheetShops];
}

/**
 * One book's codes of the shop, as a link holds them: each of 3 to 30 characters, joined by "/" while they fit in
 * 30, which the sales read splits again; the key alone names the shop when none fits.
 */
function linkableCodes(rows: ReadonlyArray<LocatedShop>): string | null {
  let joined = "";
  for (const code of new Set(rows.map((row) => row.code))) {
    if (code.length < 3 || code.length > 30) continue;
    const next = joined ? `${joined}/${code}` : code;
    if (next.length <= 30) joined = next;
  }
  return joined || null;
}

/** The other distributors' codes of one shop, one "<book>:<code>[/<code>]" per book, in the order the rows came. */
function otherBookCodes(rows: ReadonlyArray<LocatedShop>): string[] {
  const books = [...new Set(rows.map((row) => row.book).filter((book) => !isEveryLinesBook(book)))];
  return books.flatMap((book) => {
    const codes = linkableCodes(rows.filter((row) => row.book === book));
    return codes ? [`${book}:${codes}`] : [];
  });
}

/** A shop's codes for its link; `others` only when another distributor's book holds it. */
function sheetShopCodes(rows: ReadonlyArray<LocatedShop>): SheetShopCodes {
  const others = otherBookCodes(rows);
  return {
    ibnSina: linkableCodes(rows.filter((row) => row.book === "ibn_sina")),
    pharmaOverseas: linkableCodes(rows.filter((row) => row.book === "pharma_overseas")),
    ...(others.length > 0 ? { others } : {}),
  };
}

/** The latitude/longitude box the pharmacy reads search (`searchBox`). */
export type ShopSearchBox = { minLat: number; maxLat: number; minLon: number; maxLon: number };

/**
 * The shops placed from a distributor's sheet inside the box, as sightings. They only ADD to the list: where they
 * cannot be read, the pharmacies people recorded are still offered, and the failure is logged.
 *
 * 🔴 A TIMED-OUT READ IS TRIED ONCE MORE (owner, 18 Dec 2026: "Add the retry"). On 17 Dec at 17:16 Cairo the
 * distributor-codes read inside this chain never reached Supabase, and the rep's list waited 15 seconds and came back
 * without these shops; the same read answered in 0.3 s on the reload. The whole chain is repeated once, only on a
 * timeout (`retryReadOnceOnTimeout`): both steps only read.
 */
export async function readSheetShopSightingsInBox(
  box: ShopSearchBox,
  read: (box: ShopSearchBox) => Promise<LocatedShop[]> = readDistributorShopsInBox,
  toSightings: (shops: ReadonlyArray<LocatedShop>) => Promise<PharmacySighting[]> = sheetShopSightings,
  onFailure: (error: unknown) => void = (error) =>
    logError("The distributors' pharmacies could not be read for a customer's list", { error, labels: { event: "distributor_shop_sightings_unread" } }),
): Promise<PharmacySighting[]> {
  try {
    return await retryReadOnceOnTimeout(() => read(box).then(toSightings));
  } catch (error) {
    onFailure(error);
    return [];
  }
}

/**
 * The Ibn Sina and Pharma Overseas pharmacies placed from their own sheet address (owner, 17 Dec 2026), one
 * sighting per shop: a customer of both distributors is two rows of one Google place, and carries both codes.
 *
 * 🔴 WHERE A PERSON ALREADY PLACED ONE OF THE SHOP'S CODES, HIS PLACE SPEAKS AND THIS ONE IS NOT OFFERED: it is
 * kept unvalidated, only so that the shop he recorded can take over the key customers are already linked under.
 *
 * 🔴 TWO CODES OF ONE BOOK AT ONE PLACE ARE ONE SHOP ONLY UNDER ONE NAME AT ONE ADDRESS — a second account of the
 * shop, mostly an old code — offered once with both codes, so the sales of both count. Owner, 18 Dec 2026: "لو هو
 * نفس الادريس ونفس النيم … لو ادريس مختلف خلاص ده فرع وده فرع". A branch is offered from its own spot, and here
 * Google gave two branches one: which of them stands there is unknown, so neither is offered.
 */
export async function sheetShopSightings(shops: ReadonlyArray<LocatedShop>): Promise<PharmacySighting[]> {
  if (shops.length === 0) return [];
  const [links, placed] = await Promise.all([
    // In parts: a whole area holds some five hundred shops, more keys than one address line may carry.
    selectByIds<Row>(LINKS, "id, pharmacy_key, lat", "pharmacy_key", shops.map((shop) => shopLinkKey(shop.book, shop.code)), (query) => query.is("removed_at", null).eq("is_test", false)),
    // A person types only an Ibn Sina or Pharma Overseas code, so only those can be a shop a person placed.
    codesPlacedByAPerson(shops.flatMap((shop) => (isEveryLinesBook(shop.book) ? [{ distributor: shop.book, key: pharmacyCodeKey(shop.code) }] : []))),
  ]);
  const heldKeys = new Set<string>();
  const capturedKeys = new Set<string>();
  for (const row of links) {
    heldKeys.add(String(row.pharmacy_key));
    if (row.lat !== null && row.lat !== undefined) capturedKeys.add(String(row.pharmacy_key));
  }
  const byPlace = new Map<string, LocatedShop[]>();
  for (const shop of shops) byPlace.set(shop.placeId, [...(byPlace.get(shop.placeId) ?? []), shop]);
  return [...byPlace.values()].map((found) => {
    // Ibn Sina and Pharma Overseas first, so a shop every line is offered keeps one key whichever line links it.
    const rows = [...found.filter((row) => isEveryLinesBook(row.book)), ...found.filter((row) => !isEveryLinesBook(row.book))];
    const keys = rows.map((shop) => shopLinkKey(shop.book, shop.code));
    const shop = rows[0];
    const held = keys.find((key) => heldKeys.has(key));
    return {
      kind: "distributor_address" as const,
      id: `${shop.book}:${pharmacyCodeKey(shop.code)}`,
      name: shopDisplayName(shop.name),
      lat: shop.latitude,
      lon: shop.longitude,
      directOrderPharmacyId: null,
      satoCode: null,
      linkKey: held ?? keys[0],
      otherKeys: keys,
      linkedElsewhere: held !== undefined,
      codes: sheetShopCodes(rows),
      address: shop.address,
      validated: eachBookIsOneShop(rows) && !keys.some((key) => capturedKeys.has(key)) && !rows.some((row) => isEveryLinesBook(row.book) && placed.has({ distributor: row.book, key: pharmacyCodeKey(row.code) })),
      nursery: false,
    };
  });
}

/** A pharmacy on a customer, as Customer Validation reads it to offer the same shop. */
export type PharmacyOnCustomer = {
  codes: SheetShopCodes;
  customerId: string;
  directOrderPharmacyId: string | null;
  key: string;
  lat: number | null;
  /** False for a direct-order pharmacy still waiting for its Sato code: it holds its place and is not linked yet. */
  linked: boolean;
  linkId: string;
  lon: number | null;
  name: string;
  sourceId: string | null;
  sourceKind: string;
};

/**
 * The active pharmacies of these customers, or these links by their own id. Real entries only. Read by Marketing's
 * Customer Validation (`potential-pharmacies-service.ts`), which offers a doctor the pharmacies already on him.
 */
export async function readPharmaciesOnCustomers(by: "customer_id" | "id", ids: ReadonlyArray<string>): Promise<PharmacyOnCustomer[]> {
  const wanted = [...new Set(ids.filter((id) => isUuid(id)))];
  const parts = Array.from({ length: Math.ceil(wanted.length / 100) }, (_, index) => wanted.slice(index * 100, index * 100 + 100));
  const reads = await Promise.all(parts.map((part) =>
    getSupabaseAdmin().from(LINKS).select(`${LINK_COLUMNS}, lat, lon`).in(by, part).is("removed_at", null).eq("is_test", false).order("linked_at")));
  return reads.flatMap((read) => {
    throwIfError(read.error);
    return ((read.data ?? []) as unknown as Row[]).map((row): PharmacyOnCustomer => ({
      codes: { ibnSina: textOrNull(row.ibn_sina_code), others: otherCodesOf(row), pharmaOverseas: textOrNull(row.pharma_overseas_code) },
      customerId: String(row.customer_id),
      directOrderPharmacyId: textOrNull(row.direct_order_pharmacy_id),
      key: String(row.pharmacy_key),
      lat: numberOrNull(row.lat),
      linked: isPharmacyLinked({ directOrder: row.direct_order === true, satoCode: textOrNull(row.sato_code) }),
      linkId: String(row.id),
      lon: numberOrNull(row.lon),
      name: String(row.pharmacy_name ?? ""),
      sourceId: textOrNull(row.source_id),
      sourceKind: String(row.source_kind ?? ""),
    }));
  });
}

// ── Reading the section ────────────────────────────────────────────────────────────────────────

export async function loadCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown },
): Promise<CustomerPotentialView> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  const administer = canOverrideDecision(viewer, isTest);
  const base: CustomerPotentialView = {
    shown: readsPotentialOnCustomerPage(viewer, seat),
    applies: false,
    notApplyingText: ONLY_PM_VALIDATED,
    lineName: seat.lineName,
    boxes: [],
    pharmacies: [],
    slotsLeft: 0,
    pharmaciesNeeded: 0,
    hasClinic: false,
    recommended: [],
    can: { fill: false, link: false, setSatoCode: false, administer },
    cannotChangeText: CANNOT_CHANGE_LATER,
  };
  if (!base.shown || !applies(customer)) return base;

  const [families, potentials, links, clinics] = await Promise.all([
    lineProductsByFamily(seat.lineName),
    readPotentials(customerId),
    readActiveLinks(customerId),
    readClinics(seat, isTest, customerId),
  ]);
  const fill = canWriteAsRep(viewer, seat, isTest);
  const left = slotsLeft(links.length);
  const link = fill && left > 0 && clinics.length > 0;
  const sightings = link ? await loadPharmacySightings(clinics, undefined, { anyDistributor: linksAnyDistributor(seat.lineCode) }) : [];
  const linkedKeys = new Set(links.map((row) => String(row.pharmacy_key)));
  const recommended: PharmacyCandidate[] = link ? recommendPharmacies(sightings, clinics, linkedKeys) : [];
  const names = await loadPeopleNames([...potentials.map((row) => textOrNull(row.entered_by_hr_id)), ...links.map((row) => textOrNull(row.linked_by_hr_id))]);

  return {
    ...base,
    applies: true,
    notApplyingText: null,
    boxes: buildBoxes(families, potentials, names),
    pharmacies: links.map((row) => linkedPharmacyOf(row, names)),
    slotsLeft: left,
    pharmaciesNeeded: pharmaciesStillNeeded(linkedCountOf(links), customerId),
    hasClinic: clinics.length > 0,
    recommended: recommended.map((candidate) => ({
      key: candidate.key,
      name: candidate.name,
      distanceMeters: candidate.distanceMeters,
      aboutDistance: candidate.kind === "distributor_address",
      satoCode: candidate.satoCode,
      sourceText: candidate.kind === "distributor_address" && candidate.codes ? sheetSourceText(candidate.codes) : sourceTextOf(candidate.satoCode ? "direct_order" : candidate.kind),
      // Some sheets repeat the shop's name where its address belongs: that tells the rep nothing.
      address: candidate.address && candidate.address.trim() !== candidate.name ? candidate.address : null,
    })),
    can: { fill, link, setSatoCode: administer || canReviewTerritory(viewer, seat, isTest), administer },
  };
}

/**
 * One box per family of the line, in the line's own order. A family saved earlier and since dropped from
 * the line is still shown at the end: a figure the rep saved is never hidden by a product list change.
 */
export function buildBoxes(families: ReadonlyArray<LineProductFamily>, potentials: ReadonlyArray<Row>, names: ReadonlyMap<string, string> | Parameters<typeof nameOf>[0]): PotentialBox[] {
  const byFamily = new Map(potentials.map((row) => [String(row.product_family), row]));
  const boxes: PotentialBox[] = families.map((entry) => boxOf(entry.family, entry.products, byFamily.get(entry.family) ?? null, names));
  const listed = new Set(families.map((entry) => entry.family));
  for (const [family, row] of byFamily) if (!listed.has(family)) boxes.push(boxOf(family, [], row, names));
  return boxes;
}

function boxOf(family: string, products: string[], row: Row | null, names: Parameters<typeof nameOf>[0]): PotentialBox {
  return {
    family,
    products,
    rxPerMonth: row ? numberOrNull(row.rx_per_month) : null,
    savedAt: row ? textOrNull(row.entered_at) : null,
    savedByName: row ? nameOf(names, textOrNull(row.entered_by_hr_id)) : null,
    changedAt: row ? textOrNull(row.changed_at) : null,
  };
}

function linkedPharmacyOf(row: Row, names: Parameters<typeof nameOf>[0]): LinkedPharmacy {
  const directOrder = row.direct_order === true;
  const satoCode = textOrNull(row.sato_code);
  return {
    linkId: String(row.id),
    name: String(row.pharmacy_name ?? ""),
    origin: row.origin === "manual" ? "manual" : "recommended",
    sourceText:
      row.source_kind === "distributor_address"
        ? sheetSourceText({ ibnSina: textOrNull(row.ibn_sina_code), pharmaOverseas: textOrNull(row.pharma_overseas_code), others: otherCodesOf(row) })
        : sourceTextOf(String(row.source_kind ?? "manual")),
    aboutDistance: row.source_kind === "distributor_address",
    directOrder,
    satoCode,
    waitingForSatoCode: !isPharmacyLinked({ directOrder, satoCode }),
    pharmaOverseasCode: textOrNull(row.pharma_overseas_code),
    ibnSinaCode: textOrNull(row.ibn_sina_code),
    distanceMeters: numberOrNull(row.distance_meters) ?? 0,
    linkedAt: String(row.linked_at ?? ""),
    linkedByName: nameOf(names, textOrNull(row.linked_by_hr_id)),
  };
}

/** The active links that count as linked: a direct-order one waiting for its Sato code does not. */
function linkedCountOf(links: ReadonlyArray<Row>): number {
  return linkedPharmacyCount(links.map((row) => ({ directOrder: row.direct_order === true, satoCode: textOrNull(row.sato_code) })));
}

// ── The rep fills empty boxes ──────────────────────────────────────────────────────────────────

export async function saveCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; entries: unknown },
): Promise<{ saved: number }> {
  const { seat, isTest } = territoryForRepWrite(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  if (!applies(customer)) throw validationError(ONLY_PM_VALIDATED);
  const [families, potentials, links] = await Promise.all([lineProductsByFamily(seat.lineName), readPotentials(customerId), readActiveLinks(customerId)]);
  // The minimum is the rep's door only: the System Administrator's own door (`administerCustomerPotential`) is apart.
  if (pharmaciesStillNeeded(linkedCountOf(links), customerId) > 0) throw validationError(POTENTIAL_LOCKED);
  const parsed = parsePotentialEntries(raw.entries, families.map((entry) => entry.family));
  if (!parsed.ok) throw validationError(parsed.error);
  const already = firstAlreadySaved(parsed.value, new Set(potentials.map((row) => String(row.product_family))));
  if (already) throw conflictError(potentialAlreadySavedText(already), "phoenix_crm_potential_saved");

  const { error } = await getSupabaseAdmin()
    .from(POTENTIALS)
    .insert(
      parsed.value.map((entry) => ({
        customer_id: customerId,
        seat_id: seat.seatId,
        line_code: seat.lineCode,
        product_family: entry.family,
        rx_per_month: entry.rxPerMonth,
        is_test: isTest,
        entered_by_hr_id: viewer.hrId,
      })),
    );
  if ((error as { code?: unknown } | null)?.code === "23505") {
    throw conflictError("One of these products was saved on another screen a moment ago. Reload the page.", "phoenix_crm_potential_saved");
  }
  throwIfError(error);
  forgetPotentialSalesBasis();
  return { saved: parsed.value.length };
}

// ── The rep links pharmacies ───────────────────────────────────────────────────────────────────

type ManualInput = { name?: unknown; codes?: unknown; directOrder?: unknown; pin?: unknown };

export async function linkCustomerPharmacies(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; picks?: unknown; manual?: unknown },
): Promise<{ linked: number; waitingForSatoCode: number }> {
  const { seat, isTest } = territoryForRepWrite(viewer, raw.seatId, readTestFlag(raw.test));
  const customerId = customerIdOf(raw.customerId);
  const customer = await readCustomer(seat, isTest, customerId);
  if (!applies(customer)) throw validationError(ONLY_PM_VALIDATED);

  const picks = Array.isArray(raw.picks) ? [...new Set(raw.picks.map((pick) => String(pick ?? "").trim()).filter(Boolean))] : [];
  const manual = raw.manual && typeof raw.manual === "object" ? (raw.manual as ManualInput) : null;
  if (picks.length === 0 && !manual) throw validationError("Choose a pharmacy, or add one by hand.");

  const [clinics, links] = await Promise.all([readClinics(seat, isTest, customerId), readActiveLinks(customerId)]);
  if (clinics.length === 0) throw validationError(NO_CLINIC_FOR_PHARMACIES);
  const left = slotsLeft(links.length);
  const asked = picks.length + (manual ? 1 : 0);
  if (left === 0) throw conflictError(PHARMACIES_FULL, "phoenix_crm_pharmacies_full");
  if (asked > left) throw validationError(`This customer has room for ${left} more ${left === 1 ? "pharmacy" : "pharmacies"}. Choose fewer.`);

  const sightings = await loadPharmacySightings(clinics, undefined, { anyDistributor: linksAnyDistributor(seat.lineCode) });
  const linkedKeys = new Set(links.map((row) => String(row.pharmacy_key)));
  const rows: Row[] = [];
  const keys = new Set<string>();

  if (picks.length > 0) {
    // Every pharmacy within reach, not only the first page the screen showed.
    const near = new Map(recommendPharmacies(sightings, clinics, new Set(), 1000).map((candidate) => [candidate.key, candidate]));
    for (const pick of picks) {
      const candidate = near.get(pick);
      if (!candidate) throw validationError("One of the pharmacies you chose is no longer offered for this customer. Reload the page.");
      const key = linkKeyOf(candidate);
      if (linkKeysOf(candidate).some((held) => linkedKeys.has(held)) || keys.has(key)) throw conflictError(`${candidate.name} is already linked to this customer.`, "phoenix_crm_pharmacy_linked");
      keys.add(key);
      if (candidate.kind === "linked") {
        rows.push({ ...linkBase(seat, isTest, customerId, viewer), ...(await sharedLinkRow(candidate, clinics)) });
        continue;
      }
      const fromSheet = candidate.kind === "distributor_address";
      rows.push({
        ...linkBase(seat, isTest, customerId, viewer),
        origin: "recommended",
        source_kind: candidate.kind,
        // A shop of a distributor's sheet is named by its codes, and its point is Google's: that may be kept 30
        // days and lives in its own table alone, so the link holds the distance and never the point.
        source_id: fromSheet ? null : candidate.id,
        pharma_overseas_code: candidate.codes?.pharmaOverseas ?? null,
        ibn_sina_code: candidate.codes?.ibnSina ?? null,
        other_distributor_codes: candidate.codes?.others && candidate.codes.others.length > 0 ? [...candidate.codes.others] : null,
        pharmacy_key: key,
        pharmacy_name: candidate.name.slice(0, 200) || "Pharmacy",
        direct_order: candidate.satoCode !== null,
        direct_order_pharmacy_id: candidate.directOrderPharmacyId,
        sato_code: candidate.satoCode,
        sato_code_at: candidate.satoCode ? new Date().toISOString() : null,
        lat: fromSheet ? null : candidate.lat,
        lon: fromSheet ? null : candidate.lon,
        distance_meters: candidate.distanceMeters,
      });
    }
  }

  if (manual) {
    const row = manualLinkRow(manual, clinics, sightings);
    if (linkedKeys.has(row.pharmacy_key as string) || keys.has(row.pharmacy_key as string)) {
      throw conflictError(`${String(row.pharmacy_name)} is already linked to this customer.`, "phoenix_crm_pharmacy_linked");
    }
    // The same shop under another code or as a direct order, or one chosen above: one shop is linked once.
    const twin = heldTwinOf({ lat: Number(row.lat), lon: Number(row.lon), name: String(row.pharmacy_name) }, sightings, new Set([...linkedKeys, ...keys]));
    if (twin) throw conflictError(`${twin.name} is already linked to this customer.`, "phoenix_crm_pharmacy_linked");
    keys.add(row.pharmacy_key as string);
    rows.push({ ...linkBase(seat, isTest, customerId, viewer), ...row });
  }

  const { error } = await getSupabaseAdmin().from(LINKS).insert(await withDeskCodes(rows));
  if (error) {
    const text = `${(error as { message?: unknown }).message ?? ""}`;
    if (text.includes("phoenix_crm_pharmacy_links_full")) throw conflictError(PHARMACIES_FULL, "phoenix_crm_pharmacies_full");
    if ((error as { code?: unknown }).code === "23505") throw conflictError("One of these pharmacies is already linked to this customer. Reload the page.", "phoenix_crm_pharmacy_linked");
  }
  throwIfError(error);
  forgetPotentialSalesBasis();
  const waitingForSatoCode = rows.filter((row) => !isPharmacyLinked({ directOrder: row.direct_order === true, satoCode: textOrNull(row.sato_code) })).length;
  return { linked: rows.length - waitingForSatoCode, waitingForSatoCode };
}

/**
 * The rows, each direct-order pharmacy that carries its Sato code given its Pharma Overseas and Ibn Sina codes
 * from the direct-order desk. The desk's code wins over one already on the row; a code the desk does not hold
 * leaves the row's own. A row still waiting for its Sato code is left as it is: it is not linked yet.
 */
async function withDeskCodes(rows: Row[]): Promise<Row[]> {
  const ids = rows.filter((row) => textOrNull(row.sato_code)).map((row) => textOrNull(row.direct_order_pharmacy_id)).filter((id): id is string => Boolean(id));
  if (ids.length === 0) return rows;
  const desk = await readDirectOrderDistributorCodes(ids);
  return rows.map((row) => {
    const id = textOrNull(row.sato_code) ? textOrNull(row.direct_order_pharmacy_id) : null;
    return id ? { ...row, ...deskCodeStamp(desk.get(id) ?? []) } : row;
  });
}

/** Only the codes the desk holds, so a code it does not hold is never blanked on the link. */
function deskCodeStamp(codes: Parameters<typeof linkCodesFromDesk>[0]): Row {
  const found = linkCodesFromDesk(codes);
  const stamp: Row = {};
  if (found.pharma_overseas_code) stamp.pharma_overseas_code = found.pharma_overseas_code;
  if (found.ibn_sina_code) stamp.ibn_sina_code = found.ibn_sina_code;
  return stamp;
}

/**
 * A pharmacy already linked to another customer, linked here too: the same key, name, codes and Sato code as
 * there — it IS that pharmacy — measured again from THIS customer's clinics. A direct-order pharmacy still
 * waiting for its Sato code waits here too, and takes it when the manager writes it on either customer.
 */
async function sharedLinkRow(candidate: PharmacyCandidate, clinics: ReadonlyArray<GeoPointLike>): Promise<Row> {
  const { data, error } = await getSupabaseAdmin().from(LINKS).select(`${LINK_COLUMNS}, lat, lon, accuracy_meters, captured_at`).eq("id", candidate.id).maybeSingle();
  throwIfError(error);
  const original = data as Row | null;
  if (!original) throw validationError("One of the pharmacies you chose is no longer linked. Reload the page.");
  const meters = nearestClinicMeters({ lat: Number(original.lat), lon: Number(original.lon) }, clinics);
  if (meters === null || meters > PHARMACY_LINK_RADIUS_METERS) throw validationError(pharmacyTooFarText(meters ?? 0));
  return {
    origin: "recommended",
    source_kind: original.source_kind,
    source_id: original.source_id ?? null,
    pharmacy_key: original.pharmacy_key,
    pharmacy_name: original.pharmacy_name,
    pharma_overseas_code: original.pharma_overseas_code ?? null,
    ibn_sina_code: original.ibn_sina_code ?? null,
    other_distributor_codes: original.other_distributor_codes ?? null,
    direct_order: original.direct_order === true,
    direct_order_pharmacy_id: original.direct_order_pharmacy_id ?? null,
    sato_code: original.sato_code ?? null,
    sato_code_by_hr_id: original.sato_code_by_hr_id ?? null,
    sato_code_at: original.sato_code_at ?? null,
    lat: Number(original.lat),
    lon: Number(original.lon),
    accuracy_meters: original.accuracy_meters ?? null,
    captured_at: original.captured_at ?? null,
    distance_meters: meters,
  };
}

function linkBase(seat: OrgSeat, isTest: boolean, customerId: string, viewer: PhoenixCrmViewer): Row {
  return { customer_id: customerId, seat_id: seat.seatId, is_test: isTest, linked_by_hr_id: viewer.hrId };
}

/**
 * A pharmacy the rep adds by hand: its name, the phone's own reading at the pharmacy, and at least one of a
 * Pharma Overseas code, an Ibn Sina code or the direct-order mark. Refused past 1,500 m of every clinic. A
 * direct-order pharmacy needs no code from him: one the system can match keeps its Sato code at once and is
 * linked; otherwise it waits, not linked, for the manager's Sato code.
 */
export function manualLinkRow(manual: ManualInput, clinics: ReadonlyArray<GeoPointLike>, sightings: ReadonlyArray<PharmacySighting>): Row {
  const name = String(manual.name ?? "").replace(/\s+/g, " ").trim();
  if (name.length < 2) throw validationError(MANUAL_PHARMACY_NEEDS);
  if (name.length > 200) throw validationError("The pharmacy's name is too long. Write it as on its sign.");
  const codes = parsePharmacyCodes(manual.codes as never);
  if (!codes.ok) throw validationError(codes.error);
  const directOrder = manual.directOrder === true;
  // A direct-order pharmacy is never asked for a distributor code: its codes come from the direct-order desk
  // once its Sato code is on it, so a code sent beside the mark is not kept (owner, 13 Dec 2026).
  const typedCodes = directOrder ? [] : codes.value;
  if (typedCodes.length === 0 && !directOrder) throw validationError(MANUAL_PHARMACY_NEEDS);
  const pin = parsePharmacyPin(manual.pin, { required: true });
  if (!pin.ok) throw validationError(pin.error);
  if (!pin.value) throw validationError(MANUAL_PHARMACY_NEEDS);
  const point = { lat: pin.value.lat, lon: pin.value.lon };
  const meters = nearestClinicMeters(point, clinics);
  if (meters === null) throw validationError(NO_CLINIC_FOR_PHARMACIES);
  if (meters > PHARMACY_LINK_RADIUS_METERS) throw validationError(pharmacyTooFarText(meters));

  const match = directOrder ? matchDirectOrderPharmacy({ ...point, name }, sightings) : null;
  const overseas = typedCodes.find((entry) => entry.distributor === "pharma_overseas") ?? null;
  const ibnSina = typedCodes.find((entry) => entry.distributor === "ibn_sina") ?? null;
  const firstCode = overseas ?? ibnSina;
  const key = match?.directOrderPharmacyId
    ? `direct_order:${match.directOrderPharmacyId}`
    : firstCode
      ? `manual:${firstCode.distributor}:${firstCode.codeKey}`
      : `manual:name:${customerNameKey(name).slice(0, 160) || name.slice(0, 160)}`;
  return {
    origin: "manual",
    source_kind: "manual",
    source_id: null,
    pharmacy_key: key,
    pharmacy_name: name,
    pharma_overseas_code: overseas?.code ?? null,
    ibn_sina_code: ibnSina?.code ?? null,
    direct_order: directOrder,
    direct_order_pharmacy_id: match?.directOrderPharmacyId ?? null,
    sato_code: match?.satoCode ?? null,
    sato_code_at: match?.satoCode ? new Date().toISOString() : null,
    lat: point.lat,
    lon: point.lon,
    accuracy_meters: pin.value.accuracyMeters,
    captured_at: pin.value.capturedAt,
    distance_meters: meters,
  };
}

// ── The manager writes a Sato code ─────────────────────────────────────────────────────────────

export async function setPharmacySatoCode(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; linkId: unknown; code: unknown },
): Promise<{ satoCode: string }> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  const administer = canOverrideDecision(viewer, isTest);
  if (!administer && !canReviewTerritory(viewer, seat, isTest)) throw forbiddenError("The rep's manager writes a pharmacy's Sato code.");
  const linkId = typeof raw.linkId === "string" ? raw.linkId.trim() : "";
  if (!isUuid(linkId)) throw validationError("Choose a pharmacy.");
  const code = normalizeSatoCode(raw.code);
  if (!code) throw validationError(`Write the Sato code as it stands on the direct-order desk, for example ${SATO_CODE_EXAMPLES}.`);

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from(LINKS).select("id, direct_order, sato_code, pharmacy_key").eq("id", linkId).eq("seat_id", seat.seatId).eq("is_test", isTest).is("removed_at", null).maybeSingle();
  throwIfError(error);
  const link = data as Row | null;
  if (!link) throw notFoundError("This pharmacy is no longer linked here. Reload the page.");
  if (link.direct_order !== true) throw validationError("Only a direct-order pharmacy carries a Sato code.");
  if (textOrNull(link.sato_code) && !administer) throw conflictError("This pharmacy already has its Sato code. Only the System Administrator can change it.", "phoenix_crm_sato_code_set");

  const found = await findDirectOrderPharmacyByCode(code);
  if (found.status === "missing") throw validationError(`No direct-order pharmacy has the Sato code ${code}. Check it on the direct-order desk.`);
  if (found.status === "merged") {
    throw validationError(found.intoCode ? `${code} was merged into ${found.intoCode}. Write ${found.intoCode}.` : `${code} was merged into another pharmacy.`);
  }
  if (found.status === "inactive") throw validationError(`${code} is no longer active on the direct-order desk.`);

  // With the code, the system reads the pharmacy's distributor codes from the direct-order desk and puts them on
  // the link — and only now is the pharmacy linked (owner, 13 Dec 2026).
  const desk = await readDirectOrderDistributorCodes([found.id]);
  // The same pharmacy linked to other customers waits for the same code, so it reaches every one of them that
  // is still waiting — never one that already holds a code.
  const stamp = {
    sato_code: code,
    direct_order_pharmacy_id: found.id,
    sato_code_by_hr_id: viewer.hrId,
    sato_code_at: new Date().toISOString(),
    ...deskCodeStamp(desk.get(found.id) ?? []),
  };
  const update = await supabase.from(LINKS).update(stamp).eq("id", linkId);
  throwIfError(update.error);
  const shared = await supabase.from(LINKS).update(stamp).eq("pharmacy_key", String(link.pharmacy_key)).eq("direct_order", true).is("sato_code", null).is("removed_at", null);
  throwIfError(shared.error);
  forgetPotentialSalesBasis();
  return { satoCode: code };
}

// ── The System Administrator changes or removes ───────────────────────────────────────────────

export async function administerCustomerPotential(
  viewer: PhoenixCrmViewer,
  raw: { seatId: unknown; test: unknown; customerId: unknown; action: unknown; family?: unknown; rxPerMonth?: unknown; linkId?: unknown },
): Promise<{ done: string }> {
  const { seat, isTest } = territoryForView(viewer, raw.seatId, readTestFlag(raw.test));
  if (!canOverrideDecision(viewer, isTest)) throw forbiddenError("Only the System Administrator changes or removes what a rep saved here.");
  const customerId = customerIdOf(raw.customerId);
  await readCustomer(seat, isTest, customerId);
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();

  if (raw.action === "remove_pharmacy") {
    const linkId = typeof raw.linkId === "string" ? raw.linkId.trim() : "";
    if (!isUuid(linkId)) throw validationError("Choose a pharmacy.");
    const { data, error } = await supabase
      .from(LINKS)
      .update({ removed_at: now, removed_by_hr_id: viewer.hrId })
      .eq("id", linkId)
      .eq("customer_id", customerId)
      .is("removed_at", null)
      .select("id");
    throwIfError(error);
    if (!data || data.length === 0) throw notFoundError("This pharmacy is no longer linked here. Reload the page.");
    forgetPotentialSalesBasis();
    return { done: "removed" };
  }

  const family = String(raw.family ?? "").trim();
  if (!family) throw validationError("Choose a product.");
  if (raw.action === "clear_potential") {
    const { error } = await supabase.from(POTENTIALS).delete().eq("customer_id", customerId).eq("product_family", family);
    throwIfError(error);
    forgetPotentialSalesBasis();
    return { done: "cleared" };
  }
  if (raw.action === "set_potential") {
    const text = String(raw.rxPerMonth ?? "").trim();
    if (!/^\d{1,4}$/.test(text) || Number(text) > POTENTIAL_RX_MAX) throw validationError(`Write a whole number of prescriptions from 0 to ${POTENTIAL_RX_MAX.toLocaleString("en-US")}.`);
    const families = await lineProductsByFamily(seat.lineName);
    const existing = await supabase.from(POTENTIALS).select("id").eq("customer_id", customerId).eq("product_family", family).maybeSingle();
    throwIfError(existing.error);
    if (existing.data) {
      const { error } = await supabase
        .from(POTENTIALS)
        .update({ rx_per_month: Number(text), changed_by_hr_id: viewer.hrId, changed_at: now })
        .eq("id", String((existing.data as Row).id));
      throwIfError(error);
      forgetPotentialSalesBasis();
      return { done: "changed" };
    }
    if (!families.some((entry) => entry.family === family)) throw validationError("This product is not on the line. Reload the page.");
    const { error } = await supabase.from(POTENTIALS).insert({
      customer_id: customerId,
      seat_id: seat.seatId,
      line_code: seat.lineCode,
      product_family: family,
      rx_per_month: Number(text),
      is_test: isTest,
      entered_by_hr_id: viewer.hrId,
    });
    throwIfError(error);
    forgetPotentialSalesBasis();
    return { done: "saved" };
  }
  throw validationError("Choose what to change.");
}

// ── The rep's own List ─────────────────────────────────────────────────────────────────────────

/**
 * Where each validated PM customer of a territory stands on his potential, for the rep's own List (owner, 17 Dec
 * 2026, "Potential not filled"). The SAME rows and the SAME calculation as the Customer potential dashboard
 * (`readPotentialRows`, `customerStates`, `potentialStage`), so the count the rep sees is the count his manager reads.
 * Paged: a territory of 200 doctors carries several figures and up to four pharmacies each, past PostgREST's 1,000.
 * A customer the potential does not apply to is not asked for (`customerIds`, the caller's PM and active only).
 */
export async function loadListPotentialStages(seatId: string, isTest: boolean, customerIds: ReadonlyArray<string>): Promise<Map<string, PotentialStage>> {
  if (customerIds.length === 0) return new Map();
  const supabase = getSupabaseAdmin();
  const byId = { cursorColumn: "id", cursorOf: (row: Row) => String(row.id) };
  const [potentials, links] = await Promise.all([
    fetchAllRowsKeyset<Row>(
      () => supabase.from(POTENTIALS).select("id, customer_id, product_family, rx_per_month, entered_at").eq("seat_id", seatId).eq("is_test", isTest),
      byId,
    ),
    fetchAllRowsKeyset<Row>(
      () => supabase.from(LINKS).select("id, customer_id, direct_order, sato_code, origin, linked_at").eq("seat_id", seatId).eq("is_test", isTest).is("removed_at", null),
      byId,
    ),
  ]);
  const states = customerStates({ customers: customerIds.map((id) => ({ id, seat_id: seatId })), potentials, links });
  return new Map([...states].map(([customerId, state]) => [customerId, potentialStage(state)]));
}
