/**
 * The server half of a pharmacy pinned from its distributor sheet address: the rule, its measured accuracy
 * and the owner's words are in `distributor-address-pin.ts`.
 *
 * One customer is asked of Google ONCE and the answer is kept in `distributor_address_pins`, a "no"
 * included; it is asked again only when the sheet's own name or address changes, or the customer is moved to
 * another town. A lookup that FAILED is kept nowhere. Every caller states how many lookups it may spend,
 * because the same monthly allowance serves Phoenix CRM's place check.
 */

import { logError } from "@/lib/observability/log";
import { googleLocateEgyptianAddress, googlePlaceLocation, googlePlacesSearchAround, type GooglePointAnswer } from "@/lib/google-maps/server";
import { pharmacySearchText } from "@/lib/sales/territory/pharmacy-directions";
import { MATCH_MAX_LISTINGS, MATCH_SEARCH_RADIUS_METERS, type PlaceListing } from "@/lib/sales/territory/pharmacy-place-match";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  decideAddressPin,
  PIN_REFRESH_DAYS,
  pinAnswersSheet,
  sheetAddressQuery,
  sheetRowCanBePinned,
  type SheetPharmacy,
} from "@/lib/venues/distributor-address-pin";

type Row = Record<string, unknown>;

/** A distributor customer, as its code is written on a venue ("1513103") or in the sheet ("0001513103"). */
export type DistributorCustomer = { customerCode: string; distributorCode: string };
export type AddressPin = { address: string; latitude: number; locatedAt: string; longitude: number };

/** Google's answers, so a test can stand in for them. */
export type PinLookups = {
  address: (query: string) => Promise<GooglePointAnswer>;
  listings: (sheet: SheetPharmacy) => Promise<readonly PlaceListing[] | null>;
  place: (placeId: string) => Promise<GooglePointAnswer>;
};

const LISTINGS_TIMEOUT_MS = 6_000;

export const googlePinLookups: PinLookups = {
  address: googleLocateEgyptianAddress,
  listings: async (sheet) => {
    const query = pharmacySearchText(sheet.name, sheet.brickName);
    // Too little of a name to search for is an answer, not a failure: there is nothing to look for.
    if (!query) return [];
    return googlePlacesSearchAround(query, { lat: sheet.brickCentre.latitude, lng: sheet.brickCentre.longitude }, {
      maxResultCount: MATCH_MAX_LISTINGS,
      radiusMeters: MATCH_SEARCH_RADIUS_METERS,
      timeoutMs: LISTINGS_TIMEOUT_MS,
    });
  },
  place: googlePlaceLocation,
};

export const customerKey = (customer: DistributorCustomer): string =>
  `${customer.distributorCode.trim().toUpperCase()}|${customer.customerCode.trim().replace(/^0+/, "")}`;

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

async function readIn(table: string, columns: string, column: string, values: readonly string[]): Promise<Row[]> {
  const wanted = [...new Set(values.filter(Boolean))];
  const parts = Array.from({ length: Math.ceil(wanted.length / 100) }, (_, index) => wanted.slice(index * 100, index * 100 + 100));
  const reads = await mapWithConcurrency(parts, 4, async (part) => {
    const read = await getSupabaseAdmin().from(table).select(columns).in(column, part);
    if (read.error) throw read.error;
    return (read.data ?? []) as unknown as Row[];
  });
  return reads.flat();
}

/**
 * Each customer's own sheet row, keyed by {@link customerKey}. A code the sheet holds twice, with and
 * without its leading zeros, in two different bricks is nobody's address and is left out.
 */
