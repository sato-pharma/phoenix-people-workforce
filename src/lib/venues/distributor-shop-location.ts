/**
 * Where a pharmacy of the Ibn Sina or Pharma Overseas sheets stands, read from its own sheet name and
 * address, for the list a rep chooses from on Customer potential.
 *
 * Owner, 17 Dec 2026: "u will get the customer long and lat from his text addess in the disb sheet … in
 * disrb sheets when i tell customer i mean shops … i mean pharmacies".
 *
 * A sheet address alone is not enough: the sheets cut it at about 30 characters, and on the 249 shops whose
 * real spot a person recorded, the address by itself lands 824 m away at the median. So Google is asked for
 * the shop AND its address together, with its brick and its governorate (`shopAddressQuery`), and the answer is
 * taken only when it is a place of business whose own name is this pharmacy's. Measured the same day on those
 * 249: 79 placed (32%), 45 m away at the median, 80% within 300 m, 84% within 500 m, 90% within 1,500 m. Those
 * 249 are shops somebody had already visited; of the first 4,403 the sheets hold, village shops included and
 * asked without the governorate, 592 were placed (13%). The rest are simply not offered; a shop is never given
 * the middle of its street or its district.
 *
 * 🔴 THIS IS NOT THE POINT DIRECT ORDERS AND MARKETING VALIDATE ON. That one is `distributor-address-pin.ts`,
 * whose rule is stricter (two separate answers must agree), and whose table is another. A point here only puts
 * a pharmacy on a list a rep chooses from; it validates no venue and it is copied onto no record.
 *
 * Google lets an app keep a place id for good and its point for 30 days, so a point is read again by its
 * place id (`SHOP_POINT_REFRESH_DAYS`), and Google's name for the shop is compared and never kept. Pure: the
 * lookups and the table are `distributor-shop-location-service.ts`.
 */

