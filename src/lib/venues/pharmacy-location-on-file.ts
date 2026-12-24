/**
 * Where a pharmacy stands, from whichever part of Phoenix already knows it by its Ibn Sina or POS code.
 *
 * Owner, 2026-12-15: "if any customer is validated anywhere make it also validated to be placed once is
 * enough", and "if a pharmacy have a location and have a distributor code in pharma overseas or Ibn Sina,
 * then this pharmacy is validated". Marketing and Direct Orders both ask this one question, so it is
 * answered here for both and neither keeps its own copy.
 *
 * The order is fixed: a place a person stood at (a verified Direct Orders venue, a validated Marketing
 * pharmacy, a rep's Phoenix CRM pharmacy) comes first, and the pin made from the distributor sheet's
 * address is used only when none of them knows the code. Records that disagree by more than a kilometre
 * are not one shop: then nobody knows, and the pin does not settle it either.
 *
 * MARKETING ALONE reads what Customer potential counts as known too (owner, 24 Dec 2026, of the pharmacies it
 * recommends: "if the location of the ph is here and the code then its validated no need to validate it again"):
 * after the people above, the place a rep captured when he added the pharmacy to a customer by hand and the pin of a
 * pharmacy whose code Phoenix matched; last of all, the point it offers the distributor's shop at.
 *
 * 🔴 DIRECT ORDERS TAKES NONE OF THEM, NOT EVEN SECOND HAND. The location a Marketing pharmacy was given says where it
 * was copied from (`marketing_pharmacies.location_source`), and one that is not a visit is never read back as one: not
 * by its coordinates, which a pin a person put on the same spot can share, and not only under the code asked about.
 *
 * It only READS, apart from the pins it may ask Google for. Throws on a failed read.
 */

import { readDirectOrderLocationsByCustomerCode } from "@/lib/direct-orders/pharmacy-location-by-code";
import { distanceBetweenFixesMeters } from "@/lib/evidence/capture-trust";
import { crmCopiedPlace } from "@/lib/marketing-requests/crm-doctor-pick";
import {
  hasUsableLocation,
  pharmacyCodeIsRecognised,
  pharmacyRecordDistributor,
  type PharmacyRecordDistributor,
} from "@/lib/marketing-requests/pharmacy-on-record";
import { PHARMACY_CODE_LINK_FAMILY, pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  customerKey,
  loadDistributorAddressPins,
  type AddressPin,
  type DistributorCustomer,
  type PinLookups,
} from "@/lib/venues/distributor-address-pin-service";
import { isLiveShopPoint, placesOfTwoShops, readSheetShopPoints, sheetShopKey, type SheetShopPoint } from "@/lib/venues/distributor-shop-points";

type Row = Record<string, unknown>;

/** Two records of one code this far apart are not one shop, so neither location is taken. */
const ONE_SHOP_METRES = 1_000;

/**
 * Where a location comes from. `customer_potential` and `shop_point` are given to Marketing alone: a place whose code
 * nobody typed on the pharmacy's own record, and Google's point of the distributor's shop.
 */
export type PharmacyLocationSource = "customer_potential" | "direct_orders" | "distributor_address" | "marketing" | "phoenix_crm" | "shop_point";

/** A Marketing pharmacy placed by one of these was not stood at: its location is never handed on. */
const NOT_A_VISIT: ReadonlySet<string> = new Set<PharmacyLocationSource>(["customer_potential", "distributor_address", "shop_point"]);

export const isLocationOfAVisit = (locationSource: unknown): boolean => !NOT_A_VISIT.has(String(locationSource ?? ""));

export type PharmacyLocationFound = {
  address: string | null;
  capturedAt: string | null;
  latitude: number;
  longitude: number;
  source: PharmacyLocationSource;
};

/** One code as a pharmacy carries it: whose it is, and its key without leading zeros. */
export type PharmacyCodeOnFile = { distributor: PharmacyRecordDistributor; key: string };