async function loadSheetPharmacies(customers: readonly DistributorCustomer[]): Promise<Map<string, SheetPharmacy>> {
  const wanted = new Set(customers.map(customerKey));
  const spellings = customers.flatMap(({ customerCode }) => {
    const bare = customerCode.trim().replace(/^0+/, "");
    return bare ? [customerCode.trim(), bare, bare.padStart(10, "0")] : [];
  });
  const rows = (await readIn("source_of_sales_customer_map", "distributor_code, customer_code, customer_name, address, brick_id, active", "customer_code", spellings))
    .map((row) => ({
      active: row.active !== false,
      address: text(row.address),
      brickId: text(row.brick_id),
      customerCode: String(row.customer_code ?? "").trim(),
      distributorCode: String(row.distributor_code ?? "").trim(),
      name: text(row.customer_name),
    }))
    .filter((row) => row.active && wanted.has(customerKey(row)));
  const brickIds = rows.flatMap((row) => (row.brickId ? [row.brickId] : []));
  const [bricks, centres] = await Promise.all([
    readIn("source_of_sales_bricks", "brick_id, brick_name", "brick_id", brickIds),
    readIn("geo_locations", "source_key, source_type, latitude, longitude, geocode_status", "source_key", brickIds),
  ]);
  const brickNames = new Map(bricks.map((row) => [String(row.brick_id), text(row.brick_name)]));
  const brickCentres = new Map(
    centres
      .filter((row) => row.source_type === "brick_centroid" && row.geocode_status === "success" && row.latitude !== null && row.longitude !== null)
      .map((row) => [String(row.source_key), { latitude: Number(row.latitude), longitude: Number(row.longitude) }]),
  );
  const out = new Map<string, SheetPharmacy>();
  for (const key of wanted) {
    const own = rows.filter((row) => customerKey(row) === key);
    if (new Set(own.map((row) => row.brickId)).size !== 1) continue;
    const row = own.find((candidate) => sheetRowCanBePinned(candidate));
    const brickName = row?.brickId ? brickNames.get(row.brickId) : null;
    const brickCentre = row?.brickId ? brickCentres.get(row.brickId) : null;
    if (!row?.brickId || !row.name || !row.address || !brickName || !brickCentre) continue;
    out.set(key, { address: row.address, brickCentre, brickId: row.brickId, brickName, customerCode: row.customerCode, distributorCode: row.distributorCode, name: row.name });
  }
  return out;
}

const PIN_COLUMNS =
  "distributor_code, customer_code, verdict, sheet_name, sheet_address, brick_id, google_place_id, latitude, longitude, located_at";

async function readStoredPins(sheets: readonly SheetPharmacy[]): Promise<Map<string, Row>> {
  const rows = await readIn("distributor_address_pins", PIN_COLUMNS, "customer_code", sheets.map((sheet) => sheet.customerCode));
  return new Map(rows.map((row) => [`${String(row.distributor_code)}|${String(row.customer_code)}`, row]));
}

const storedKey = (sheet: SheetPharmacy) => `${sheet.distributorCode}|${sheet.customerCode}`;

/** Asks Google and keeps the answer. Null when it could not be asked; nothing is written then. */
async function askAndStore(sheet: SheetPharmacy, lookups: PinLookups): Promise<Row | null> {
  const [listings, located] = await Promise.all([lookups.listings(sheet), lookups.address(sheetAddressQuery(sheet))]);
  if (located.status === "failed") return null;
  const decision = decideAddressPin({ addressPoint: located.status === "found" ? located : null, listings, sheet });
  if (!decision) return null;
  const now = new Date().toISOString();
  const pinned = decision.verdict === "pinned" ? decision : null;
  const row: Row = {
    brick_id: sheet.brickId,
    customer_code: sheet.customerCode,
    distributor_code: sheet.distributorCode,
    google_place_id: pinned?.placeId ?? null,
    latitude: pinned?.latitude ?? null,
    located_at: pinned ? now : null,
    longitude: pinned?.longitude ?? null,
    looked_up_at: now,
    sheet_address: sheet.address,
    sheet_name: sheet.name,
    verdict: decision.verdict,
  };
  const write = await getSupabaseAdmin().from("distributor_address_pins").upsert(row, { onConflict: "distributor_code,customer_code" });
  if (write.error) throw write.error;
  return row;
}

/**
 * The trusted points of these customers, keyed by {@link customerKey}. A customer nobody asked about yet
 * costs one lookup while `maxLookups` lasts; whoever is left waits for the next run. `asked` counts them,
 * so a caller with several batches keeps one budget.
 */
export async function loadDistributorAddressPins(
  customers: readonly DistributorCustomer[],
  options: { lookups?: PinLookups; maxLookups: number },
): Promise<{ asked: number; pins: Map<string, AddressPin> }> {
  const pins = new Map<string, AddressPin>();
  if (customers.length === 0) return { asked: 0, pins };
  const sheets = await loadSheetPharmacies(customers);
  const stored = await readStoredPins([...sheets.values()]);
  let asked = 0;
  for (const [key, sheet] of sheets) {
    let row: Row | null = stored.get(storedKey(sheet)) ?? null;
    if (!pinAnswersSheet(row as never, sheet)) {
      row = null;
      if (asked < options.maxLookups) {
        asked += 1;
        row = await askAndStore(sheet, options.lookups ?? googlePinLookups);
      }
    }
    if (row?.verdict !== "pinned") continue;
    pins.set(key, { address: sheet.address, latitude: Number(row.latitude), locatedAt: String(row.located_at), longitude: Number(row.longitude) });
  }
  return { asked, pins };
}

