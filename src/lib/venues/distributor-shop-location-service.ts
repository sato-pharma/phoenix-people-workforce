/**
 * The server half of a distributor shop placed from its sheet address: the rule, its measured accuracy and the
 * owner's words are in `distributor-shop-location.ts`.
 *
 * One shop is asked of Google ONCE and the answer is kept in `distributor_shop_locations`, a "no" included; it
 * is asked again only when the sheet's name, address or brick changes. The shops answered "no" before the
 * question named the governorate (17 Dec 2026) are asked once more, in a later month and after every shop never
 * asked (`phx_distributor_shops_to_locate`). A lookup that FAILED is kept nowhere. The month's lookups are
 * counted from the table itself, so the first run, the hourly job and a run by hand share one free allowance
 * (`SHOP_LOOKUPS_A_MONTH`).
 */

import { districtAt } from "@/lib/geo/egypt-districts";
import { googleLocateEgyptianPlace, googlePlaceListing, googlePlaceLocation, type GooglePointAnswer } from "@/lib/google-maps/server";
import { governorateArForPlace } from "@/lib/hiring-pack/national-id";
import { logError } from "@/lib/observability/log";
import { pharmacyCodeKey, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { todayInCairo } from "@/lib/date-only";
import { quotedInList } from "@/lib/supabase/search-filter";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { SheetPharmacy } from "@/lib/venues/distributor-address-pin";
import {
  SHOP_LOOKUPS_A_MONTH,
  SHOP_POINT_MAX_DAYS,
  SHOP_POINT_REFRESH_DAYS,
  shopAddressQuery,
  verdictFromTheAddress,
  verdictFromTheListing,
  verdictFromTheSheet,
  VERDICTS_WITHOUT_A_LOOKUP,
  type ShopAddressAnswer,
  type ShopListingAnswer,
  type ShopLocationDecision,
  type ShopLocationVerdict,
} from "@/lib/venues/distributor-shop-location";

type Row = Record<string, unknown>;

const TABLE = "distributor_shop_locations";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Months of buying that make a customer worth asking about: the three whole ones before this. */
const BUYING_MONTHS = 3;
/** Google refusing this many in a row is an outage or a spent quota, not bad luck: the run stops. */
const FAILURES_IN_A_ROW = 5;

/** Google's answers, so a test can stand in for them. */
export type ShopLookups = {
  address: (query: string) => Promise<ShopAddressAnswer>;
  listing: (placeId: string) => Promise<ShopListingAnswer>;
  place: (placeId: string) => Promise<GooglePointAnswer>;
};

export const googleShopLookups: ShopLookups = { address: googleLocateEgyptianPlace, listing: googlePlaceListing, place: googlePlaceLocation };

type ShopToAsk = { book: PharmacyCodeDistributor; codeKey: string; sheet: SheetPharmacy };

/** "2026-11", "2026-10", "2026-09" on any day of December 2026. */
export function buyingMonths(now: Date = new Date()): string[] {
  const [year, month] = todayInCairo(now).split("-").map(Number);
  return Array.from({ length: BUYING_MONTHS }, (_, index) => new Date(Date.UTC(year, month - 2 - index, 1)).toISOString().slice(0, 7));
}

/** The instant this Cairo month began, read at UTC+2: in summer time it opens an hour into the month, far inside the allowance. */
function cairoMonthStart(now: Date): string {
  const [year, month] = todayInCairo(now).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1, -2)).toISOString();
}

/** How many more shops may be asked of Google before this Cairo month ends. */
export async function shopLookupsLeft(now: Date = new Date()): Promise<number> {
  const used = await getSupabaseAdmin()
    .from(TABLE)
    .select("code_key", { count: "exact", head: true })
    .gte("looked_up_at", cairoMonthStart(now))
    .not("verdict", "in", `(${quotedInList(VERDICTS_WITHOUT_A_LOOKUP)})`);
  if (used.error) throw used.error;
  return Math.max(0, SHOP_LOOKUPS_A_MONTH - (used.count ?? 0));
}

async function listShopsToAsk(limit: number, now: Date): Promise<ShopToAsk[]> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_distributor_shops_to_locate", { p_limit: limit, p_periods: buyingMonths(now) });
  if (error) throw error;
  return ((data ?? []) as Row[]).map((row) => ({
    book: String(row.book) as PharmacyCodeDistributor,
    codeKey: String(row.code_key),
    sheet: {
      address: String(row.address),
      brickCentre: { latitude: Number(row.brick_latitude), longitude: Number(row.brick_longitude) },
      brickId: String(row.brick_id),
      brickName: String(row.brick_name),
      customerCode: String(row.customer_code),
      distributorCode: String(row.distributor_code),
      name: String(row.customer_name),
    },
  }));
}

/** The governorate the shop's brick stands in, in Arabic: read off the official map at the brick's own centre. */
function governorateOfBrick(sheet: SheetPharmacy): string | null {
  return governorateArForPlace(districtAt(sheet.brickCentre.latitude, sheet.brickCentre.longitude)?.governorate);
}

/** The verdict on one shop; null when Google could not be asked, and then nothing is kept. */
async function decide(sheet: SheetPharmacy, lookups: ShopLookups): Promise<ShopLocationDecision | null> {
  const unasked = verdictFromTheSheet(sheet);
  if (unasked) return { verdict: unasked };
  const address = await lookups.address(shopAddressQuery(sheet, governorateOfBrick(sheet)));
  if (address.status === "failed") return null;
  const early = verdictFromTheAddress(sheet, address);
  if (early || address.status !== "found") return { verdict: early ?? "address_not_found" };
  const listing = await lookups.listing(address.placeId);
  return listing.status === "failed" ? null : verdictFromTheListing(sheet, address.placeId, listing);
}

