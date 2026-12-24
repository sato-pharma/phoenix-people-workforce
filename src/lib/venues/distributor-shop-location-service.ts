/**
 * The server half of a distributor shop placed from its sheet row: the rule, its measured accuracy and the owner's
 * words are in `distributor-shop-location.ts`.
 *
 * Three steps, each with its own queue in the database, the best customers first:
 *   - `searchDistributorShops` asks the free id-only search about every shop once and keeps the place id in
 *     `distributor_shop_candidates`;
 *   - `checkSearchedPlaces` learns whose place each id is, once per PLACE and for every shop waiting on it, inside
 *     the month's free allowance, and keeps the answer in `distributor_shop_locations`, a "no" included;
 *   - `refreshDistributorShopLocations` reads a point again before Google's 30 days are up.
 * A question that FAILED is kept nowhere. A shop is asked about again only when its sheet name, address or brick
 * changes. Each free question is taken from the month's allowance BEFORE it is asked (`phx_take_free_google_lookup`),
 * so the hourly job and a run by hand can never pass it together.
 */

import { googlePharmacyIdSearch, googlePharmacySuggestions, googlePlaceListing, googlePlaceLocation, type GooglePointAnswer } from "@/lib/google-maps/server";
import { logError } from "@/lib/observability/log";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { todayInCairo } from "@/lib/date-only";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { SheetPharmacy } from "@/lib/venues/distributor-address-pin";
import { codesPlacedByAPerson, type PharmacyLocationFound } from "@/lib/venues/pharmacy-location-on-file";
import {
  FREE_LOOKUPS_A_MONTH,
  isEveryLinesBook,
  isShopBook,
  SHOP_POINT_MAX_DAYS,
  SHOP_POINT_REFRESH_DAYS,
  SHOP_SEARCH_KM,
  checkTurn,
  searchedFromItsTown,
  shopBareName,
  shopSearchWords,
  verdictFromSuggestions,
  verdictFromTheListing,
  verdictFromThePoint,
  verdictFromTheSheet,
  type FreeLookupKind,
  type ShopListingAnswer,
  type ShopLocationDecision,
  type ShopBook,
  type ShopLocationVerdict,
  type ShopSuggestion,
} from "@/lib/venues/distributor-shop-location";

type Row = Record<string, unknown>;

const TABLE = "distributor_shop_locations";
const CANDIDATES = "distributor_shop_candidates";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Months of buying that make a customer worth asking about: the three whole ones before this. */
const BUYING_MONTHS = 3;
/** Google refusing this many in a row is an outage or a spent quota, not bad luck: the run stops. */
const FAILURES_IN_A_ROW = 5;

/** Google's answers, so a test can stand in for them. Null and "failed" both mean Google could not be asked. */
export type ShopLookups = {
  listing: (placeId: string) => Promise<ShopListingAnswer>;
  point: (placeId: string) => Promise<GooglePointAnswer>;
  /** The free search; its `placeId` is empty when Google has no pharmacy to answer with. */
  search: (sheet: SheetPharmacy) => Promise<{ answers: number; placeId: string } | null>;
  suggestions: (sheet: SheetPharmacy) => Promise<ShopSuggestion[] | null>;
};

const brickPoint = (sheet: SheetPharmacy) => ({ lat: sheet.brickCentre.latitude, lng: sheet.brickCentre.longitude });

export const googleShopLookups: ShopLookups = {
  listing: googlePlaceListing,
  point: googlePlaceLocation,
  search: (sheet) => googlePharmacyIdSearch(shopSearchWords(sheet), brickPoint(sheet), SHOP_SEARCH_KM),
  suggestions: (sheet) => googlePharmacySuggestions(shopBareName(sheet), brickPoint(sheet), SHOP_SEARCH_KM),
};

type Shop = { book: ShopBook; codeKey: string; sheet: SheetPharmacy; turn: number };
type SearchedPlace = { placeId: string; shops: Shop[] };
/** How much one run may do. `parallel` questions at a time; nothing new is started after `timeBudgetMs`. */
type RunOptions = { limit: number; lookups?: ShopLookups; now?: Date; parallel?: number; timeBudgetMs?: number };

