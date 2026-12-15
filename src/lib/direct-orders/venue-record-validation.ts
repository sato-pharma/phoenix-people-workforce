/**
 * When Phoenix validates a Direct Orders venue itself, because the proof is already on file.
 *
 * Owner, 2026-12-15: "in direct orders also if any customer is validated anywhere make it also validated
 * to be placed once is enough and then this customer since have a photo and location then it's a phoenix
 * validated customer", and "if a pharmacy have a location and have a distributor code in pharma overseas or
 * Ibn Sina, then this pharmacy is validated. but have a location."
 *
 * Two grounds, either one enough:
 *  1. the venue's own customer is validated in Phoenix CRM, or in Marketing, with a live photo AND a
 *     location. The photo and the location are copied onto the venue as a decided claim;
 *  2. it is a pharmacy whose Ibn Sina or POS code the sales master holds in the venue's own brick, and its
 *     location is on file anywhere (`pharmacy-location-on-file.ts`). No claim is written: nobody captured
 *     anything for Direct Orders, so the location sits in the venue's own `record_*` columns.
 *
 * 🔴 What it never does: validate a venue a person refused or ruled held, a wholesaler, a venue switched
 * off or merged; take a doctor's clinic for a pharmacy; move a venue to another brick or area; or approve
 * an order. A validated venue only lets its orders in: the SFE rung still comes first.
 *
 * Pure: the reads and writes are `venue-record-validation-service.ts`.
 */

import { directOrderRejectionWasOnlyRedundant } from "@/lib/direct-orders/field-evidence-gap";
import { decideDirectOrderHold } from "@/lib/direct-orders/hold-decision";
import { hasUsableLocation } from "@/lib/marketing-requests/pharmacy-on-record";
import { PHARMACY_CODE_LINK_FAMILY } from "@/lib/phoenix-crm/pharmacy-details-rules";
import type { VenueType } from "@/lib/venues/venue-type";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

/** Written on the claim as its reason, and read back by `automaticVenueDecisionLabel`. */
export const VENUE_VALIDATED_IN_CRM_NOTE =
  "Validated automatically: this customer is already validated in Phoenix CRM, with a live photo and location.";
export const VENUE_VALIDATED_IN_MARKETING_NOTE =
  "Validated automatically: this customer is already validated in Marketing, with a live photo and location.";
export const VENUE_VALIDATED_ON_CODE_NOTE =
  "Validated automatically: its Ibn Sina or POS code is recognised and its location is on file.";

const CUSTOMER_NOTES: readonly string[] = [VENUE_VALIDATED_IN_CRM_NOTE, VENUE_VALIDATED_IN_MARKETING_NOTE];

/** How a claim no person decided was settled. Every one from before this rule came across from Marketing. */
export function automaticVenueDecisionMethod(decisionNotes: string | null | undefined): string {
  const notes = String(decisionNotes ?? "");
  if (notes.includes(VENUE_VALIDATED_IN_CRM_NOTE)) return "validated in Phoenix CRM";
  if (notes.includes(VENUE_VALIDATED_ON_CODE_NOTE)) return "its code and location are on file";
  return "validated in Marketing";
}

/** The same, where a screen would otherwise name the person who decided. */
export const automaticVenueDecisionLabel = (decisionNotes: string | null | undefined): string =>
  `Automatic — ${automaticVenueDecisionMethod(decisionNotes)}`;

/** One claim on the venue, as the table holds it. */
export type VenueClaimRow = {
  captured_at?: string | null;
  captured_latitude?: number | null;
  captured_longitude?: number | null;
  decided_by_hr_id?: string | null;
  decision_notes?: string | null;
  id: string;
  status?: string | null;
  storage_path?: string | null;
  validation_route?: string | null;
};

const stands = (claim: VenueClaimRow) => claim.status !== "rejected" || directOrderRejectionWasOnlyRedundant(claim.decision_notes);