/** Are these all the same shop's door, give or take; one far-off point makes the answer "nobody knows". */
export function agreedLocation(found: readonly PharmacyLocationFound[]): PharmacyLocationFound | null {
  const usable = found.filter((point) => hasUsableLocation(point.latitude, point.longitude));
  if (usable.length === 0) return null;
  for (const left of usable) {
    for (const right of usable) {
      if ((distanceBetweenFixesMeters(left, right) ?? 0) > ONE_SHOP_METRES) return null;
    }
  }
  return [...usable].sort((left, right) => String(right.capturedAt ?? "").localeCompare(String(left.capturedAt ?? "")))[0];
}

/** Which of the two a distributor's book belongs to: PS is Pharma Overseas, IS-S is Ibn Sina; null for any other. */
export function pharmacyCodeFamily(distributorCode: string): PharmacyRecordDistributor | null {
  const book = distributorCode.trim().toUpperCase();
  return (Object.keys(PHARMACY_CODE_LINK_FAMILY) as PharmacyRecordDistributor[])
    .find((family) => PHARMACY_CODE_LINK_FAMILY[family].includes(book)) ?? null;
}

const codeId = (code: PharmacyCodeOnFile): string => `${code.distributor}::${code.key}`;

/** Overseas prints "0001513103" for the code a rep types as "1513103"; both spellings are asked for. */
const spellingsOf = (codes: readonly PharmacyCodeOnFile[]): string[] => codes.flatMap((code) => [code.key, code.key.padStart(10, "0")]);

async function readIn(table: string, columns: string, column: string, ids: readonly string[]): Promise<Row[]> {
  // Four parts at a time: a whole area's shops are asked about at once, and one part after another took seconds.
  const parts = await mapWithConcurrency(chunk(dedupeIds(ids), 100), 4, async (part) => {
    const read = await getSupabaseAdmin().from(table).select(columns).in(column, part);
    if (read.error) throw read.error;
    return (read.data ?? []) as unknown as Row[];
  });
  return parts.flat();
}

type Located = { code: PharmacyCodeOnFile; point: PharmacyLocationFound };

async function locatedInDirectOrders(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  return (await readDirectOrderLocationsByCustomerCode(spellingsOf(codes))).flatMap((row) => {
    const distributor = pharmacyCodeFamily(row.distributorCode);
    return distributor
      ? [{
          code: { distributor, key: pharmacyCodeKey(row.customerCode) },
          point: { address: row.address, capturedAt: row.capturedAt, latitude: row.latitude, longitude: row.longitude, source: "direct_orders" as const },
        }]
      : [];
  });
}

/** The validated Marketing pharmacies that hold one of these codes, with a location somebody gave, whatever their photo. */
async function locatedInMarketing(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  const codeRows = (await readIn(
    "marketing_pharmacy_distributor_codes",
    "pharmacy_id, distributor_id, normalized_pharmacy_code, reference_status, master_match_kind, active",
    "normalized_pharmacy_code",
    spellingsOf(codes),
  )).filter((row) => row.active !== false && pharmacyCodeIsRecognised({
    distributorId: row.distributor_id,
    masterMatchKind: textOrNull(row.master_match_kind),
    referenceStatus: textOrNull(row.reference_status),
  }));
  const pharmacies = new Map((await readIn(
    "marketing_pharmacies",
    "id, active, merged_into_pharmacy_id, validation_status, captured_latitude, captured_longitude, captured_address, captured_at, location_source",
    "id",
    codeRows.map((row) => String(row.pharmacy_id)),
  ))
    .filter((row) => row.active !== false && !row.merged_into_pharmacy_id && isLocationOfAVisit(row.location_source)
      && (row.validation_status === "system_validated" || row.validation_status === "sfe_validated")
      && hasUsableLocation(row.captured_latitude, row.captured_longitude))
    .map((row) => [String(row.id), row]));
  return codeRows.flatMap((row) => {
    const pharmacy = pharmacies.get(String(row.pharmacy_id));
    const distributor = pharmacyRecordDistributor(row.distributor_id);
    return pharmacy && distributor
      ? [{
          code: { distributor, key: pharmacyCodeKey(String(row.normalized_pharmacy_code ?? "")) },
          point: {
            address: textOrNull(pharmacy.captured_address),
            capturedAt: textOrNull(pharmacy.captured_at),
            latitude: Number(pharmacy.captured_latitude),
            longitude: Number(pharmacy.captured_longitude),
            source: "marketing" as const,
          },
        }]
      : [];
  });
}