/** "2026-11", "2026-10", "2026-09" on any day of December 2026. */
export function buyingMonths(now: Date = new Date()): string[] {
  const [year, month] = todayInCairo(now).split("-").map(Number);
  return Array.from({ length: BUYING_MONTHS }, (_, index) => new Date(Date.UTC(year, month - 2 - index, 1)).toISOString().slice(0, 7));
}

function shopOfRow(row: Row): Shop {
  return {
    book: String(row.book) as ShopBook,
    codeKey: String(row.code_key),
    sheet: searchedFromItsTown({
      address: String(row.address),
      brickCentre: { latitude: Number(row.brick_latitude), longitude: Number(row.brick_longitude) },
      brickId: String(row.brick_id),
      brickName: String(row.brick_name),
      customerCode: String(row.customer_code),
      distributorCode: String(row.distributor_code),
      name: String(row.customer_name),
    }),
    turn: Number(row.turn),
  };
}

/** How many of each free question this Cairo month still allows. */
export async function freeLookupsLeft(now: Date = new Date()): Promise<Record<FreeLookupKind, number>> {
  const { data, error } = await getSupabaseAdmin().from("google_free_lookups").select("kind, used").eq("month", todayInCairo(now).slice(0, 7));
  if (error) throw error;
  const used = new Map(((data ?? []) as Row[]).map((row) => [String(row.kind), Number(row.used)]));
  const left = (kind: FreeLookupKind) => Math.max(0, FREE_LOOKUPS_A_MONTH[kind] - (used.get(kind) ?? 0));
  return { listing: left("listing"), point: left("point"), suggestion: left("suggestion") };
}

/** Takes one free question, or false when the month's are spent. Asked before Google is, never after. */
async function takeFree(kind: FreeLookupKind, now: Date): Promise<boolean> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_take_free_google_lookup", { p_cap: FREE_LOOKUPS_A_MONTH[kind], p_kind: kind, p_month: todayInCairo(now).slice(0, 7) });
  if (error) throw error;
  return data === true;
}

/**
 * Works through a list, several at a time. `work` answers false when Google could not be asked: five of those in a
 * row are an outage or a refused key, and the run stops. What failed stays in its queue.
 */
async function eachOne<T>(items: readonly T[], options: RunOptions, work: (item: T) => Promise<boolean>): Promise<{ failed: number }> {
  const started = Date.now();
  let failed = 0;
  let failuresInARow = 0;
  let next = 0;
  const worker = async () => {
    while (next < items.length && failuresInARow < FAILURES_IN_A_ROW && (options.timeBudgetMs === undefined || Date.now() - started < options.timeBudgetMs)) {
      const answered = await work(items[next++]).catch((error: unknown) => {
        // One dropped connection costs one shop its turn, never the run.
        logError("A distributor shop could not be worked on", { error, labels: { event: "distributor_shop_step_failed" } });
        return false;
      });
      failuresInARow = answered ? 0 : failuresInARow + 1;
      if (!answered) failed += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.parallel ?? 1) }, worker));
  return { failed };
}

