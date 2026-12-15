/**
 * A doctor already validated on a rep's Phoenix CRM list needs no second capture in Marketing.
 *
 * Owner, 2026-12-15: "if a dr is already validated by one of the reps of the dm with photo and location
 * then in customer validation in marketing request no need to capture the dr photo but show for the
 * approvers the dr validation from phoenix crm".
 *
 * The proof is an ACTIVE doctor with a live, non-test Phoenix CRM place that holds BOTH a location and a
 * photo. The save copies that place and its photo onto the marketing customer, with the rep who captured
 * it and the moment he did, so `evidence_status = 'complete'` keeps its one meaning: the image is in
 * `marketing-evidence`. The stored file name carries the place id, which is how every screen can say where
 * the photo came from.
 *
 * 🔴 The DOCTOR only: his photo is never borrowed for a pharmacy, which stands by its own rule
 * (`pharmacy-on-record.ts`).
 *
 * Pure: no database, no React. The reads are `crm-doctor-proof-service.ts` and `crm-doctor-validation.ts`.
 */

import { isUsableFix } from "@/lib/phoenix-crm/geo";
import { checkCustomerPharmacyDistance } from "@/lib/venues/customer-pharmacy-distance";

type Row = Record<string, unknown>;

/** Every place column a proof reads. */
export const CRM_PROOF_PLACE_COLUMNS =
  "id, customer_id, lat, lon, accuracy_meters, address, area_name, captured_at, created_by_hr_id, photo_path, photo_lat, photo_lon, photo_accuracy_meters, photo_captured_at";

export type CrmDoctorProof = {
  accuracyMeters: number | null;
  address: string | null;
  areaName: string | null;
  capturedAt: string;
  /** The rep who stood at the clinic. */
  capturedByHrId: string | null;
  lat: number;
  lng: number;
  /** The photo's OWN reading at the shutter; null when it took none, never the place's point. */
  photoAccuracyMeters: number | null;
  photoCapturedAt: string;
  photoLat: number | null;
  photoLng: number | null;
  placeId: string;
};

/** What the form shows in place of the camera: where, when and by whom the doctor was validated. */
export type CrmDoctorProofSummary = {
  places: Array<{ address: string | null; areaName: string | null; capturedAt: string; repName: string | null }>;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The doctor's usable proofs, newest first. Empty unless he is validated (`active`). */
export function crmDoctorProofs(input: { places: ReadonlyArray<Row>; status: unknown }): CrmDoctorProof[] {
  if (input.status !== "active") return [];
  return input.places
    .flatMap((row): CrmDoctorProof[] => {
      const placeId = text(row.id);
      const capturedAt = text(row.captured_at);
      if (!placeId || !capturedAt || !text(row.photo_path) || !isUsableFix(row.lat, row.lon)) return [];
      const photoFix = isUsableFix(row.photo_lat, row.photo_lon);
      return [{
        accuracyMeters: numberOrNull(row.accuracy_meters),
        address: text(row.address),
        areaName: text(row.area_name),
        capturedAt,
        capturedByHrId: text(row.created_by_hr_id),
        lat: Number(row.lat),
        lng: Number(row.lon),
        photoAccuracyMeters: photoFix ? numberOrNull(row.photo_accuracy_meters) : null,
        photoCapturedAt: text(row.photo_captured_at) ?? capturedAt,
        photoLat: photoFix ? Number(row.photo_lat) : null,
        photoLng: photoFix ? Number(row.photo_lon) : null,
        placeId,
      }];
    })
    .sort((left, right) => right.capturedAt.localeCompare(left.capturedAt));
}

/** The same proofs as the form prints them; null when he has none. */
export function crmDoctorProofSummary(
  proofs: ReadonlyArray<CrmDoctorProof>,
  repNameOf: (hrId: string) => string | null,
): CrmDoctorProofSummary | null {
  if (proofs.length === 0) return null;
  return {
    places: proofs.map((proof) => ({
      address: proof.address,
      areaName: proof.areaName,
      capturedAt: proof.capturedAt,
      repName: proof.capturedByHrId ? repNameOf(proof.capturedByHrId) : null,
    })),
  };
}

type PharmacyPoint = { latitude: number | string | null; longitude: number | string | null };

/**
 * Which of his clinics stands behind this customer: the one nearest the pharmacies on the form (a doctor
 * with two clinics is linked to the shop beside one of them), or his newest when no pharmacy has a point.
 */
export function chooseCrmDoctorProof(
  proofs: ReadonlyArray<CrmDoctorProof>,
  pharmacies: ReadonlyArray<PharmacyPoint>,
): CrmDoctorProof | null {
  const farthest = (proof: CrmDoctorProof): number =>
    pharmacies.reduce((worst, pharmacy) => {
      const metres = checkCustomerPharmacyDistance(
        { latitude: proof.lat, longitude: proof.lng },
        { latitude: numberOrNull(pharmacy.latitude), longitude: numberOrNull(pharmacy.longitude) },
      ).distanceMeters;
      return metres === null ? worst : Math.max(worst, metres);
    }, 0);
  return [...proofs]
    .map((proof) => ({ metres: farthest(proof), proof }))
    .sort((left, right) => left.metres - right.metres || right.proof.capturedAt.localeCompare(left.proof.capturedAt))[0]?.proof ?? null;
}

const CRM_PROOF_PHOTO_PREFIX = "phoenix-crm-place-";

/** The stored file name of a copied photo. It names the place, so the photo's origin is never a guess. */
export function crmProofPhotoName(placeId: string): string {
  return `${CRM_PROOF_PHOTO_PREFIX}${placeId}.jpg`;
}

/** The Phoenix CRM place a stored photo name points at, or null for a photo taken in Marketing. */
export function crmProofPlaceId(photoName: unknown): string | null {
  const name = text(photoName);
  if (!name?.startsWith(CRM_PROOF_PHOTO_PREFIX) || !name.endsWith(".jpg")) return null;
  return name.slice(CRM_PROOF_PHOTO_PREFIX.length, -".jpg".length) || null;
}

/** What a customer's stored photo is, in words: the rep's Phoenix CRM validation, or a live capture. */
export function customerPhotoLabel(photoName: unknown): string {
  return crmProofPlaceId(photoName) ? "Phoenix CRM validation photo" : "Live capture";
}

/** The capture half of a customer, filled from the proof: the same columns a live capture fills. */
export function crmProofCapture(proof: CrmDoctorProof, photoDataUrl: string) {
  return {
    capturedAccuracyMeters: proof.accuracyMeters,
    capturedAddress: proof.address,
    capturedAt: proof.capturedAt,
    capturedLatitude: proof.lat,
    capturedLongitude: proof.lng,
    evidenceHasTimestamp: true,
    evidencePhotoAccuracyMeters: proof.photoAccuracyMeters,
    evidencePhotoCapturedAt: proof.photoCapturedAt,
    evidencePhotoDataUrl: photoDataUrl,
    evidencePhotoLatitude: proof.photoLat,
    evidencePhotoLongitude: proof.photoLng,
    evidencePhotoName: crmProofPhotoName(proof.placeId),
  };
}

/** What the approver sees about the doctor's own Phoenix CRM validation. */
export type CrmDoctorValidation = {
  address: string | null;
  areaName: string | null;
  capturedAt: string | null;
  doctorName: string | null;
  photoUrl: string | null;
  repName: string | null;
  /** True when this validation IS the customer's proof; false when he also has a Marketing photo, or none. */
  standsAsProof: boolean;
};