/** The pharmacies on the reps' lists whose code a person wrote down. */
async function locatedInPhoenixCrm(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  const written = await readIn("phoenix_crm_pharmacy_codes", "crm_customer_id, distributor, code_key", "code_key", codes.map((code) => code.key));
  return placesOfCrmPharmacies(written.map((row) => ({
    code: { distributor: String(row.distributor) as PharmacyRecordDistributor, key: String(row.code_key) },
    crmCustomerId: String(row.crm_customer_id),
  })), "phoenix_crm");
}

/** The pharmacies on the reps' lists whose code Phoenix matched and saved (owner, 13 Nov 2026), nobody having typed one. */
async function locatedThroughSavedLinks(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  const saved = await readIn("phoenix_crm_pharmacy_distributor_links", "crm_customer_id, distributor_code, customer_code, active", "customer_code", spellingsOf(codes));
  return placesOfCrmPharmacies(saved.flatMap((row) => {
    const distributor = row.active === false ? null : pharmacyCodeFamily(String(row.distributor_code ?? ""));
    return distributor ? [{ code: { distributor, key: pharmacyCodeKey(String(row.customer_code ?? "")) }, crmCustomerId: String(row.crm_customer_id) }] : [];
  }), "customer_potential");
}

async function placesOfCrmPharmacies(
  crmCodes: ReadonlyArray<{ code: PharmacyCodeOnFile; crmCustomerId: string }>,
  source: "customer_potential" | "phoenix_crm",
): Promise<Located[]> {
  const crmIds = dedupeIds(crmCodes.map((row) => row.crmCustomerId));
  if (crmIds.length === 0) return [];
  const customers: Row[] = [];
  const places: Row[] = [];
  const supabase = getSupabaseAdmin();
  for (const part of chunk(crmIds, 100)) {
    const [customerRead, placeRead] = await Promise.all([
      supabase
        .from("phoenix_crm_customers")
        .select("id, status, pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_address")
        .in("id", part)
        .eq("is_test", false),
      supabase
        .from("phoenix_crm_places")
        .select("customer_id, lat, lon, address, captured_at")
        .in("customer_id", part)
        .eq("is_test", false)
        .eq("status", "active")
        .is("retired_at", null),
    ]);
    if (customerRead.error) throw customerRead.error;
    if (placeRead.error) throw placeRead.error;
    customers.push(...((customerRead.data ?? []) as Row[]));
    places.push(...((placeRead.data ?? []) as Row[]));
  }
  return customers.flatMap((customer) => {
    const own = places.filter((place) => place.customer_id === customer.id);
    const place = crmCopiedPlace({
      kind: "pharmacy",
      pin: { address: customer.pharmacy_pin_address, lat: customer.pharmacy_pin_lat, lon: customer.pharmacy_pin_lon },
      places: own.map((row) => ({ address: row.address, capturedAt: row.captured_at, lat: row.lat, lon: row.lon })),
      status: customer.status,
    });
    if (!place) return [];
    const capturedAt = own.map((row) => String(row.captured_at ?? "")).sort().at(-1) || null;
    return crmCodes.filter((row) => row.crmCustomerId === customer.id).map((row) => ({
      code: row.code,
      point: { address: place.address, capturedAt, latitude: place.lat, longitude: place.lng, source },
    }));
  });
}

/**
 * The pharmacies reps added to a customer by hand on Customer potential, each with the reading the phone took there.
 * Only those: a link chosen from the list carries another record's place, which is read from that record.
 */