import { haversineKm } from "@/lib/pharmacy-search/geo";
import { PHARMACY_CODE_LINK_FAMILY, pharmacyCodeKey, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { listingNamesPharmacy, MAX_MATCH_FROM_BRICK_KM, placeKind } from "@/lib/sales/territory/pharmacy-place-match";
import { SHEET_NAME_MARKS } from "@/lib/sales/territory/pharmacy-directions";
import { sheetRowCanBePinned, type SheetPharmacy } from "@/lib/venues/distributor-address-pin";

/** A stored point is read again before Google's 30 days are up, and one older than that is never offered. */
export const SHOP_POINT_REFRESH_DAYS = 28;
export const SHOP_POINT_MAX_DAYS = 30;

/**
 * Shops asked of Google in one Cairo month, whoever asks: the first run, the hourly job, a run by hand.
 * Google answers 10,000 addresses a month free and the rest of Phoenix uses about 4,000 of them; about half of
 * these shops then need one named listing, of which 5,000 a month are free.
 */
export const SHOP_LOOKUPS_A_MONTH = 4_500;

export type ShopLocationVerdict = "located" | "not_one_shop" | "closed" | "address_not_found" | "not_a_shop" | "another_name" | "far_from_brick";

/** Verdicts read off the sheet itself, for which Google is asked nothing: they are in no monthly count. */
export const VERDICTS_WITHOUT_A_LOOKUP: readonly ShopLocationVerdict[] = ["not_one_shop", "closed"];

export type ShopLocationDecision =
  | { verdict: "located"; latitude: number; longitude: number; placeId: string }
  | { verdict: Exclude<ShopLocationVerdict, "located"> };

/** What Google's address search answered: the place it stopped at and what kind of place it says that is. */
export type ShopAddressAnswer = { status: "found"; lat: number; lng: number; placeId: string; types: readonly string[] } | { status: "none" } | { status: "failed" };
/** One listing by its place id: its own name, where it stands, and whether it closed for good. */
export type ShopListingAnswer = { status: "found"; closed: boolean; lat: number; lng: number; name: string } | { status: "none" } | { status: "failed" };

/** An answer of one of these kinds is a place of business. A street, a district or a town is not. */
const SHOP_TYPES: ReadonlySet<string> = new Set(["pharmacy", "drugstore", "health", "store", "establishment", "point_of_interest"]);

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
export function shopLinkKey(book: PharmacyCodeDistributor, code: string): string {
  return `manual:${book}:${pharmacyCodeKey(code)}`;
}

/** The verdict the sheet alone settles, or null when Google has to be asked. */
export function verdictFromTheSheet(sheet: SheetPharmacy): "not_one_shop" | "closed" | null {
  // "Pharmacies only" (owner, 15 Dec 2026): a hospital, a nursery, a centre or a trading company is not offered.
  if (!sheetRowCanBePinned(sheet) || placeKind(sheet.name) !== "pharmacy") return "not_one_shop";
  return CLOSED_ON_THE_SHEET.test(sheet.name) ? "closed" : null;
}

/** "بملك فلان", "بم فلان": the landlord. The words after it are a person, never a place, up to the next thing that is. */
const LANDLORD = /(^|\s)(?:بملك|ملك|بم)(?:\s+(?!ش[\s.]|شارع|بجوار|امام|أمام|خلف|[-–])\S+){1,3}/g;
/** "ش" standing for "شارع" (street), alone or after a house number. */
const STREET_LETTER = /(^|[\s\-–.,،\d])ش\s*\.?(?=[\s\d])/g;

/** The sheet's address as a person would say it: its symbols and the landlord's name out, "ش" written "شارع". */
export function shopAddressWords(sheetAddress: string): string {
  return withoutSheetSymbols(sheetAddress).replace(LANDLORD, " ").replace(STREET_LETTER, "$1شارع ").replace(/\s+/g, " ").trim();
}

/**
 * What Google is asked for one shop (owner, 17 Dec 2026: "use the address + pharmacy name + sos normalizer to
 * know the brick and area then region"). The brick is the one the Source of Sales normalizer settled; the region
 * is the governorate (in Arabic) that brick's centre stands in. Naming it and writing the sheet's shorthand out
 * placed 79 of the 249 known shops where name, address and brick alone placed 68, as accurately.
 *
 * Measured the same day and left out: naming the area's town as well (3 more of 157, one of them right), and
 * the normalizer's own reading of the address in place of the filed brick (it differs on 3 of 249, and one of
 * those 3 is nearer the shop).
 */
export function shopAddressQuery(sheet: SheetPharmacy, governorate: string | null): string {
  const name = shopDisplayName(sheet.name).replace(/^صيدلي[ةه]\s*/, "");
  const brick = sheet.brickName.split(/\s+-\s*/)[0];
  const parts = [`صيدلية ${name}`, shopAddressWords(sheet.address), brick, governorate ? `محافظة ${governorate}` : "", "مصر"];
  return parts.filter(Boolean).join("، ").replace(/\s+/g, " ").trim();
}

/** Whether the address led to a place of business near the shop's brick, so its listing is worth reading. */
export function verdictFromTheAddress(sheet: SheetPharmacy, answer: Exclude<ShopAddressAnswer, { status: "failed" }>): "address_not_found" | "not_a_shop" | "far_from_brick" | null {
  if (answer.status === "none") return "address_not_found";
  if (!answer.placeId || !answer.types.some((type) => SHOP_TYPES.has(type))) return "not_a_shop";
  return isNearItsBrick(sheet, answer) ? null : "far_from_brick";
}

/** The listing is this shop only when it bears its name, is open, and stands in its own brick's district. */
export function verdictFromTheListing(sheet: SheetPharmacy, placeId: string, listing: Exclude<ShopListingAnswer, { status: "failed" }>): ShopLocationDecision {
  if (listing.status === "none") return { verdict: "not_a_shop" };
  if (!listingNamesPharmacy(sheet.name, listing.name, sheet.brickName)) return { verdict: "another_name" };
  // Google was asked, so it counts against the month's allowance: "closed" is kept for the sheet's own word.
  if (listing.closed) return { verdict: "not_a_shop" };
  if (!isNearItsBrick(sheet, listing)) return { verdict: "far_from_brick" };
  return { latitude: listing.lat, longitude: listing.lng, placeId, verdict: "located" };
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
