/**
 * What Customer potential holds for a doctor, handed to Customer Validation as pharmacies he can add.
 *
 * Owner, 24 Dec 2026: "when the dm chose the dr ... the system should do all the pharmacies that the system
 * recommended in the customer potential and the dm choose what he wants to link". So for each doctor:
 *  - every pharmacy already linked to him on Customer potential, wherever it stands;
 *  - every pharmacy around his clinics by Customer potential's own rules (`recommendPharmacies`): validated shops
 *    within 1,500 m, one row a shop, the distributors' sheets included.
 *
 * 🔴 ALL OF THEM, FOR EVERY LINE (owner, the same day: "not only what the reps linked but show all phs within 1500 m of
 * the dr"). So neither of Customer potential's two limits is kept here: its nearest 30, and the other distributors'
 * shops for the CNS line alone, which is a rule about what a rep may LINK there. The form takes any distributor's code.
 *
 * Each one carries every distributor code Phoenix holds for it, because the code is what validates it in Marketing.
 *
 * 🔴 A shop placed from its sheet carries NO place to copy: the point is Google's, and the save reads it from its own
 * table, where it is renewed or removed (`distributor-shop-points.ts`).
 *
 * It only READS, and the doctors were checked against the viewer's reach by the caller.
 */

import { readDirectOrderDistributorCodes } from "@/lib/direct-orders/pharmacy-sightings";
import { crmCopiedPlace } from "@/lib/marketing-requests/crm-doctor-pick";
import type { NearbyPharmacyCandidate, NearbyPharmacyCode, NearbyPoint } from "@/lib/marketing-requests/nearby-pharmacies";
import { distributorCodeMatchKey } from "@/lib/marketing-requests/pharmacy-code-first";
import {
  linkKeysOf,
  recommendPharmacies,
  type GeoPointLike,
  type PharmacyCandidate,
  type PharmacySighting,
  type SheetShopCodes,
} from "@/lib/phoenix-crm/customer-potential-rules";
import {
  loadPharmacySightingsInBox,
  otherBooksOf,
  readPharmaciesOnCustomers,
  type PharmacyOnCustomer,
} from "@/lib/phoenix-crm/server/customer-potential";
import { selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { isShopBook, shopBookOf, type ShopBook } from "@/lib/venues/shop-books";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

type Row = Record<string, unknown>;

/**
 * The marketing distributor a book's code is typed under on the form. El Ezaby has none there, so a shop known by its
 * code alone is offered with no code.
 */
export const MARKETING_DISTRIBUTOR_OF_BOOK: Readonly<Record<ShopBook, number | null>> = {
  ibn_sina: 17,
  pharma_overseas: 19,
  egd: 14,
  epda: 16,
  mec: 18,
  ramco: 20,
  sofico: 21,
  el_ezaby: null,
};

/** One book's codes as a link keeps them, "1581383/1572095" being two: each one a line of the form. */
export function codeLinesOf(book: ShopBook | null, codes: string | null): NearbyPharmacyCode[] {
  const distributorId = book ? MARKETING_DISTRIBUTOR_OF_BOOK[book] : null;
  if (!distributorId || !codes) return [];
  return codes.split("/").map((code) => code.trim()).filter(Boolean).map((code) => ({ code, distributorId }));
}

export function sheetCodeLines(codes: SheetShopCodes | undefined): NearbyPharmacyCode[] {
  if (!codes) return [];
  return [
    ...codeLinesOf("ibn_sina", codes.ibnSina),
    ...codeLinesOf("pharma_overseas", codes.pharmaOverseas),
    ...otherBooksOf(codes.others).flatMap((entry) => codeLinesOf(entry.book, entry.codes)),
  ];
}

/** Each code once, however it is padded, Ibn Sina's and POS's first: only those validate a pharmacy. */
export function oneOfEachCode(lines: readonly NearbyPharmacyCode[]): NearbyPharmacyCode[] {
  const validating: number[] = [17, 19];
  const once = [...new Map(lines.map((line) => [distributorCodeMatchKey(line.distributorId, line.code), line])).values()];
  return [...once.filter((line) => validating.includes(line.distributorId)), ...once.filter((line) => !validating.includes(line.distributorId))];
}

/** One pharmacy of one doctor: the link he holds, the shop the list offers, or both when they are one. */
export type PotentialPharmacy = { link: PharmacyOnCustomer | null; shop: PharmacyCandidate | null };

/**
 * A doctor's pharmacies: the ones on him in Customer potential, then every other one within its 1,500 m. A linked shop
 * the list still knows is one row, found by the key it is held under.
 */
export function potentialPharmaciesOf(
  clinics: readonly GeoPointLike[],
  links: readonly PharmacyOnCustomer[],
  sightings: readonly PharmacySighting[],
): PotentialPharmacy[] {
  const around = recommendPharmacies(sightings, clinics, new Set(), Number.POSITIVE_INFINITY);
  const used = new Set<PharmacyCandidate>();
  const held = links.map((link): PotentialPharmacy => {
    const shop = around.find((candidate) => !used.has(candidate) && linkKeysOf(candidate).includes(link.key)) ?? null;
    if (shop) used.add(shop);
    return { link, shop };
  });
  return [...held, ...around.filter((candidate) => !used.has(candidate)).map((shop) => ({ link: null, shop }))];
}

/** The codes and saved places behind the pharmacies' own records, read once for every doctor asked about. */
type PotentialRecords = {
  crmCodes: ReadonlyMap<string, NearbyPharmacyCode[]>;
  crmPlaces: ReadonlyMap<string, NonNullable<ReturnType<typeof crmCopiedPlace>>>;
  directOrderCodes: ReadonlyMap<string, NearbyPharmacyCode[]>;
  marketingCodes: ReadonlyMap<string, NearbyPharmacyCode[]>;
};

/** The same shop on another doctor, by its link's id: a shop offered because somebody else is linked to it. */
type SharedLinks = ReadonlyMap<string, PharmacyOnCustomer>;

const linksOf = ({ link, shop }: PotentialPharmacy, shared: SharedLinks): PharmacyOnCustomer[] =>
  [link, shop?.kind === "linked" ? shared.get(shop.id) : null].flatMap((held) => held ?? []);

/**
 * The records a pharmacy IS, in the lists they come from. 🔴 A link to a rep's own pharmacy keeps no code of its own
 * (all 2,751 of them, 24 Dec 2026): it names the record that has it, so that record is read here.
 */
function recordIdsOf(pharmacy: PotentialPharmacy, shared: SharedLinks): { crm: string[]; directOrder: string[]; marketing: string[] } {
  const links = linksOf(pharmacy, shared);
  const { shop } = pharmacy;
  const from = (kind: "crm_pharmacy" | "marketing_pharmacy") => [...new Set([
    ...(shop?.kind === kind ? [shop.id] : []),
    ...links.flatMap((link) => (link.sourceKind === kind && link.sourceId ? [link.sourceId] : [])),
  ])];
  return {
    crm: from("crm_pharmacy"),
    directOrder: [...new Set([shop?.directOrderPharmacyId, ...links.map((link) => link.directOrderPharmacyId)].flatMap((id) => id ?? []))],
    marketing: from("marketing_pharmacy"),
  };
}

function gather<K extends string>(rows: readonly Row[], idColumn: K, linesOf: (row: Row) => NearbyPharmacyCode[]): Map<string, NearbyPharmacyCode[]> {
  const byId = new Map<string, NearbyPharmacyCode[]>();
  for (const row of rows) byId.set(String(row[idColumn]), [...(byId.get(String(row[idColumn])) ?? []), ...linesOf(row)]);
  return byId;
}

async function readRecords(pharmacies: readonly PotentialPharmacy[], shared: SharedLinks): Promise<PotentialRecords> {
  const ids = pharmacies.map((pharmacy) => recordIdsOf(pharmacy, shared));
  const crmIds = ids.flatMap((record) => record.crm);
  const [typed, matched, customers, places, marketing, directOrders] = await Promise.all([
    selectByIds<Row>("phoenix_crm_pharmacy_codes", "id, crm_customer_id, distributor, code", "crm_customer_id", crmIds),
    // A code Phoenix matched and saved for the pharmacy, nobody having typed one (owner, 13 Nov 2026).
    selectByIds<Row>("phoenix_crm_pharmacy_distributor_links", "id, crm_customer_id, distributor_code, customer_code", "crm_customer_id", crmIds, (query) => query.eq("active", true)),
    selectByIds<Row>("phoenix_crm_customers", "id, status, pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_address", "id", crmIds, (query) => query.eq("is_test", false)),
    selectByIds<Row>("phoenix_crm_places", "id, customer_id, lat, lon, address, captured_at", "customer_id", crmIds, (query) => query.eq("is_test", false).eq("status", "active").is("retired_at", null)),
    selectByIds<Row>("marketing_pharmacy_distributor_codes", "id, pharmacy_id, distributor_id, distributor_pharmacy_code, active", "pharmacy_id", ids.flatMap((record) => record.marketing)),
    readDirectOrderDistributorCodes(ids.flatMap((record) => record.directOrder)),
  ]);
  const crmCodes = gather(typed, "crm_customer_id", (row) => codeLinesOf(isShopBook(String(row.distributor)) ? row.distributor as ShopBook : null, textOrNull(row.code)));
  for (const [id, lines] of gather(matched, "crm_customer_id", (row) => codeLinesOf(shopBookOf(String(row.distributor_code ?? "")), textOrNull(row.customer_code)))) {
    // What a person typed answers for its distributor; a matched code is read only where nobody typed one.
    const own = crmCodes.get(id) ?? [];
    crmCodes.set(id, [...own, ...lines.filter((line) => !own.some((held) => held.distributorId === line.distributorId))]);
  }
  const crmPlaces = new Map(customers.flatMap((row) => {
    const place = crmCopiedPlace({
      kind: "pharmacy",
      pin: { address: row.pharmacy_pin_address, lat: row.pharmacy_pin_lat, lon: row.pharmacy_pin_lon },
      places: places.filter((entry) => entry.customer_id === row.id).map((entry) => ({ address: entry.address, capturedAt: entry.captured_at, lat: entry.lat, lon: entry.lon })),
      status: row.status,
    });
    return place ? [[String(row.id), place] as const] : [];
  }));
  return {
    crmCodes,
    crmPlaces,
    directOrderCodes: new Map([...directOrders].map(([id, rows]) => [id, rows.flatMap((row) => codeLinesOf(shopBookOf(row.distributorCode), row.customerCode))])),
    marketingCodes: gather(marketing.filter((row) => row.active !== false), "pharmacy_id", (row) => {
      const code = textOrNull(row.distributor_pharmacy_code);
      return code ? [{ code, distributorId: Number(row.distributor_id) }] : [];
    }),
  };
}

function candidateOf(pharmacy: PotentialPharmacy, shared: SharedLinks, records: PotentialRecords, clinic: NearbyPoint): NearbyPharmacyCandidate | null {
  const { link, shop } = pharmacy;
  const name = (link?.name || shop?.name || "").trim();
  if (!name || isCertainWholesalerVenue(name)) return null;
  const ids = recordIdsOf(pharmacy, shared);
  const codes = oneOfEachCode([
    ...linksOf(pharmacy, shared).flatMap((held) => sheetCodeLines(held.codes)),
    ...sheetCodeLines(shop?.codes),
    ...ids.crm.flatMap((id) => records.crmCodes.get(id) ?? []),
    ...ids.marketing.flatMap((id) => records.marketingCodes.get(id) ?? []),
    ...ids.directOrder.flatMap((id) => records.directOrderCodes.get(id) ?? []),
  ]);
  const point = shop
    ? { latitude: shop.lat, longitude: shop.lon }
    : link?.lat != null && link.lon != null ? { latitude: link.lat, longitude: link.lon } : null;
  const place = ids.crm.map((id) => records.crmPlaces.get(id)).find((saved) => saved !== undefined) ?? null;
  // Some sheets repeat the shop's name where its address belongs: that says nothing.
  const address = shop?.address && shop.address.trim() !== name ? shop.address : place?.address ?? null;
  return {
    address,
    // On him under a point Phoenix no longer holds: it is his all the same, with no distance to tell.
    approximate: point === null,
    codes,
    id: link ? `link:${link.linkId}` : `${shop?.kind}:${shop?.id}`,
    ...(link?.linked ? { isLinked: true } : {}),
    name,
    place,
    point: point ?? clinic,
    source: "customer_potential",
    // Settled by the save's own rule before it is shown (`settleStanding`).
    standing: codes.length > 0 ? "Location and code on file" : "Needs its distributor code",
    validated: false,
  };
}

/** The clinics this near one another are read in one box: a district's worth of doctors in a few reads. */
const BOX_DEGREES = 0.2;
/** Customer potential's 1,500 m and the 100 m its own page reads around it. */
const REACH_METRES = 1_600;

function boxesOf(clinics: readonly GeoPointLike[]) {
  const boxes = new Map<string, { maxLat: number; maxLon: number; minLat: number; minLon: number }>();
  for (const clinic of clinics) {
    const lat = REACH_METRES / 111_320;
    const lon = lat / Math.max(Math.cos((clinic.lat * Math.PI) / 180), 0.2);
    const key = `${Math.floor(clinic.lat / BOX_DEGREES)}:${Math.floor(clinic.lon / BOX_DEGREES)}`;
    const held = boxes.get(key);
    boxes.set(key, {
      maxLat: Math.max(held?.maxLat ?? -Infinity, clinic.lat + lat),
      maxLon: Math.max(held?.maxLon ?? -Infinity, clinic.lon + lon),
      minLat: Math.min(held?.minLat ?? Infinity, clinic.lat - lat),
      minLon: Math.min(held?.minLon ?? Infinity, clinic.lon - lon),
    });
  }
  return [...boxes.values()];
}

async function sightingsAround(clinics: readonly GeoPointLike[]): Promise<PharmacySighting[]> {
  const found = await Promise.all(boxesOf(clinics).map((box) => loadPharmacySightingsInBox(box, { anyDistributor: true })));
  // Two boxes may share an edge: a shop on it is one sighting.
  return [...new Map(found.flat().map((sighting) => [`${sighting.kind}:${sighting.id}`, sighting])).values()];
}

/** Each of these doctors' pharmacies on Customer potential, by his Phoenix CRM id. Throws on a failed read. */
export async function loadPotentialPharmacies(
  doctors: ReadonlyMap<string, readonly NearbyPoint[]>,
): Promise<Map<string, NearbyPharmacyCandidate[]>> {
  const located = [...doctors].filter(([, places]) => places.length > 0)
    .map(([id, places]) => ({ clinics: places.map((place) => ({ lat: place.latitude, lon: place.longitude })), id, places }));
  if (located.length === 0) return new Map();
  const [links, sightings] = await Promise.all([
    readPharmaciesOnCustomers("customer_id", located.map((doctor) => doctor.id)),
    sightingsAround(located.flatMap((doctor) => doctor.clinics)),
  ]);
  const byDoctor = located.map((doctor) => ({
    doctor,
    pharmacies: potentialPharmaciesOf(doctor.clinics, links.filter((link) => link.customerId === doctor.id), sightings),
  }));
  const every = byDoctor.flatMap((entry) => entry.pharmacies);
  const shared: SharedLinks = new Map((await readPharmaciesOnCustomers("id", every.flatMap(({ shop }) => (shop?.kind === "linked" ? [shop.id] : []))))
    .map((link) => [link.linkId, link]));
  const records = await readRecords(every, shared);
  return new Map(byDoctor.map(({ doctor, pharmacies }) => [
    doctor.id,
    pharmacies.flatMap((pharmacy) => candidateOf(pharmacy, shared, records, doctor.places[0]) ?? []),
  ]));
}
