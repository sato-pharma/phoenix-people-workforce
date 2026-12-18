/**
 * The point a pharmacy's address in the distributor sheet leads to, or why none can be trusted.
 *
 * Owner, 2026-12-15: "if a pharmacy have a location and have a distributor code in pharma overseas or Ibn
 * Sina, then this pharmacy is validated. but have a location. For example, we can pin accurate location to
 * it from its address that came in the distributor sheet."
 *
 * His word is ACCURATE, and a sheet address alone is not: measured the same day on the 116 pharmacies with
 * both a sheet address and a spot a rep photographed, geocoding the address lands 1,026 m away at the
 * median. So two separate answers have to agree before a point is taken:
 *  1. Google holds exactly ONE listing with this pharmacy's name in its own district (`pickPlaceMatch`, the
 *     rule the territory cards already use), and
 *  2. the sheet's address, asked on its own, leads to within 300 m of that listing.
 * That accepted 28 of the 116, 26 of them within 300 m of the photographed spot and the worst 831 m. A
 * pharmacy that fails is simply not pinned; it is never given the middle of its district.
 *
 * 🔴 A photographed location, or one a rep captured, always comes before this (`pharmacy-location-on-file.ts`).
 *
 * Google lets an app keep a place id for good and its point for 30 days, so a pin is read again by its
 * place id before that (`PIN_REFRESH_DAYS`). Pure: the lookups and the table are
 * `distributor-address-pin-service.ts`.
 */

import { distanceBetweenFixesMeters } from "@/lib/evidence/capture-trust";
import { PHARMACY_CODE_LINK_FAMILY } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { isChainAreaAccount, pickPlaceMatch, type PlaceListing } from "@/lib/sales/territory/pharmacy-place-match";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

/** How near the listing the sheet's own address has to lead. */
export const PIN_AGREEMENT_METRES = 300;
/** A stored point is read again before Google's 30 days are up. */
export const PIN_REFRESH_DAYS = 28;
/** "القاهرة" on its own names no street: nothing this short can place a shop. */
const SHORTEST_ADDRESS = 8;

/** One customer as the distributor sheet holds it, with its brick's own centre. */
export type SheetPharmacy = {
  address: string;
  brickCentre: { latitude: number; longitude: number };
  brickId: string;
  brickName: string;
  customerCode: string;
  distributorCode: string;
  name: string;
};

export type AddressPinVerdict = "pinned" | "no_listing" | "several_listings" | "address_elsewhere" | "address_not_found";

export type AddressPinDecision =
  | { verdict: "pinned"; latitude: number; longitude: number; placeId: string }
  | { verdict: Exclude<AddressPinVerdict, "pinned"> };

const PINNED_BOOKS: ReadonlySet<string> = new Set(Object.values(PHARMACY_CODE_LINK_FAMILY).flat());

/** Is there one shop with an address behind this row? A chain's area account and a wholesaler are not one. */
export function sheetRowCanBePinned(
  row: {
    address: string | null;
    customerCode: string;
    distributorCode: string;
    name: string | null;
  },
  // Direct Orders and Marketing pin Ibn Sina and Pharma Overseas rows alone; the CNS line's list passes every book.
  books: ReadonlySet<string> = PINNED_BOOKS,
): boolean {
  return (
    books.has(row.distributorCode) &&
    (row.address ?? "").trim().length >= SHORTEST_ADDRESS &&
    (row.name ?? "").trim().length > 0 &&
    !isChainAreaAccount(row.customerCode) &&
    !isCertainWholesalerVenue(row.name, row.customerCode, row.distributorCode)
  );
}

/** What Google is asked for the sheet's address, beside the search for the listing itself. */
export function sheetAddressQuery(sheet: SheetPharmacy): string {
  return `صيدلية ${sheet.name} ${sheet.address} ${sheet.brickName} مصر`.replace(/\s+/g, " ").trim();
}

/**
 * The verdict on Google's two answers. Null when the listings could not be asked at all: that is stored
 * nowhere and asked again, while a real "nothing there" is an answer and is kept.
 */
export function decideAddressPin(input: {
  /** Null: Google could not place the address. */
  addressPoint: { lat: number; lng: number } | null;
  listings: readonly PlaceListing[] | null;
  sheet: SheetPharmacy;
}): AddressPinDecision | null {
  const { addressPoint, listings, sheet } = input;
  const match = pickPlaceMatch({ brickCentre: sheet.brickCentre, brickName: sheet.brickName, listings, pharmacyName: sheet.name });
  if (match.status === "lookup_failed") return null;
  if (match.status === "no_match") return { verdict: "no_listing" };
  if (match.status === "ambiguous") return { verdict: "several_listings" };
  const listing = (listings ?? []).find((row) => row.placeId === match.placeId);
  if (!listing) return null;
  if (!addressPoint) return { verdict: "address_not_found" };
  const apart = distanceBetweenFixesMeters(
    { latitude: listing.lat, longitude: listing.lng },
    { latitude: addressPoint.lat, longitude: addressPoint.lng },
  );
  if (apart === null || apart > PIN_AGREEMENT_METRES) return { verdict: "address_elsewhere" };
  return { latitude: listing.lat, longitude: listing.lng, placeId: listing.placeId, verdict: "pinned" };
}

/**
 * Is a stored answer still about this customer? A corrected name or address is a new question, and so is a
 * customer moved to another town: both lookups name the town, and the listing is searched around its centre.
 */
export function pinAnswersSheet(
  stored: { brick_id: unknown; sheet_address: unknown; sheet_name: unknown } | null | undefined,
  sheet: Pick<SheetPharmacy, "address" | "brickId" | "name">,
): boolean {
  return Boolean(stored) && stored?.sheet_name === sheet.name && stored?.sheet_address === sheet.address && stored?.brick_id === sheet.brickId;
}
