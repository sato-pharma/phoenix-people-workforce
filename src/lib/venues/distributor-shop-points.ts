/**
 * The points Customer potential offers the distributors' shops at (`distributor_shop_locations`), read by code.
 *
 * Owner, 24 Dec 2026, of a pharmacy Customer potential recommends for a doctor: "if the location of the ph is here
 * and the code then its validated no need to validate it again". So Customer Validation takes this point for a
 * pharmacy nobody stood at, after every place a person gave (`pharmacy-location-on-file.ts`).
 *
 * 🔴 THE POINT IS GOOGLE'S, AND GOOGLE LETS AN APP KEEP ONE FOR 30 DAYS. A copy of it on a Marketing pharmacy or a
 * Direct Orders venue is therefore read again or removed together with it (`moveSheetPointCopies`, called by
 * `refreshDistributorShopLocations`), and it is never reported as a place somebody stood at.
 *
 * It only READS, and it stands alone so that both the location lookup and the shop service may import it.
 */

import { pharmacyCodeKey, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { eachBookIsOneShop, SHOP_POINT_MAX_DAYS } from "@/lib/venues/distributor-shop-location";
import { isShopBook } from "@/lib/venues/shop-books";

type Row = Record<string, unknown>;

export type SheetShopPoint = { address: string; latitude: number; locatedAt: string; longitude: number; placeId: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/** One shop of a book: "ibn_sina::12345", the code without its leading zeros. */
export const sheetShopKey = (book: string, code: string): string => `${book}::${pharmacyCodeKey(code)}`;

/** Whether a point may still be given to anybody: Google's 30 days are not over. */
export function isLiveShopPoint(point: Pick<SheetShopPoint, "locatedAt">, now: Date = new Date()): boolean {
  return now.getTime() - new Date(point.locatedAt).getTime() <= SHOP_POINT_MAX_DAYS * DAY_MS;
}

/**
 * The point of each of these codes that has one, whatever its age: a copy of an old point is still a copy, so whoever
 * tells copies from visits needs them all. Whoever GIVES a point asks `isLiveShopPoint` first.
 */
export async function readSheetShopPoints(
  codes: ReadonlyArray<{ distributor: PharmacyCodeDistributor; key: string }>,
): Promise<Map<string, SheetShopPoint>> {
  const found = new Map<string, SheetShopPoint>();
  const wanted = new Set(codes.filter((code) => code.key).map((code) => sheetShopKey(code.distributor, code.key)));
  const keys = [...new Set(codes.map((code) => pharmacyCodeKey(code.key)).filter(Boolean))];
  const parts = Array.from({ length: Math.ceil(keys.length / 100) }, (_, index) => keys.slice(index * 100, index * 100 + 100));
  const reads = await Promise.all(parts.map((part) =>
    getSupabaseAdmin()
      .from("distributor_shop_locations")
      .select("book, code_key, sheet_address, latitude, longitude, located_at, google_place_id")
      .in("code_key", part)
      .eq("verdict", "located")));
  for (const read of reads) {
    if (read.error) throw read.error;
    for (const row of (read.data ?? []) as Row[]) {
      const key = sheetShopKey(String(row.book), String(row.code_key));
      if (!wanted.has(key)) continue;
      found.set(key, {
        address: String(row.sheet_address ?? ""),
        latitude: Number(row.latitude),
        locatedAt: String(row.located_at),
        longitude: Number(row.longitude),
        placeId: String(row.google_place_id ?? ""),
      });
    }
  }
  return found;
}

/**
 * Of these Google places, the ones that hold two shops of one book: two branches Google gave one spot. Which of them
 * stands there is unknown, so Customer potential offers neither and nobody is placed by it.
 */
export async function placesOfTwoShops(placeIds: readonly string[]): Promise<Set<string>> {
  const wanted = [...new Set(placeIds.filter(Boolean))];
  const parts = Array.from({ length: Math.ceil(wanted.length / 100) }, (_, index) => wanted.slice(index * 100, index * 100 + 100));
  const reads = await Promise.all(parts.map((part) =>
    getSupabaseAdmin()
      .from("distributor_shop_locations")
      .select("book, code_key, sheet_name, sheet_address, google_place_id")
      .in("google_place_id", part)
      .eq("verdict", "located")));
  const byPlace = new Map<string, Array<Parameters<typeof eachBookIsOneShop>[0][number]>>();
  for (const read of reads) {
    if (read.error) throw read.error;
    for (const row of (read.data ?? []) as Row[]) {
      const book = String(row.book);
      const placeId = String(row.google_place_id);
      if (!isShopBook(book)) continue;
      const shop = { address: String(row.sheet_address ?? ""), book, code: String(row.code_key), name: String(row.sheet_name ?? "") };
      byPlace.set(placeId, [...(byPlace.get(placeId) ?? []), shop]);
    }
  }
  return new Set([...byPlace].filter(([, shops]) => !eachBookIsOneShop(shops)).map(([placeId]) => placeId));
}
