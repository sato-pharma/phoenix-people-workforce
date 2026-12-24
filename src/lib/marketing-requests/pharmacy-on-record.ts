/**
 * When a pharmacy is validated without a new photo.
 *
 * Owner, 2026-12-15: "regarding the pharmacies if in our database with location and ibn sina or pos code
 * then approve it and mark it as validated but missing code or location then not validated". Asked about a
 * code Phoenix does not recognise, he chose "Not validated".
 *
 * So a pharmacy stands ON RECORD when it has BOTH a location and an Ibn Sina or POS code Phoenix
 * recognises. One or the other missing keeps it waiting, at the desk too, and the screen says which.
 * A pharmacy with its own live photo and location still passes by that proof, whatever its code.
 *
 * 🔴 `evidence_status` keeps its one meaning: "complete" is a photo in the `marketing-evidence` bucket.
 * A pharmacy that stands on record has no photo, and nothing here ever says it has one.
 *
 * Pure and client-safe: no database, no React. The writes are in `pharmacy-on-record-service.ts`.
 */

/** The marketing distributors whose code counts, by family: their own id, then the same company's other books. */
export const PHARMACY_RECORD_DISTRIBUTORS = {
  ibn_sina: [17, 25, 35],
  pharma_overseas: [19, 27],
} as const;

export type PharmacyRecordDistributor = keyof typeof PHARMACY_RECORD_DISTRIBUTORS;

export type PharmacyRecordCode = {
  active?: boolean | null;
  distributorId: unknown;
  /** The Source-of-Sales master's answer; null when it was never asked. */
  masterMatchKind?: string | null;
  referenceStatus?: string | null;
};

export type PharmacyRecordCheck = {
  code: "missing" | "not_recognised" | "recognised";
  hasLocation: boolean;
  /** Both halves: the pharmacy is validated without a new photo. */
  onRecord: boolean;
};

const RECOGNISED_REFERENCE = new Set(["matched", "manual_approved"]);
const RECOGNISED_MASTER = new Set(["exact", "digit_normalized"]);

/** Which of the two a code belongs to, or null for any other distributor. */
export function pharmacyRecordDistributor(distributorId: unknown): PharmacyRecordDistributor | null {
  const id = Number(distributorId);
  for (const [family, ids] of Object.entries(PHARMACY_RECORD_DISTRIBUTORS)) {
    if ((ids as readonly number[]).includes(id)) return family as PharmacyRecordDistributor;
  }
  return null;
}

/** Is this code one Phoenix knows: in the distributor's own list, approved by hand, or in the sales master. */
export function pharmacyCodeIsRecognised(code: PharmacyRecordCode): boolean {
  return RECOGNISED_REFERENCE.has(String(code.referenceStatus ?? "")) || RECOGNISED_MASTER.has(String(code.masterMatchKind ?? ""));
}

/** A point on the map. Zero, zero is a phone that had no fix, never a pharmacy. */
export function hasUsableLocation(latitude: unknown, longitude: unknown): boolean {
  if (latitude === null || latitude === undefined || latitude === "") return false;
  if (longitude === null || longitude === undefined || longitude === "") return false;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  return lat !== 0 || lng !== 0;
}

export function checkPharmacyOnRecord(input: {
  codes: readonly PharmacyRecordCode[];
  latitude: unknown;
  longitude: unknown;
}): PharmacyRecordCheck {
  const counted = input.codes.filter((code) => code.active !== false && pharmacyRecordDistributor(code.distributorId) !== null);
  const code = counted.length === 0 ? "missing" : counted.some(pharmacyCodeIsRecognised) ? "recognised" : "not_recognised";
  const hasLocation = hasUsableLocation(input.latitude, input.longitude);
  return { code, hasLocation, onRecord: hasLocation && code === "recognised" };
}

/** Does the pharmacy half hold: its own live photo and location, or its record. */
export function pharmacyStands(evidenceStatus: unknown, check: Pick<PharmacyRecordCheck, "onRecord"> | null | undefined): boolean {
  return evidenceStatus === "complete" || check?.onRecord === true;
}

/** What the pharmacy still needs, as a few words for a badge; null when it stands on record. */
export function pharmacyRecordGapLabel(check: PharmacyRecordCheck): string | null {
  if (check.onRecord) return null;
  if (check.code === "recognised") return "Pharmacy has no location";
  if (check.code === "missing") return check.hasLocation ? "No Ibn Sina or POS code" : "No location and no Ibn Sina or POS code";
  return check.hasLocation ? "Pharmacy code not recognised" : "No location and code not recognised";
}

/** The same, as the sentence that says what to do. */
export function pharmacyRecordGapSentence(check: PharmacyRecordCheck): string | null {
  if (check.onRecord) return null;
  const location = check.hasLocation ? null : "add its location";
  const code = check.code === "recognised"
    ? null
    : check.code === "missing"
      ? "add its Ibn Sina or POS code"
      : "enter the right Ibn Sina or POS code, because Phoenix does not recognise the one on file";
  return `The pharmacy is not validated yet: ${[location, code].filter(Boolean).join(", and ")}.`;
}

/** Locations found BY the code, in the distributor's own sheet (`marketing_pharmacies.location_source`). */
const FOUND_BY_ITS_CODE: ReadonlySet<unknown> = new Set(["distributor_address", "shop_point"]);

/**
 * The address the governorate check reads: where the pharmacy was captured. 🔴 Null for a location its own code led to:
 * the address beside it is the distributor's, and set against the distributor's own region it says nothing of the code.
 * It holds good pharmacies instead: 208 of the 5,830 shops placed on 24 Dec 2026, most of them for a street called
 * after another governorate.
 */
export function capturedAddressOf(address: string | null | undefined, locationSource: unknown): string | null {
  return FOUND_BY_ITS_CODE.has(locationSource) ? null : address ?? null;
}

/** Beside it on a pharmacy whose location was read from the sheet, so nobody takes it for a capture. */
export const MARKETING_PHARMACY_SHEET_LOCATION_NOTE =
  "Its location was found from its address in the distributor sheet.";

/** Stamped on a link released because its pharmacy stands on record. */
export const MARKETING_PHARMACY_ON_RECORD_NOTE =
  "Pharmacy validated on its record: its location and its Ibn Sina or POS code are on file. No pharmacy photo was taken.";
