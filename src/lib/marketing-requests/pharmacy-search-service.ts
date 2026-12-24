/**
 * Customer Validation: any pharmacy by its name or its code.
 *
 * Owner, 24 Dec 2026: "also make him able to search by name or code of the pharmacy and if the location of the ph is
 * here and the code then its validated no need to validate it again".
 *
 * Read from the Marketing pharmacies he may attach, the pharmacy lists of the area he chose, whatever the line, and the
 * distributors' own sheets, the area's first (`phx_search_area_pharmacies`). Each answer carries the save's own standing
 * (`withSaveStandings`), measured from the doctor when one is picked: 🔴 a pharmacy on file is judged here too, because
 * the form knows its name and codes but not where it stands.
 *
 * The books searched are the ones a doctor's pharmacies are sold through: never El Qema, which every sales read masks,
 * and never EPDA-Pharmacies, whose codes repeat across bricks (`shop-books.ts`). A wholesaler is never an answer.
 *
 * It only READS, inside the area he may choose.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { crmCopiedPlace } from "@/lib/marketing-requests/crm-doctor-pick";
import { loadChosenAreaSeats, loadPickedDoctorPlaces, pharmacySeatIdsOfArea } from "@/lib/marketing-requests/crm-doctor-pick-service";
import {
  type NearbyPharmacy,
  type NearbyPoint,
  oneRowACode,
  pharmacyAnswersSearch,
  PHARMACY_SEARCH_MIN,
  type PharmacySearchPayload,
} from "@/lib/marketing-requests/nearby-pharmacies";
import { loadPharmaciesOnFile, withSaveStandings } from "@/lib/marketing-requests/nearby-pharmacies-service";
import { codeLinesOf, oneOfEachCode } from "@/lib/marketing-requests/potential-pharmacies-service";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { selectByIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isEveryLinesBook, isShopBook, shopBookOf, type ShopBook } from "@/lib/venues/shop-books";
import { shopDisplayName } from "@/lib/venues/distributor-shop-location";
import { readSheetShopPoints, sheetShopKey } from "@/lib/venues/distributor-shop-points";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

type Row = Record<string, unknown>;

/** The sheets searched: each company's list of pharmacies, its tender, hospital and bulk copies left out. */
export const SEARCHED_SHEETS = ["IS", "IS-S", "IS-L", "PS", "RM", "SF", "EG", "EP", "MC"] as const;

/** How many answers one search brings: past this he writes more of the name. */
export const PHARMACY_SEARCH_LIMIT = 40;

export type SheetHit = { address: string | null; book: ShopBook; code: string; name: string; placeId: string | null };

/**
 * One row a shop: a code printed in two copies of one book, and a shop two distributors sell to, standing on one
 * Google listing. Two codes of ONE book on one listing stay two rows: they may be two branches, and he can tell.
 */
export function shopsOfHits(hits: readonly SheetHit[]): SheetHit[][] {
  const byCode = [...new Map(hits.map((hit) => [sheetShopKey(hit.book, hit.code), hit])).values()];
  const shops: SheetHit[][] = [];
  for (const hit of byCode) {
    const same = hit.placeId ? shops.find((shop) => shop[0].placeId === hit.placeId && shop.every((other) => other.book !== hit.book)) : undefined;
    if (same) same.push(hit);
    else shops.push([hit]);
  }
  return shops;
}

async function onTheSheets(query: string, seat: OrgSeat): Promise<{ hasMore: boolean; pharmacies: NearbyPharmacy[] }> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_search_area_pharmacies", {
    p_area_code: seat.areaCode ?? null,
    p_distributor_codes: [...SEARCHED_SHEETS],
    p_limit: PHARMACY_SEARCH_LIMIT * 2,
    p_query: query,
    p_region_code: seat.regionCode ?? null,
  });
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const hits = rows.flatMap((row) => {
    const book = shopBookOf(String(row.distributor_code ?? ""));
    const code = textOrNull(row.customer_code);
    const name = shopDisplayName(String(row.customer_name ?? ""));
    if (!book || !code || !name || isCertainWholesalerVenue(name)) return [];
    const address = textOrNull(row.address);
    return [{ address: address === name ? null : address, book, code, name, placeId: null }];
  });
  const points = await readSheetShopPoints(hits.flatMap((hit) => (isEveryLinesBook(hit.book) ? [{ distributor: hit.book, key: pharmacyCodeKey(hit.code) }] : [])));
  const shops = shopsOfHits(hits.map((hit) => ({ ...hit, placeId: points.get(sheetShopKey(hit.book, hit.code))?.placeId || null })));
  return {
    hasMore: rows.length >= PHARMACY_SEARCH_LIMIT * 2,
    pharmacies: shops.map((shop): NearbyPharmacy => ({
      address: shop.find((hit) => hit.address)?.address ?? null,
      codes: oneOfEachCode(shop.flatMap((hit) => codeLinesOf(hit.book, hit.code))),
      id: shop.map((hit) => sheetShopKey(hit.book, hit.code)).join("+"),
      metres: null,
      name: shop[0].name,
      place: null,
      source: "distributor_sheet",
      standing: "Needs its location",
      validated: false,
    })),
  };
}

