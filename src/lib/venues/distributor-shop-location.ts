/**
 * Where a pharmacy of the Ibn Sina or Pharma Overseas sheets stands, read from its own sheet name and
 * address, for the list a rep chooses from on Customer potential. The CNS line is offered every other distributor's
 * shops too (`OTHER_SHOP_BOOKS`, owner, 18 Dec 2026).
 *
 * Owner, 17 Dec 2026: "u will get the customer long and lat from his text addess in the disb sheet … in
 * disrb sheets when i tell customer i mean shops … i mean pharmacies".
 *
 * and, the same night, of all 66,710 sheet rows with an address: "proceed with the 66710 look ups but use a free
 * accurate way". Google's search for a place's ID ALONE is free without a limit, so every pharmacy is searched
 * (`shopSearchWords`, within 5 km of the brick the Source of Sales normalizer settled). What is not free is
 * learning WHOSE place that is and where it stands, so those two are asked inside Google's monthly free allowance
 * (`FREE_LOOKUPS_A_MONTH`), the best customers of the bricks with PM customers first:
 *
 *   1. the search box is asked for the shop's name near its brick (`verdictFromSuggestions`). It must offer the
 *      searched place under this shop's name, and no second pharmacy of that name;
 *   2. where the box offers nobody of that name, the searched place's own listing is read (`verdictFromTheListing`).
 *
 * Measured 17 Dec 2026 on the 249 sheet pharmacies whose real spot a person recorded: the first way placed 69, 86%
 * of them within 500 m and 37 m away at the median; the second 24 more, 79% within 500 m. Two pharmacies of one
 * name near a brick were right 5 times in 10, so neither is taken. Left out, measured the same day: the address
 * put to Google's address search (79 placed of the 249, and 13% of the first 4,403 shops, at 4,500 a month); the
 * address in the words searched (no better than the name and the brick); the open maps of OpenStreetMap and
 * Overture (20 placed, 11 of them right). A shop nothing settles is simply not offered, and none is ever given
 * the middle of its street or its district.
 *
 * 🔴 DIRECT ORDERS NEVER ASKS FOR THIS POINT, AND MARKETING ASKS FOR IT LAST. The point both validate on is
 * `distributor-address-pin.ts`, whose rule is stricter (two separate answers must agree), and whose table is
 * another. Until 24 Dec 2026 a point here validated no venue; that day the owner said of the pharmacies Customer
 * potential recommends: "if the location of the ph is here and the code then its validated no need to validate it
 * again". So a Marketing pharmacy nobody placed takes it (`pharmacy-location-on-file.ts`), marked as a copy, and the
 * copy is moved or removed with it before Google's 30 days are up (`refreshDistributorShopLocations`). It stops there:
 * a pharmacy placed by it is not carried into Direct Orders until somebody stands at it (`direct-order-venue-sync.ts`).
 *
 * Google lets an app keep a place id for good and its point for 30 days, so a point is read again by its
 * place id (`SHOP_POINT_REFRESH_DAYS`), and Google's name for a shop is compared and never kept. Pure: the
 * lookups and the table are `distributor-shop-location-service.ts`.
 */