async function keep(shop: ShopToAsk, decision: ShopLocationDecision): Promise<void> {
  const now = new Date().toISOString();
  const point = decision.verdict === "located" ? decision : null;
  const { error } = await getSupabaseAdmin().from(TABLE).upsert(
    {
      book: shop.book,
      brick_id: shop.sheet.brickId,
      code_key: shop.codeKey,
      customer_code: shop.sheet.customerCode,
      distributor_code: shop.sheet.distributorCode,
      google_place_id: point?.placeId ?? null,
      latitude: point?.latitude ?? null,
      located_at: point ? now : null,
      longitude: point?.longitude ?? null,
      looked_up_at: now,
      sheet_address: shop.sheet.address,
      sheet_name: shop.sheet.name,
      verdict: decision.verdict,
    },
    { onConflict: "book,code_key" },
  );
  if (error) throw error;
}

export type LocateResult = { asked: number; failed: number; leftThisMonth: number; verdicts: Partial<Record<ShopLocationVerdict, number>> };

/**
 * Asks about the next `limit` shops, the most useful first, inside the month's allowance and the time given.
 * A shop the sheet itself settles is kept without a lookup and is not counted against either.
 */
export async function locateDistributorShops(options: { limit: number; lookups?: ShopLookups; now?: Date; parallel?: number; timeBudgetMs?: number }): Promise<LocateResult> {
  const now = options.now ?? new Date();
  const lookups = options.lookups ?? googleShopLookups;
  const started = Date.now();
  const left = await shopLookupsLeft(now);
  const take = Math.min(options.limit, left);
  const result: LocateResult = { asked: 0, failed: 0, leftThisMonth: left, verdicts: {} };
  if (take <= 0) return result;
  const shops = await listShopsToAsk(take, now);
  let next = 0;
  let failuresInARow = 0;
  const worker = async () => {
    while (next < shops.length && failuresInARow < FAILURES_IN_A_ROW && (options.timeBudgetMs === undefined || Date.now() - started < options.timeBudgetMs)) {
      const shop = shops[next++];
      const decision = await decide(shop.sheet, lookups);
      if (!decision) {
        result.failed += 1;
        failuresInARow += 1;
        continue;
      }
      failuresInARow = 0;
      await keep(shop, decision);
      result.verdicts[decision.verdict] = (result.verdicts[decision.verdict] ?? 0) + 1;
      if (!VERDICTS_WITHOUT_A_LOOKUP.includes(decision.verdict)) result.asked += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.parallel ?? 1) }, worker));
  result.leftThisMonth = Math.max(0, left - result.asked);
  return result;
}

/**
 * Reads the points about to be 30 days old again, oldest first. A listing Google no longer holds takes its row
 * with it, so the shop is asked about afresh; a lookup that failed leaves the row for the next hour.
 */
export async function refreshDistributorShopLocations(options: { limit: number; lookups?: ShopLookups; now?: Date }): Promise<{ gone: number; refreshed: number }> {
  const lookups = options.lookups ?? googleShopLookups;
  const now = options.now ?? new Date();
  const supabase = getSupabaseAdmin();
  const before = new Date(now.getTime() - SHOP_POINT_REFRESH_DAYS * DAY_MS).toISOString();
  const due = await supabase.from(TABLE).select("book, code_key, google_place_id").eq("verdict", "located").lt("located_at", before).order("located_at", { ascending: true }).limit(options.limit);
  if (due.error) throw due.error;
  const result = { gone: 0, refreshed: 0 };
  for (const row of (due.data ?? []) as Row[]) {
    const answer = await lookups.place(String(row.google_place_id));
    if (answer.status === "failed") continue;
    const write = answer.status === "found"
      ? await supabase.from(TABLE).update({ latitude: answer.lat, located_at: now.toISOString(), longitude: answer.lng }).eq("book", String(row.book)).eq("code_key", String(row.code_key))
      : await supabase.from(TABLE).delete().eq("book", String(row.book)).eq("code_key", String(row.code_key));
    if (write.error) {
      logError("A distributor shop's point could not be kept", { context: { book: row.book, code: row.code_key }, error: write.error, labels: { event: "distributor_shop_location_refresh_failed" } });
      continue;
    }
    if (answer.status === "found") result.refreshed += 1;
    else result.gone += 1;
  }
  return result;
}

/** One located row of a distributor's book. The same shop may stand in both books, under one place id. */
export type LocatedShop = {
  address: string;
  book: PharmacyCodeDistributor;
  code: string;
  latitude: number;
  longitude: number;
  name: string;
  placeId: string;
};

/** The located shops inside a box about 3 km across, so the read is not paged. A point past Google's 30 days is left out. */
export async function readDistributorShopsInBox(box: { minLat: number; maxLat: number; minLon: number; maxLon: number }, now: Date = new Date()): Promise<LocatedShop[]> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("book, customer_code, sheet_name, sheet_address, google_place_id, latitude, longitude")
    .eq("verdict", "located")
    .gte("located_at", new Date(now.getTime() - SHOP_POINT_MAX_DAYS * DAY_MS).toISOString())
    .gte("latitude", box.minLat)
    .lte("latitude", box.maxLat)
    .gte("longitude", box.minLon)
    .lte("longitude", box.maxLon)
    .order("book")
    .order("code_key");
  if (error) throw error;
  return ((data ?? []) as Row[]).map((row) => ({
    address: String(row.sheet_address),
    book: String(row.book) as PharmacyCodeDistributor,
    code: pharmacyCodeKey(String(row.customer_code)).toUpperCase(),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    name: String(row.sheet_name),
    placeId: String(row.google_place_id),
  }));
}