async function locatedInCustomerPotential(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  const spellings = spellingsOf(codes);
  if (spellings.length === 0) return [];
  // One code to a box here: a link that carries two ("1581383/0001572095") was chosen from the list, never typed.
  const columns: Record<PharmacyRecordDistributor, string> = { ibn_sina: "ibn_sina_code", pharma_overseas: "pharma_overseas_code" };
  const reads = await Promise.all((Object.keys(columns) as PharmacyRecordDistributor[]).flatMap((distributor) =>
    chunk(dedupeIds(spellings), 100).map(async (part) => {
      const read = await getSupabaseAdmin()
        .from("phoenix_crm_customer_pharmacy_links")
        .select(`${columns[distributor]}, lat, lon, captured_at`)
        .eq("source_kind", "manual")
        .eq("is_test", false)
        .is("removed_at", null)
        .in(columns[distributor], part);
      if (read.error) throw read.error;
      return ((read.data ?? []) as unknown as Row[]).filter((row) => hasUsableLocation(row.lat, row.lon)).map((row) => ({
        code: { distributor, key: pharmacyCodeKey(String(row[columns[distributor]] ?? "")) },
        point: { address: null, capturedAt: textOrNull(row.captured_at), latitude: Number(row.lat), longitude: Number(row.lon), source: "customer_potential" as const },
      }));
    })));
  return reads.flat();
}

/** The places a person gave, without those that stand on a sheet-address pin: those are the sheet speaking again. */
function withoutPins(located: readonly Located[], pins: Iterable<AddressPin>): Located[] {
  const pinned = [...pins];
  return located.filter(({ point }) => !pinned.some((pin) => pin.latitude === point.latitude && pin.longitude === point.longitude));
}

/**
 * Which of these codes a PERSON already placed: on a Direct Orders venue, a validated Marketing pharmacy or a
 * rep's Phoenix CRM pharmacy. Asks Google nothing. A list that holds Google's point for a shop drops it for
 * these, because the place somebody stood at is already known and may be another one. `placeOf` is that place, or
 * null where the people who stood there disagree. A Marketing pharmacy placed by the shop's own Google point is not a
 * person (`isLocationOfAVisit`): read as one, it would take the shop off Customer potential's list.
 */
export async function codesPlacedByAPerson(
  codes: readonly PharmacyCodeOnFile[],
): Promise<{ has(code: PharmacyCodeOnFile): boolean; placeOf(codes: readonly PharmacyCodeOnFile[]): PharmacyLocationFound | null }> {
  const asked = codes.filter((code) => code.key);
  const placed = new Map<string, PharmacyLocationFound[]>();
  if (asked.length > 0) {
    const [directOrders, marketing, crm, stored] = await Promise.all([
      locatedInDirectOrders(asked),
      locatedInMarketing(asked),
      locatedInPhoenixCrm(asked),
      loadDistributorAddressPins(customersOf(asked), { maxLookups: 0 }),
    ]);
    for (const row of withoutPins([...directOrders, ...marketing, ...crm], stored.pins.values())) {
      placed.set(codeId(row.code), [...(placed.get(codeId(row.code)) ?? []), row.point]);
    }
  }
  return {
    has: (code) => placed.has(codeId(code)),
    placeOf: (wanted) => agreedLocation(wanted.flatMap((code) => placed.get(codeId(code)) ?? [])),
  };
}

/** A code as every book of its company may hold it: the sheet says which of them really has it. */
function customersOf(codes: readonly PharmacyCodeOnFile[]): DistributorCustomer[] {
  return codes.flatMap((code) => PHARMACY_CODE_LINK_FAMILY[code.distributor].map((distributorCode) => ({ customerCode: code.key, distributorCode })));
}

const fromPin = (pin: AddressPin): PharmacyLocationFound => ({
  address: pin.address,
  capturedAt: pin.locatedAt,
  latitude: pin.latitude,
  longitude: pin.longitude,
  source: "distributor_address",
});

const fromShopPoint = (point: SheetShopPoint): PharmacyLocationFound => ({
  address: point.address || null,
  capturedAt: point.locatedAt,
  latitude: point.latitude,
  longitude: point.longitude,
  source: "shop_point",
});

/**
 * The location of each of these pharmacies, keyed by its own id; one nobody can place is left out.
 *
 * `except` names the records the asker reads itself, so its own row never answers it. A pharmacy nobody
 * knows may cost one Google lookup while `maxPinLookups` lasts; `asked` says how many were spent. Marketing
 * (`except: "marketing"`) also reads what Customer potential knows, each only where nothing before it answered.
 */