async function onTheRepsLists(query: string, seats: readonly OrgSeat[]): Promise<NearbyPharmacy[]> {
  const seatIds = await pharmacySeatIdsOfArea(seats);
  const customers = await selectByIds<Row>("phoenix_crm_customers", "id, seat_id, name, status, pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_address", "seat_id", seatIds, (query) =>
    query.eq("list_type", "Pharmacy").eq("is_test", false).in("status", ["active", "pending"]));
  const [typed, matched] = await Promise.all([
    selectByIds<Row>("phoenix_crm_pharmacy_codes", "id, crm_customer_id, distributor, code", "crm_customer_id", customers.map((row) => String(row.id))),
    selectByIds<Row>("phoenix_crm_pharmacy_distributor_links", "id, crm_customer_id, distributor_code, customer_code", "crm_customer_id", customers.map((row) => String(row.id)), (query) => query.eq("active", true)),
  ]);
  const found = customers.flatMap((row) => {
    const name = textOrNull(row.name);
    if (!name || isCertainWholesalerVenue(name)) return [];
    const own = typed.filter((entry) => entry.crm_customer_id === row.id)
      .flatMap((entry) => codeLinesOf(isShopBook(String(entry.distributor)) ? entry.distributor as ShopBook : null, textOrNull(entry.code)));
    const saved = matched.filter((entry) => entry.crm_customer_id === row.id)
      .flatMap((entry) => codeLinesOf(shopBookOf(String(entry.distributor_code ?? "")), textOrNull(entry.customer_code)))
      // What a person typed answers for its distributor.
      .filter((line) => !own.some((held) => held.distributorId === line.distributorId));
    const codes = oneOfEachCode([...own, ...saved]);
    return pharmacyAnswersSearch({ codes: codes.map((line) => line.code), name }, query) ? [{ codes, name, row }] : [];
  });
  const places = await selectByIds<Row>("phoenix_crm_places", "id, customer_id, lat, lon, address, captured_at", "customer_id", found.map((hit) => String(hit.row.id)), (query) =>
    query.eq("is_test", false).eq("status", "active").is("retired_at", null));
  return found.map(({ codes, name, row }): NearbyPharmacy => {
    const place = crmCopiedPlace({
      kind: "pharmacy",
      pin: { address: row.pharmacy_pin_address, lat: row.pharmacy_pin_lat, lon: row.pharmacy_pin_lon },
      places: places.filter((entry) => entry.customer_id === row.id).map((entry) => ({ address: entry.address, capturedAt: entry.captured_at, lat: entry.lat, lon: entry.lon })),
      status: row.status,
    });
    return {
      address: place?.address ?? null,
      codes,
      id: String(row.id),
      metres: null,
      name,
      place,
      source: "phoenix_crm",
      standing: codes.length > 0 ? "Needs its location" : "Needs its distributor code",
      validated: false,
    };
  });
}

/** GET: the pharmacies a typed name or code finds. Throws when the area or the doctor is not his to choose. */
export async function searchPharmacies(
  access: AccessContext,
  input: { areaSeatId: unknown; crmCustomerId: unknown; query: unknown },
): Promise<PharmacySearchPayload> {
  const seats = await loadChosenAreaSeats(access, input.areaSeatId);
  const doctorPlaces: NearbyPoint[] = textOrNull(input.crmCustomerId) ? (await loadPickedDoctorPlaces(access, input)).places : [];
  const query = (textOrNull(input.query) ?? "").slice(0, 80);
  if (query.length < PHARMACY_SEARCH_MIN) return { hasMore: false, pharmacies: [] };
  const chosen = seats.find((seat) => seat.seatId === textOrNull(input.areaSeatId)) ?? seats[0];
  const [onFile, lists, sheets] = await Promise.all([loadPharmaciesOnFile(access), onTheRepsLists(query, seats), onTheSheets(query, chosen)]);
  const filed = onFile.pharmacies
    .filter((row) => pharmacyAnswersSearch({ codes: row.codes.map((line) => line.code), name: row.name }, query))
    .sort((left, right) => Number(right.validated) - Number(left.validated) || left.name.localeCompare(right.name));
  // A shop on a rep's list and on a sheet under one code is one answer: the list's, which carries its own place.
  const shops = onFile.asRecords([...filed, ...oneRowACode([...lists, ...sheets.pharmacies])]);
  return {
    hasMore: sheets.hasMore || shops.length > PHARMACY_SEARCH_LIMIT,
    pharmacies: await withSaveStandings(shops.slice(0, PHARMACY_SEARCH_LIMIT), doctorPlaces, onFile),
  };
}