import { haversineKm } from "@/lib/pharmacy-search/geo";
import { customerNameKey } from "@/lib/phoenix-crm/name-fold";
import { PHARMACY_CODE_LINK_FAMILY, pharmacyCodeKey, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { listingNamesPharmacy, MAX_MATCH_FROM_BRICK_KM, placeKind } from "@/lib/sales/territory/pharmacy-place-match";
import { SHEET_NAME_MARKS } from "@/lib/sales/territory/pharmacy-directions";
import { sheetRowCanBePinned, type SheetPharmacy } from "@/lib/venues/distributor-address-pin";
import { ownerSaidOneShop, SHOP_BOOK_CODES, type ShopBook } from "@/lib/venues/shop-books";

export { EVERY_LINES_NAMED_SHOPS, OTHER_SHOP_BOOKS, OWNER_ONE_SHOP_CODES, ownerSaidOneShop, SHOP_BOOK_CODES, SHOP_BOOK_NAME, isEveryLinesBook, isOfferedToEveryLine, isShopBook, linksAnyDistributor, shopBookOf, type OtherShopBook, type ShopBook } from "@/lib/venues/shop-books";

/** A stored point is read again before Google's 30 days are up, and one older than that is never offered. */
export const SHOP_POINT_REFRESH_DAYS = 28;
export const SHOP_POINT_MAX_DAYS = 30;

/**
 * The questions to Google that are free only up to a monthly number, and how many of each the pharmacies may take
 * in one Cairo month, whoever asks: the hourly job or a run by hand. Google gives 10,000 search-box answers, 5,000
 * named listings and 10,000 points a month; what is left over here is for the rest of Phoenix.
 */
export const FREE_LOOKUPS_A_MONTH = { listing: 4_500, point: 9_500, suggestion: 8_500 } as const;
export type FreeLookupKind = keyof typeof FREE_LOOKUPS_A_MONTH;

/** How far from its brick's centre a shop is looked for: the same 5 km a match is refused beyond. */
export const SHOP_SEARCH_KM = MAX_MATCH_FROM_BRICK_KM;

/** `placed_by_a_person`: a person stood at the shop, so his pin speaks and Google's point was deleted (refresh only). */
export type ShopLocationVerdict = "located" | "not_one_shop" | "closed" | "not_a_shop" | "another_name" | "two_of_that_name" | "far_from_brick" | "placed_by_a_person";

export type ShopLocationDecision =
  | { verdict: "located"; latitude: number; longitude: number; placeId: string }
  | { verdict: Exclude<ShopLocationVerdict, "located"> };

/** One pharmacy Google's search box offered for a name. */
export type ShopSuggestion = { name: string; placeId: string };
/** One listing by its place id: its own name, where it stands, and whether it closed for good. */
export type ShopListingAnswer = { status: "found"; closed: boolean; lat: number; lng: number; name: string } | { status: "none" } | { status: "failed" };

/** The sheets write "مغلق" (closed) into the name of a customer that shut. */
const CLOSED_ON_THE_SHEET = /مغلق/;

/** The company whose code this is: one list of customers stands behind each company's books. */
export function bookOf(distributorCode: string): PharmacyCodeDistributor | null {
  const code = distributorCode.trim().toUpperCase();
  return (Object.keys(PHARMACY_CODE_LINK_FAMILY) as PharmacyCodeDistributor[]).find((book) => PHARMACY_CODE_LINK_FAMILY[book].includes(code)) ?? null;
}

/**
 * The key a shop is linked to a customer under. The SAME key a pharmacy added by hand is held under
 * (`manualLinkRow`), so a shop chosen from the list and the same one typed by hand are one pharmacy.
 */
export function shopLinkKey(book: ShopBook, code: string): string {
  return `manual:${book}:${pharmacyCodeKey(code)}`;
}

/** Every distributor code a sheet shop may stand under: Ibn Sina's, Pharma Overseas' and, for CNS, the others'. */
const EVERY_SHOP_CODE: ReadonlySet<string> = new Set(Object.values(SHOP_BOOK_CODES).flat());

/** The verdict the sheet alone settles, or null when Google has to be asked. */
export function verdictFromTheSheet(sheet: SheetPharmacy): "not_one_shop" | "closed" | null {
  // "Pharmacies only" (owner, 15 Dec 2026): a hospital, a nursery, a centre or a trading company is not offered.
  // 🔴 Every book's code (owner, 18 Dec 2026, CNS): the Ibn Sina and Pharma Overseas gate alone settled 60 Ramco,
  // EGD, Sofico and EPDA shops "not one shop" unsearched on the day the queue took them.
  if (!sheetRowCanBePinned(sheet, EVERY_SHOP_CODE) || placeKind(sheet.name) !== "pharmacy") return "not_one_shop";
  return CLOSED_ON_THE_SHEET.test(sheet.name) ? "closed" : null;
}

/** The shop's name after "صيدلية", with the word put back once: the sheets write it or leave it out. */
function pharmacyCalled(name: string): string {
  return `صيدلية ${name.replace(/^صيدلي[ةه]\s*/, "")}`.replace(/\s+/g, " ").trim();
}

/**
 * A brick named for two towns 23 km apart, and each town's own centre (the retired one-town bricks' centres,
 * B117-75 and B117-76 in geo_locations). Its one centre stands in Shubrakhit, so until 18 Dec 2026 its Damanhour
 * shops were searched within 5 km of Shubrakhit and Google could answer only with a shop there: 132 refused as
 * another name, none placed, and no Damanhour doctor offered a sheet pharmacy (owner, 18 Dec 2026: "Fix Damanhour
 * first"). Never a rule over every brick whose name holds a town's: that sends دار السلام -سوهاج to Cairo.
 *
 * Two villages a brick's one town centre is too far from (owner, 22 Dec 2026, AI-0026's Minia 2 sheet: "find
 * a Google pin since they have codes"): البدرمان stands 11.3 km from the دير مواس centre and الروضة 7 km from the ملوى
 * one, so every shop of both was refused as far from its brick and two doctors there were offered none. Each village's
 * centre is its OpenStreetMap place point; a shop that names no village keeps its brick's centre.
 *
 * Seven more, from the Pedia sheets' doctors still short of two pharmacies (owner, 22 Dec 2026: "FIND THE PEDIA NOW",
 * then, when asked whether to pin shops past the 5 km check, "deep audit, find an accurate location, use Yellow
 * Pages"). Sixteen Google listings bore the sheet shop's own name in the village its address names, and the app
 * refused every one as far from its brick: the brick's one centre stands in the markaz town, or, for New Damietta,
 * in old Damietta 16 km away. Each point was checked against the village before it was trusted: OpenStreetMap
 * places it in that village, and for العباسية (no OpenStreetMap point) Google's own العباسية post office and prep
 * school stand 140 m and 70 m from the shop. Yellow Pages lists none of these village shops. New Damietta takes a
 * narrow pattern, because "الجديد" alone is old Damietta's new bridge; a shop whose name alone says دمياط الجديدة
 * stands in one of its districts.
 *
 * Six more (owner, 24 Dec 2026: every PM customer has a pharmacy within 500 m). Ten sheet shops were read off Google
 * Maps under their own name in the town their address names, 5.1 to 30.9 km from their brick's one centre: سنهور القبلية
 * in سنورس; the town of الرياض, both in its own brick, whose centre stands in the markaz 5 km north, and in دسوق, where
 * Ibn Sina filed some of its shops; حدائق الأهرام in الهرم; صفط تراب in المحله الكبرى; and بني محمديات again, because
 * Ibn Sina files some of its shops in the city of أسيوط. سنهور and حدائق الأهرام stand at their OpenStreetMap place
 * points. OpenStreetMap has none for الرياض or صفط تراب, so each stands at the middle of its own pharmacies there (four
 * and two, within 700 m). In its own brick الرياض takes the words of the town's streets and quarters: nearly every
 * village shop of the markaz writes الرياض too, and keeps the brick's centre.
 */
const TOWNS_OF_ONE_BRICK: Readonly<Record<string, ReadonlyArray<{ town: string; named: RegExp; centre: { latitude: number; longitude: number } }>>> = {
  "B182-1": [
    { town: "دمنهور", named: /دمنه/, centre: { latitude: 31.0424566, longitude: 30.4727503 } },
    { town: "شبراخيت", named: /شبراخ/, centre: { latitude: 31.0282981, longitude: 30.7129784 } },
  ],
  "B132-36": [{ town: "البدرمان", named: /بدرم/, centre: { latitude: 27.66577, longitude: 30.7420257 } }],
  "B204-2": [{ town: "الروضة", named: /روض/, centre: { latitude: 27.8003229, longitude: 30.8609387 } }],
  "B207-1": [{ town: "دمياط الجديدة", named: /دمياط ?ال?جديد|(?:^|\s)د ?\. ?ال?جديد|الح[ىي] ?ال?خامس/, centre: { latitude: 31.43645, longitude: 31.67814 } }],
  "B207-6": [{ town: "العباسية", named: /عباسي[ةه]/, centre: { latitude: 31.39023, longitude: 31.63865 } }],
  "B130-38": [{ town: "دفش", named: /دفش/, centre: { latitude: 28.36211, longitude: 30.71395 } }],
  "B161-M1": [{ town: "بني محمديات", named: /بن[ىي] ?محمد/, centre: { latitude: 27.28152, longitude: 31.07689 } }],
  "B191-2": [{ town: "إبشنا", named: /[اإأ]بشنا/, centre: { latitude: 29.145, longitude: 31.05008 } }],
  "B155-1": [{ town: "كوم الفرج", named: /كوم ?الفرج/, centre: { latitude: 30.97778, longitude: 30.05278 } }],
  "B192-1": [
    { town: "منية شنتنا عياش", named: /شنتنا/, centre: { latitude: 30.93042, longitude: 31.13342 } },
    { town: "صفط تراب", named: /صفط ?تراب/, centre: { latitude: 30.8958, longitude: 31.11775 } },
  ],
  "B125-10": [{ town: "سنهور", named: /سنهور/, centre: { latitude: 29.4100107, longitude: 30.7614382 } }],
  "B200-1": [{ town: "الرياض", named: /^الرياض|يوليو|ش البحر|الشراقو/, centre: { latitude: 31.24194, longitude: 30.94435 } }],
  "B199-8": [{ town: "الرياض", named: /الرياض/, centre: { latitude: 31.24194, longitude: 30.94435 } }],
  "B195-7": [{ town: "حدائق الأهرام", named: /(?:حدائق|حدايق|(?:^|[\s/])ح) ?ال[اأ]هرا/, centre: { latitude: 29.9693117, longitude: 31.1011113 } }],
  "B181-1": [{ town: "بني محمديات", named: /بن[ىي] ?محمد/, centre: { latitude: 27.28152, longitude: 31.07689 } }],
};

/** The shop as it is searched: from the one town of its brick its address (else its name) names, else from the brick. */
export function searchedFromItsTown(sheet: SheetPharmacy): SheetPharmacy {
  const towns = TOWNS_OF_ONE_BRICK[sheet.brickId] ?? [];
  const inAddress = towns.filter((town) => town.named.test(sheet.address));
  const named = inAddress.length > 0 ? inAddress : towns.filter((town) => town.named.test(sheet.name));
  return named.length === 1 ? { ...sheet, brickCentre: named[0].centre, brickName: named[0].town } : sheet;
}

/** What the free search is asked: the shop's name and its brick, as the Source of Sales normalizer filed it. */
export function shopSearchWords(sheet: SheetPharmacy): string {
  return `${pharmacyCalled(shopDisplayName(sheet.name))}، ${sheet.brickName.split(/\s+-\s*/)[0]}`;
}

/** What the search box is asked: the name alone, without the branch or district the sheets write after a dash. */
export function shopBareName(sheet: SheetPharmacy): string {
  const name = pharmacyCalled(shopDisplayName(sheet.name)).slice("صيدلية ".length);
  return pharmacyCalled(name.split(/\s*[-–—/]\s*|\s{2,}/)[0].replace(/\sن$/, "").trim());
}

/**
 * Where a searched shop stands in the queue for the name check, the smallest first. The month's free checks go
 * where they place the most: of the first shops checked in bricks with PM customers, a search that answered ONE
 * pharmacy was placed in 53 of 137, two in 7 of 56 and more in 21 of 258 (17 Dec 2026). So any shop of such a
 * brick with a single answer comes before a regular buyer with several.
 */
export function checkTurn(turn: number, answers: number): number {
  return answers === 1 ? turn : turn + 1_500_000;
}

const SAYS_NEW = /جديد|حديث/;

/** The listing bears this shop's name. A "new" shop is not the old one: the sheet has to say so as well. */
function bearsTheName(sheet: SheetPharmacy, listingName: string): boolean {
  return listingNamesPharmacy(sheet.name, listingName, sheet.brickName) && !(SAYS_NEW.test(listingName) && !SAYS_NEW.test(sheet.name));
}

/**
 * Whose place the search answered, by what the search box offers for the shop's name: `confirmed` when it is the
 * one pharmacy of that name there, null when the box knows nobody of that name and the listing has to be read.
 */
export function verdictFromSuggestions(sheet: SheetPharmacy, placeId: string, suggestions: readonly ShopSuggestion[]): "confirmed" | "another_name" | "two_of_that_name" | null {
  const named = new Set(suggestions.filter((place) => bearsTheName(sheet, place.name)).map((place) => place.placeId));
  if (named.size > 1) return "two_of_that_name";
  if (named.size === 1) return named.has(placeId) ? "confirmed" : "another_name";
  return suggestions.some((place) => place.placeId === placeId) ? "another_name" : null;
}

/** Where a confirmed shop stands, or why it is not offered. */
export function verdictFromThePoint(sheet: SheetPharmacy, placeId: string, point: { lat: number; lng: number }): ShopLocationDecision {
  return isNearItsBrick(sheet, point) ? { latitude: point.lat, longitude: point.lng, placeId, verdict: "located" } : { verdict: "far_from_brick" };
}

/** The listing is this shop only when it bears its name, is open, and stands in its own brick's district. */
export function verdictFromTheListing(sheet: SheetPharmacy, placeId: string, listing: Exclude<ShopListingAnswer, { status: "failed" }>): ShopLocationDecision {
  if (listing.status === "none") return { verdict: "not_a_shop" };
  if (!bearsTheName(sheet, listing.name)) return { verdict: "another_name" };
  // "closed" is kept for the sheet's own word.
  return listing.closed ? { verdict: "not_a_shop" } : verdictFromThePoint(sheet, placeId, listing);
}

function isNearItsBrick(sheet: SheetPharmacy, point: { lat: number; lng: number }): boolean {
  return haversineKm({ latitude: point.lat, longitude: point.lng }, sheet.brickCentre) <= MAX_MATCH_FROM_BRICK_KM;
}

function withoutSheetSymbols(text: string): string {
  return text.replace(/[$*#@+=~^|\\]+/g, " ");
}

/** The shop's name as the rep reads it: without the sheet's payment and channel marks or its symbols. */
export function shopDisplayName(sheetName: string): string {
  const words = withoutSheetSymbols(sheetName).split(/\s+/).filter((word) => word && !SHEET_NAME_MARKS.has(word));
  return words.join(" ").replace(/^[\s\-–—_]+|[\s\-–—_]+$/g, "") || sheetName.trim();
}

/** Words that say what a shop is, or how it pays, and never which shop it is. */
const SHOP_NAME_NOISE: ReadonlySet<string> = new Set(["ص", "صيدليه", "صيدليات", "اجزخانه", "جديده", "جديد", "ن", "م", "نم", "نقدي", "اجل"]);
/** Words of an address that point at a place and are not the place. */
const ADDRESS_NOISE: ReadonlySet<string> = new Set(["ش", "شارع", "ميدان", "رقم", "ملك", "بجوار", "جوار", "امام", "خلف", "من", "عقار", "محل", "برج"]);

/** Text as words to compare: عبد X and ابو X as one word, and the ال of a long word dropped. */
function comparableWords(text: string, noise: ReadonlySet<string>): string[] {
  return customerNameKey(text)
    .replace(/(^|\s)(عبد|ابو)\s+(?=\S)/g, "$1$2")
    .split(" ")
    .map((word) => (word.length > 4 && word.startsWith("ال") ? word.slice(2) : word))
    .filter((word) => word && !noise.has(word));
}

function shortestOf(lists: readonly string[][]): string[] {
  return lists.reduce((best, words) => (words.length < best.length ? words : best), lists[0] ?? []);
}

/**
 * Whether the sheet names of one distributor's codes at one place name one shop: the shortest name, word for
 * word, stands inside every other one (صوابى ابو حمص twice; معوض صوابى أبو حمص and معوض الصوابي; التوحيد and
 * التوحيد - اسيوط). A name with no word of its own names nobody, so it never agrees.
 */
export function sheetNamesAgree(names: readonly string[]): boolean {
  const lists = names.map((name) => comparableWords(shopDisplayName(name), SHOP_NAME_NOISE));
  const shortest = shortestOf(lists);
  if (shortest.length === 0) return false;
  return lists.every((words) => words.some((_, start) => shortest.every((word, at) => words[start + at] === word)));
}

/**
 * Whether the sheet addresses of one distributor's codes at one place are one address: every word of the
 * shortest is in every other (رقم 17 ش مصطفى نصار twice; ش الجامعه and ش الجامعة الرئيس جوار مدرسة). Two streets
 * or two towns are two branches (التوحيد at ش النيل and at ش هندسة الري; المحبة in Bardis and in Tama).
 */
export function sheetAddressesAgree(addresses: readonly string[]): boolean {
  const lists = addresses.map((address) => comparableWords(withoutSheetSymbols(address), ADDRESS_NOISE));
  const shortest = shortestOf(lists);
  if (shortest.length === 0) return false;
  return lists.every((words) => shortest.every((word) => words.includes(word)));
}

/**
 * Each book's codes at one place are one shop: one code, one name at one address (`sheetNamesAgree`, `sheetAddressesAgree`),
 * or codes the owner said are one shop (`ownerSaidOneShop`).
 */
export function eachBookIsOneShop(rows: ReadonlyArray<{ address: string; book: ShopBook; code: string; name: string }>): boolean {
  return [...new Set(rows.map((row) => row.book))].every((book) => {
    const codes = rows.filter((row) => row.book === book);
    return codes.length < 2 || ownerSaidOneShop(book, codes.map((row) => row.code)) || (sheetNamesAgree(codes.map((row) => row.name)) && sheetAddressesAgree(codes.map((row) => row.address)));
  });
}