export async function findPharmacyLocations(
  pharmacies: ReadonlyArray<{ codes: readonly PharmacyCodeOnFile[]; id: string }>,
  options: { except: "direct_orders" | "marketing"; lookups?: PinLookups; maxPinLookups: number },
): Promise<{ asked: number; found: Map<string, PharmacyLocationFound> }> {
  const found = new Map<string, PharmacyLocationFound>();
  const codes = [...new Map(pharmacies.flatMap((pharmacy) => pharmacy.codes).filter((code) => code.key).map((code) => [codeId(code), code])).values()];
  if (codes.length === 0) return { asked: 0, found };

  const forMarketing = options.except === "marketing";
  const [elsewhere, inCrm, stored, shopPoints, inPotential] = await Promise.all([
    forMarketing ? locatedInDirectOrders(codes) : locatedInMarketing(codes),
    locatedInPhoenixCrm(codes),
    loadDistributorAddressPins(customersOf(codes), { maxLookups: 0 }),
    forMarketing ? readSheetShopPoints(codes) : Promise.resolve(new Map<string, SheetShopPoint>()),
    forMarketing
      ? Promise.all([locatedInCustomerPotential(codes), locatedThroughSavedLinks(codes)]).then((found) => found.flat())
      : Promise.resolve([] as Located[]),
  ]);
  // A record may itself stand on a pin. It is then the sheet's address speaking, not somebody who stood there, and it
  // must not outrank a real visit or be reported as one.
  const visited = withoutPins([...elsewhere, ...inCrm], stored.pins.values());
  const knownToPotential = withoutPins(inPotential, stored.pins.values());

  const unplaced: Array<{ codes: readonly PharmacyCodeOnFile[]; id: string }> = [];
  for (const pharmacy of pharmacies) {
    const ids = new Set(pharmacy.codes.map(codeId));
    const pointsIn = (located: readonly Located[]) => located.filter((row) => ids.has(codeId(row.code))).map((row) => row.point);
    const points = pointsIn(visited);
    const known = points.length > 0 ? points : pointsIn(knownToPotential);
    if (known.length === 0) {
      unplaced.push(pharmacy);
      continue;
    }
    const agreed = agreedLocation(known);
    if (agreed) found.set(pharmacy.id, agreed);
  }

  const livePointsOf = (pharmacy: { codes: readonly PharmacyCodeOnFile[] }) =>
    pharmacy.codes.flatMap((code) => shopPoints.get(sheetShopKey(code.distributor, code.key)) ?? []).filter((point) => isLiveShopPoint(point));
  // Two branches Google gave one spot: which of them stands there is unknown, so the spot places neither.
  const shared = await placesOfTwoShops(unplaced.flatMap(livePointsOf).map((point) => point.placeId));
  const shopPointsOf = (pharmacy: { codes: readonly PharmacyCodeOnFile[] }) => livePointsOf(pharmacy).filter((point) => !shared.has(point.placeId));
  // A shop Customer potential already placed costs no lookup.
  const wanted = unplaced
    .filter((pharmacy) => shopPointsOf(pharmacy).length === 0)
    .flatMap((pharmacy) => customersOf(pharmacy.codes.filter((code) => code.key)));
  const { asked, pins } = options.maxPinLookups > 0 && wanted.length > 0
    ? await loadDistributorAddressPins(wanted, { lookups: options.lookups, maxLookups: options.maxPinLookups })
    : { asked: 0, pins: stored.pins };
  for (const pharmacy of unplaced) {
    const points = customersOf(pharmacy.codes).flatMap((customer) => pins.get(customerKey(customer)) ?? stored.pins.get(customerKey(customer)) ?? []).map(fromPin);
    const agreed = agreedLocation(points.length > 0 ? points : shopPointsOf(pharmacy).map(fromShopPoint));
    if (agreed) found.set(pharmacy.id, agreed);
  }
  return { asked, found };
}