/** May Phoenix settle this venue at all. Everything a person ruled, and every venue that is not waiting, says no. */
export function venueWaitsForItsRecord(
  venue: {
    active: boolean;
    distributorCodes: ReadonlyArray<{ customerCode: string; distributorCode: string }>;
    holdReleaseGround: string | null;
    mergedIntoPharmacyId: string | null;
    pharmacyName: string;
    verificationStatus: string;
  },
  claims: readonly VenueClaimRow[],
): boolean {
  if (!venue.active || venue.mergedIntoPharmacyId || venue.verificationStatus !== "pending_review") return false;
  if (venue.holdReleaseGround === "kept_held") return false;
  const [first] = venue.distributorCodes;
  if (isCertainWholesalerVenue(venue.pharmacyName, first?.customerCode ?? null, first?.distributorCode ?? null)) return false;
  return !claims.some((claim) => !stands(claim));
}

/** A nursery is a doctor's, on his AM or PM list; a pharmacy is proved only by a pharmacy. */
export function crmListAnswersVenue(venueType: VenueType, listType: unknown): boolean {
  return venueType === "nursery" ? listType === "AM" || listType === "PM" : listType === "Pharmacy";
}

const RECORD_BOOKS: ReadonlySet<string> = new Set(Object.values(PHARMACY_CODE_LINK_FAMILY).flat());

/** A venue's own code, where the master puts it, and who else holds it. */
export type VenueRecordCode = {
  customerCode: string;
  distributorCode: string;
  mappedBrickId: string | null;
  ownedByOtherPharmacyId?: string | null;
};

/**
 * The Ibn Sina or POS code that proves this pharmacy, by the same test that lets its orders in: the sales
 * master holds it, in the brick the venue declares, and no other venue has it.
 */
export function provenRecordCode(
  declaredBrickId: string | null,
  codes: ReadonlyArray<VenueRecordCode>,
): { customerCode: string; distributorCode: string } | null {
  const decision = decideDirectOrderHold({
    declaredBrickId,
    distributorCodes: codes
      .filter((code) => RECORD_BOOKS.has(code.distributorCode.trim().toUpperCase()))
      .map((code) => ({ ...code, distributorName: code.distributorCode, mappedAreaCode: null, mappedRegionCode: null })),
    holdReleaseGround: null,
    verificationStatus: "pending_review",
  });
  return decision.ground === "code_proven" ? decision.provenBy : null;
}

/**
 * Every code of this pharmacy that passes the same test. One is enough to prove it, but its location may be
 * on file under the other: Marketing knew a pharmacy by its Ibn Sina code alone while the venue's first code
 * was Pharma Overseas', and nobody found it (2026-12-15).
 */
export function provenRecordCodes(
  declaredBrickId: string | null,
  codes: ReadonlyArray<VenueRecordCode>,
): Array<{ customerCode: string; distributorCode: string }> {
  return codes.flatMap((code) => provenRecordCode(declaredBrickId, [code]) ?? []);
}

/** The newest location somebody captured for this venue in Direct Orders itself. */
export function ownCapturedLocation(claims: readonly VenueClaimRow[]): { latitude: number; longitude: number } | null {
  const [newest] = claims
    .filter((claim) => stands(claim) && hasUsableLocation(claim.captured_latitude, claim.captured_longitude))
    .sort((left, right) => String(right.captured_at ?? "").localeCompare(String(left.captured_at ?? "")));
  return newest ? { latitude: Number(newest.captured_latitude), longitude: Number(newest.captured_longitude) } : null;
}

/** The claim Phoenix itself wrote from the customer's validation: it is the proof `confirm…OnRecord` re-reads. */
export function isCustomerProofClaim(claim: VenueClaimRow): boolean {
  return (
    claim.status === "approved_new" &&
    !claim.decided_by_hr_id &&
    Boolean(claim.storage_path) &&
    hasUsableLocation(claim.captured_latitude, claim.captured_longitude) &&
    CUSTOMER_NOTES.some((note) => String(claim.decision_notes ?? "").includes(note))
  );
}