/** Where the copies of a sheet's point go: its fresh reading, or the place a person stood at, which says whose it is. */
export type NextSheetPoint = { latitude: number; locatedAt: string; longitude: number; source?: "direct_orders" | "distributor_address" | "marketing" | "phoenix_crm" };

/**
 * The two places a sheet's point is copied to: a Direct Orders venue's record, and a Marketing pharmacy with no
 * photo. A pin's copies and a Customer potential shop's (`refreshDistributorShopLocations`) alike. A place the desk
 * itself holds stands on its own claim, so a venue's record of it is emptied, never labelled somebody else's.
 */
export async function moveSheetPointCopies(old: { latitude: number; longitude: number }, next: NextSheetPoint | null): Promise<void> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  const venues = await supabase
    .from("direct_order_pharmacies")
    .update(next && next.source !== "direct_orders"
      ? { record_latitude: next.latitude, record_located_at: next.locatedAt, record_longitude: next.longitude, ...(next.source ? { record_location_source: next.source } : {}) }
      : { record_address: null, record_latitude: null, record_located_at: null, record_location_source: null, record_longitude: null })
    .eq("record_location_source", "distributor_address")
    .eq("record_latitude", old.latitude)
    .eq("record_longitude", old.longitude);
  if (venues.error) throw venues.error;
  const marketing = await supabase
    .from("marketing_pharmacies")
    .update({ captured_latitude: next?.latitude ?? null, captured_longitude: next?.longitude ?? null, updated_at: now })
    .neq("evidence_status", "complete")
    .eq("captured_latitude", old.latitude)
    .eq("captured_longitude", old.longitude);
  if (marketing.error) throw marketing.error;
}

/**
 * Reads the points that are about to be 30 days old again, oldest first, and moves their copies with them.
 * A listing Google no longer holds is asked for afresh; when nothing answers, the point and its copies go,
 * and nobody's validation is touched.
 */
export async function refreshDistributorAddressPins(options: { limit: number; lookups?: PinLookups }): Promise<{ gone: number; refreshed: number }> {
  const lookups = options.lookups ?? googlePinLookups;
  const supabase = getSupabaseAdmin();
  const before = new Date(Date.now() - PIN_REFRESH_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const due = await supabase.from("distributor_address_pins").select(PIN_COLUMNS).eq("verdict", "pinned").lt("located_at", before)
    .order("located_at", { ascending: true }).limit(options.limit);
  if (due.error) throw due.error;
  const result = { gone: 0, refreshed: 0 };
  for (const pin of (due.data ?? []) as Row[]) {
    const customer = { customerCode: String(pin.customer_code), distributorCode: String(pin.distributor_code) };
    const old = { latitude: Number(pin.latitude), longitude: Number(pin.longitude) };
    try {
      const answer = await lookups.place(String(pin.google_place_id));
      if (answer.status === "failed") continue;
      if (answer.status === "found") {
        const locatedAt = new Date().toISOString();
        // The copies first: a pin still holding the old point is found again next hour, its copies with it.
        await moveSheetPointCopies(old, { latitude: answer.lat, locatedAt, longitude: answer.lng });
        const write = await supabase.from("distributor_address_pins").update({ latitude: answer.lat, located_at: locatedAt, longitude: answer.lng })
          .eq("distributor_code", customer.distributorCode).eq("customer_code", customer.customerCode);
        if (write.error) throw write.error;
        result.refreshed += 1;
        continue;
      }
      const sheet = [...(await loadSheetPharmacies([customer])).values()][0] ?? null;
      const fresh = sheet ? await askAndStore(sheet, lookups) : null;
      if (sheet && !fresh) continue;
      const next = fresh?.verdict === "pinned"
        ? { latitude: Number(fresh.latitude), locatedAt: String(fresh.located_at), longitude: Number(fresh.longitude) }
        : null;
      await moveSheetPointCopies(old, next);
      if (!sheet) {
        const removed = await supabase.from("distributor_address_pins").delete()
          .eq("distributor_code", customer.distributorCode).eq("customer_code", customer.customerCode);
        if (removed.error) throw removed.error;
      }
      if (next) result.refreshed += 1;
      else result.gone += 1;
    } catch (error) {
      logError("A pharmacy's sheet-address point could not be read again", {
        context: customer,
        error,
        labels: { event: "distributor_address_pin_refresh_failed" },
      });
    }
  }
  return result;
}