/** Asks the free search about the next shops nobody has searched, and keeps the place id it puts first. */
export async function searchDistributorShops(options: RunOptions): Promise<{ failed: number; found: number; searched: number; settledByTheSheet: number }> {
  const now = options.now ?? new Date();
  const lookups = options.lookups ?? googleShopLookups;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.rpc("phx_distributor_shops_to_search", { p_limit: options.limit, p_other_books: true, p_periods: buyingMonths(now) });
  if (error) throw error;
  const result = { found: 0, searched: 0, settledByTheSheet: 0 };
  const run = await eachOne(((data ?? []) as Row[]).map(shopOfRow), options, async (shop) => {
    const unasked = verdictFromTheSheet(shop.sheet);
    if (unasked) {
      await keep(shop, { verdict: unasked });
      result.settledByTheSheet += 1;
      return true;
    }
    const answer = await lookups.search(shop.sheet);
    if (!answer) return false;
    const kept = await supabase.from(CANDIDATES).upsert(
      {
        answers: answer.answers,
        book: shop.book,
        brick_id: shop.sheet.brickId,
        code_key: shop.codeKey,
        customer_code: shop.sheet.customerCode,
        distributor_code: shop.sheet.distributorCode,
        google_place_id: answer.placeId || null,
        searched_at: new Date().toISOString(),
        settled_at: null,
        sheet_address: shop.sheet.address,
        sheet_name: shop.sheet.name,
        suggested_at: null,
        turn: checkTurn(shop.turn, answer.answers),
      },
      { onConflict: "book,code_key" },
    );
    if (kept.error) throw kept.error;
    result.searched += 1;
    if (answer.placeId) result.found += 1;
    return true;
  });
  return { ...result, ...run };
}

async function listSearchedPlaces(step: "suggestions" | "listing", limit: number): Promise<SearchedPlace[]> {
  const { data, error } = await getSupabaseAdmin().rpc("phx_distributor_places_to_name", { p_limit: limit, p_step: step });
  if (error) throw error;
  const places = new Map<string, SearchedPlace>();
  for (const row of (data ?? []) as Row[]) {
    const placeId = String(row.google_place_id);
    const place = places.get(placeId) ?? { placeId, shops: [] };
    place.shops.push(shopOfRow(row));
    places.set(placeId, place);
  }
  return [...places.values()];
}

/** Marks the shops still waiting on a place, so the place leaves the queue of the step that just ended. */
async function markWaiting(placeId: string, mark: "suggested_at" | "settled_at", shops?: readonly Shop[]): Promise<void> {
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();
  if (!shops) {
    const { error } = await supabase.from(CANDIDATES).update({ [mark]: now }).eq("google_place_id", placeId).is("settled_at", null);
    if (error) throw error;
    return;
  }
  for (const shop of shops) {
    const { error } = await supabase.from(CANDIDATES).update({ [mark]: now }).eq("google_place_id", placeId).eq("book", shop.book).eq("code_key", shop.codeKey);
    if (error) throw error;
  }
}

export type CheckResult = { failed: number; places: number; verdicts: Partial<Record<ShopLocationVerdict, number>>; waitingForTheListing: number };

/**
 * Learns whose place the next searched ids are. `suggestions` asks the search box, and a shop it confirms is then
 * given its point; `listing` reads the places the box said nothing about. Ends when the month's free ones are spent.
 */
export async function checkSearchedPlaces(step: "suggestions" | "listing", options: RunOptions): Promise<CheckResult> {
  const now = options.now ?? new Date();
  const lookups = options.lookups ?? googleShopLookups;
  const kind: FreeLookupKind = step === "suggestions" ? "suggestion" : "listing";
  const result: CheckResult = { failed: 0, places: 0, verdicts: {}, waitingForTheListing: 0 };
  const take = Math.min(options.limit, (await freeLookupsLeft(now))[kind]);
  if (take <= 0) return result;
  let spent = false;
  const settle = async (placeId: string, shop: Shop, decision: ShopLocationDecision) => {
    await keep(shop, decision);
    await markWaiting(placeId, "settled_at", [shop]);
    result.verdicts[decision.verdict] = (result.verdicts[decision.verdict] ?? 0) + 1;
  };

  const bySuggestions = async ({ placeId, shops }: SearchedPlace): Promise<boolean> => {
    const suggestions = await lookups.suggestions(shops[0].sheet);
    if (!suggestions) return false;
    await markWaiting(placeId, "suggested_at");
    const confirmed: Shop[] = [];
    for (const shop of shops) {
      const verdict = verdictFromSuggestions(shop.sheet, placeId, suggestions);
      if (verdict === "confirmed") confirmed.push(shop);
      else if (verdict) await settle(placeId, shop, { verdict });
      else result.waitingForTheListing += 1;
    }
    if (confirmed.length === 0) return true;
    // Without its point a confirmed shop is left to the listing step, which reads name and point together.
    const point = (await takeFree("point", now)) ? await lookups.point(placeId) : null;
    if (!point || point.status === "failed") {
      result.waitingForTheListing += confirmed.length;
      return true;
    }
    for (const shop of confirmed) await settle(placeId, shop, point.status === "none" ? { verdict: "not_a_shop" } : verdictFromThePoint(shop.sheet, placeId, point));
    return true;
  };

  const byListing = async ({ placeId, shops }: SearchedPlace): Promise<boolean> => {
    const listing = await lookups.listing(placeId);
    if (listing.status === "failed") return false;
    for (const shop of shops) await settle(placeId, shop, verdictFromTheListing(shop.sheet, placeId, listing));
    return true;
  };

  const run = await eachOne(await listSearchedPlaces(step, take), options, async (place) => {
    if (spent || !(await takeFree(kind, now))) {
      spent = true;
      return true;
    }
    const answered = await (step === "suggestions" ? bySuggestions : byListing)(place);
    if (answered) result.places += 1;
    return answered;
  });
  return { ...result, ...run };
}

