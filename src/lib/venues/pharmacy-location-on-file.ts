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
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  customerKey,
  loadDistributorAddressPins,
  type AddressPin,
  type DistributorCustomer,
  type PinLookups,
} from "@/lib/venues/distributor-address-pin-service";

type Row = Record<string, unknown>;

/** Two records of one code this far apart are not one shop, so neither location is taken. */
const ONE_SHOP_METRES = 1_000;

export type PharmacyLocationSource = "direct_orders" | "distributor_address" | "marketing" | "phoenix_crm";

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
  const rows: Row[] = [];
  for (const part of chunk(dedupeIds(ids), 100)) {
    const read = await getSupabaseAdmin().from(table).select(columns).in(column, part);
    if (read.error) throw read.error;
    rows.push(...((read.data ?? []) as unknown as Row[]));
  }
  return rows;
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

/** The validated Marketing pharmacies that hold one of these codes, with a location, whatever their photo. */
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
    "id, active, merged_into_pharmacy_id, validation_status, captured_latitude, captured_longitude, captured_address, captured_at",
    "id",
    codeRows.map((row) => String(row.pharmacy_id)),
  ))
    .filter((row) => row.active !== false && !row.merged_into_pharmacy_id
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

async function locatedInPhoenixCrm(codes: readonly PharmacyCodeOnFile[]): Promise<Located[]> {
  const crmCodes = await readIn("phoenix_crm_pharmacy_codes", "crm_customer_id, distributor, code_key", "code_key", codes.map((code) => code.key));
  const crmIds = dedupeIds(crmCodes.map((row) => textOrNull(row.crm_customer_id)));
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
    return crmCodes.filter((row) => row.crm_customer_id === customer.id).map((row) => ({
      code: { distributor: String(row.distributor) as PharmacyRecordDistributor, key: String(row.code_key) },
      point: { address: place.address, capturedAt, latitude: place.lat, longitude: place.lng, source: "phoenix_crm" as const },
    }));
  });
}

/** The places a person gave, without those that stand on a sheet-address pin: those are the sheet speaking again. */
function withoutPins(located: readonly Located[], pins: Iterable<AddressPin>): Located[] {
  const pinned = [...pins];
  return located.filter(({ point }) => !pinned.some((pin) => pin.latitude === point.latitude && pin.longitude === point.longitude));
}

/**
 * Which of these codes a PERSON already placed: on a Direct Orders venue, a validated Marketing pharmacy or a
 * rep's Phoenix CRM pharmacy. Asks Google nothing. A list that holds Google's point for a shop drops it for
 * these, because the place somebody stood at is already known and may be another one.
 */
export async function codesPlacedByAPerson(codes: readonly PharmacyCodeOnFile[]): Promise<{ has(code: PharmacyCodeOnFile): boolean }> {
  const asked = codes.filter((code) => code.key);
  const placed = new Set<string>();
  if (asked.length > 0) {
    const [directOrders, marketing, crm, stored] = await Promise.all([
      locatedInDirectOrders(asked),
      locatedInMarketing(asked),
      locatedInPhoenixCrm(asked),
      loadDistributorAddressPins(customersOf(asked), { maxLookups: 0 }),
    ]);
    for (const row of withoutPins([...directOrders, ...marketing, ...crm], stored.pins.values())) placed.add(codeId(row.code));
  }
  return { has: (code) => placed.has(codeId(code)) };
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

/**
 * The location of each of these pharmacies, keyed by its own id; one nobody can place is left out.
 *
 * `except` names the records the asker reads itself, so its own row never answers it. A pharmacy nobody
 * knows may cost one Google lookup while `maxPinLookups` lasts; `asked` says how many were spent.
 */
export async function findPharmacyLocations(
  pharmacies: ReadonlyArray<{ codes: readonly PharmacyCodeOnFile[]; id: string }>,
  options: { except: "direct_orders" | "marketing"; lookups?: PinLookups; maxPinLookups: number },
): Promise<{ asked: number; found: Map<string, PharmacyLocationFound> }> {
  const found = new Map<string, PharmacyLocationFound>();
  const codes = [...new Map(pharmacies.flatMap((pharmacy) => pharmacy.codes).filter((code) => code.key).map((code) => [codeId(code), code])).values()];
  if (codes.length === 0) return { asked: 0, found };

  const [elsewhere, inCrm, stored] = await Promise.all([
    options.except === "marketing" ? locatedInDirectOrders(codes) : locatedInMarketing(codes),
    locatedInPhoenixCrm(codes),
    loadDistributorAddressPins(customersOf(codes), { maxLookups: 0 }),
  ]);
  // A Marketing pharmacy may itself stand on a pin. It is then the sheet's address speaking, not somebody
  // who stood there, and it must not outrank a real visit or be reported as one.
  const visited = withoutPins([...elsewhere, ...inCrm], stored.pins.values());

  const unplaced: Array<{ codes: readonly PharmacyCodeOnFile[]; id: string }> = [];
  for (const pharmacy of pharmacies) {
    const ids = new Set(pharmacy.codes.map(codeId));
    const points = visited.filter((row) => ids.has(codeId(row.code))).map((row) => row.point);
    if (points.length === 0) {
      unplaced.push(pharmacy);
      continue;
    }
    const agreed = agreedLocation(points);
    if (agreed) found.set(pharmacy.id, agreed);
  }

  const wanted = unplaced.flatMap((pharmacy) => customersOf(pharmacy.codes.filter((code) => code.key)));
  const { asked, pins } = options.maxPinLookups > 0 && wanted.length > 0
    ? await loadDistributorAddressPins(wanted, { lookups: options.lookups, maxLookups: options.maxPinLookups })
    : { asked: 0, pins: stored.pins };
  for (const pharmacy of unplaced) {
    const points = customersOf(pharmacy.codes).flatMap((customer) => pins.get(customerKey(customer)) ?? []).map(fromPin);
    const agreed = agreedLocation(points);
    if (agreed) found.set(pharmacy.id, agreed);
  }
  return { asked, found };
}