type Point = { latitude: number; longitude: number };
/** Where the copies of a shop's point go: its fresh reading, or the place a person stood at, which says whose it is. */
type NextPoint = Point & { capturedAt?: string | null; source?: PharmacyLocationFound["source"] };

/**
 * The Marketing pharmacies placed at a shop's point take its fresh reading, or the person's own place, or lose it with
 * the listing. Only the copies (`location_source`): a pin a person put on the same spot is his. One that lost its point
 * keeps the mark, and the hourly job looks for its place again. Direct Orders is never given this point.
 */
async function moveShopPointCopies(old: Point, next: NextPoint | null): Promise<void> {
  const { error } = await getSupabaseAdmin()
    .from("marketing_pharmacies")
    .update({
      captured_latitude: next?.latitude ?? null,
      captured_longitude: next?.longitude ?? null,
      ...(next?.source ? { captured_at: next.capturedAt ?? null, location_source: next.source } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("location_source", "shop_point")
    .eq("captured_latitude", old.latitude)
    .eq("captured_longitude", old.longitude);
  if (error) throw error;
}

/**
 * A located shop asked about again, because its sheet row changed, is about to take another point or none. The copies of
 * the old one go first, unless another book still holds the very same point and renews it for them.
 */
async function releaseReplacedPoint(shop: Shop, next: Point | null): Promise<void> {
  const supabase = getSupabaseAdmin();
  const held = await supabase.from(TABLE).select("latitude, longitude").eq("book", shop.book).eq("code_key", shop.codeKey).eq("verdict", "located").maybeSingle();
  if (held.error) throw held.error;
  if (!held.data) return;
  const old = { latitude: Number((held.data as Row).latitude), longitude: Number((held.data as Row).longitude) };
  if (next && next.latitude === old.latitude && next.longitude === old.longitude) return;
  const others = await supabase.from(TABLE).select("book, code_key").eq("verdict", "located").eq("latitude", old.latitude).eq("longitude", old.longitude);
  if (others.error) throw others.error;
  if (((others.data ?? []) as Row[]).some((row) => row.book !== shop.book || row.code_key !== shop.codeKey)) return;
  await moveShopPointCopies(old, next);
}

async function keep(shop: Shop, decision: ShopLocationDecision): Promise<void> {
  const now = new Date().toISOString();
  const point = decision.verdict === "located" ? decision : null;
  await releaseReplacedPoint(shop, point);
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

/**
 * The places whose EVERY shop a person already stood at, by its code: a verified Direct Orders venue, a validated
 * Marketing pharmacy or a rep's Phoenix CRM pharmacy (`codesPlacedByAPerson`, which asks Google nothing). A place
 * that also holds a shop nobody stood at is still Google's to place. A read that fails hands nothing over. Each
 * comes with the place that person gave, or null where the people who stood there disagree.
 */
async function placesAPersonPlaced(placeIds: readonly string[]): Promise<Map<string, PharmacyLocationFound | null>> {
  const handedOver = new Map<string, PharmacyLocationFound | null>();
  if (placeIds.length === 0) return handedOver;
  try {
    const { data, error } = await getSupabaseAdmin().from(TABLE).select("book, customer_code, google_place_id").eq("verdict", "located").in("google_place_id", [...placeIds]);
    if (error) throw error;
    const rows = ((data ?? []) as Row[]).map((row) => ({ book: String(row.book), key: pharmacyCodeKey(String(row.customer_code)), placeId: String(row.google_place_id) }));
    // A person types only an Ibn Sina or Pharma Overseas code: a shop of another book is never one he placed.
    const typed = rows.flatMap((row) => (isShopBook(row.book) && isEveryLinesBook(row.book) ? [{ distributor: row.book, key: row.key }] : []));
    const placed = await codesPlacedByAPerson(typed);
    for (const placeId of placeIds) {
      const shops = rows.filter((row) => row.placeId === placeId);
      const byAPerson = (row: (typeof rows)[number]) => isShopBook(row.book) && isEveryLinesBook(row.book) && placed.has({ distributor: row.book, key: row.key });
      if (shops.length > 0 && shops.every(byAPerson)) {
        handedOver.set(placeId, placed.placeOf(shops.flatMap((row) => (isShopBook(row.book) && isEveryLinesBook(row.book) ? [{ distributor: row.book, key: row.key }] : []))));
      }
    }
  } catch (error) {
    logError("Which distributor shops a person placed could not be read", { error, labels: { event: "distributor_shop_location_placed_read_failed" } });
  }
  return handedOver;
}

/**
 * Reads the points about to be 30 days old again, oldest first. A listing Google no longer holds takes its rows
 * with it, so the shop is searched afresh; a question that failed leaves them for the next hour.
 *
 * 🔴 A SHOP A PERSON STOOD AT IS NEVER READ AGAIN (owner, 17 Dec 2026: "save the pin the pharmacy will not change
 * its location", then "Rep's GPS becomes the pin"). Google lets an app keep its point 30 days only, so the pin that
 * is kept for good is the person's own, and Google's point is deleted, its row marked `placed_by_a_person`.
 *
 * 🔴 ITS COPIES GO WITH IT (owner, 24 Dec 2026). Customer Validation validates a pharmacy at this point, so the copy
 * on the Marketing pharmacy takes the fresh reading, or the person's own place, or is emptied with the listing
 * (`moveShopPointCopies`), for every point the place's rows hold: two books read on two days may hold two. The copies
 * are moved FIRST: a point whose copies could not be moved is left as it is and read again next hour.
 */
export async function refreshDistributorShopLocations(options: { limit: number; lookups?: ShopLookups; now?: Date }): Promise<{ gone: number; handedOver: number; refreshed: number }> {
  const lookups = options.lookups ?? googleShopLookups;
  const now = options.now ?? new Date();
  const supabase = getSupabaseAdmin();
  const before = new Date(now.getTime() - SHOP_POINT_REFRESH_DAYS * DAY_MS).toISOString();
  const due = await supabase.from(TABLE).select("google_place_id").eq("verdict", "located").lt("located_at", before).order("located_at", { ascending: true }).limit(options.limit);
  if (due.error) throw due.error;
  const result = { gone: 0, handedOver: 0, refreshed: 0 };
  const placeIds = [...new Set(((due.data ?? []) as Row[]).map((row) => String(row.google_place_id)))];
  const handedOver = await placesAPersonPlaced(placeIds);
  const moveCopies = async (placeId: string, next: NextPoint | null): Promise<boolean> => {
    try {
      const held = await supabase.from(TABLE).select("latitude, longitude").eq("verdict", "located").eq("google_place_id", placeId);
      if (held.error) throw held.error;
      const points = ((held.data ?? []) as Row[]).map((row) => ({ latitude: Number(row.latitude), longitude: Number(row.longitude) }));
      for (const old of new Map(points.map((point) => [`${point.latitude}|${point.longitude}`, point])).values()) await moveShopPointCopies(old, next);
      return true;
    } catch (error) {
      logError("The copies of a distributor shop's point could not be moved", { context: { placeId }, error, labels: { event: "distributor_shop_location_copies_failed" } });
      return false;
    }
  };
  // One read serves every row of a place: the same shop often stands in both books.
  for (const placeId of placeIds) {
    if (handedOver.has(placeId)) {
      // 🔴 A rep stood at this pharmacy: his pin is Phoenix's own and is kept for good, so Google is never asked
      // about it again and its point is deleted, as Google's 30 days require (owner, 17 Dec 2026).
      if (!(await moveCopies(placeId, handedOver.get(placeId) ?? null))) continue;
      const write = await supabase
        .from(TABLE)
        .update({ google_place_id: null, latitude: null, located_at: null, longitude: null, verdict: "placed_by_a_person" })
        .eq("google_place_id", placeId)
        .eq("verdict", "located");
      if (write.error) {
        logError("A distributor shop a rep placed could not drop Google's point", { context: { placeId }, error: write.error, labels: { event: "distributor_shop_location_hand_over_failed" } });
        continue;
      }
      result.handedOver += 1;
      continue;
    }
    if (!(await takeFree("point", now))) break;
    const answer = await lookups.point(placeId);
    if (answer.status === "failed") continue;
    if (!(await moveCopies(placeId, answer.status === "found" ? { latitude: answer.lat, longitude: answer.lng } : null))) continue;
    const write = answer.status === "found"
      ? await supabase.from(TABLE).update({ latitude: answer.lat, located_at: now.toISOString(), longitude: answer.lng }).eq("google_place_id", placeId)
      : await supabase.from(TABLE).delete().eq("google_place_id", placeId);
    // Its answer to the search goes too, so the shop is searched afresh.
    const error = write.error ?? (answer.status === "none" ? (await supabase.from(CANDIDATES).delete().eq("google_place_id", placeId)).error : null);
    if (error) {
      logError("A distributor shop's point could not be kept", { context: { placeId }, error, labels: { event: "distributor_shop_location_refresh_failed" } });
      continue;
    }
    if (answer.status === "found") result.refreshed += 1;
    else result.gone += 1;
  }
  return result;
}

/** One located row of a distributor's book. The same shop may stand in several books, under one place id. */
export type LocatedShop = {
  address: string;
  book: ShopBook;
  code: string;
  latitude: number;
  longitude: number;
  name: string;
  placeId: string;
};

/** The located shops inside a box, paged: Customer Validation asks for a whole area's. A point past Google's 30 days is left out. */
export async function readDistributorShopsInBox(box: { minLat: number; maxLat: number; minLon: number; maxLon: number }, now: Date = new Date()): Promise<LocatedShop[]> {
  // A shop is one book and one code: ordered by both, no page can skip or repeat one.
  const rows = await fetchAllRows<Row>(() => getSupabaseAdmin()
    .from(TABLE)
    .select("book, customer_code, sheet_name, sheet_address, google_place_id, latitude, longitude")
    .eq("verdict", "located")
    .gte("located_at", new Date(now.getTime() - SHOP_POINT_MAX_DAYS * DAY_MS).toISOString())
    .gte("latitude", box.minLat)
    .lte("latitude", box.maxLat)
    .gte("longitude", box.minLon)
    .lte("longitude", box.maxLon)
    .order("book"), "code_key");
  return rows.map((row) => ({
    address: String(row.sheet_address),
    book: String(row.book) as ShopBook,
    code: pharmacyCodeKey(String(row.customer_code)).toUpperCase(),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    name: String(row.sheet_name),
    placeId: String(row.google_place_id),
  }));
}
