/**
 * The doctor's own Phoenix CRM validation, for the approver (owner, 2026-12-15: "show for the approvers
 * the dr validation from phoenix crm"). Who validated him, when, where, and the photo.
 *
 * Shown for every customer linked to a validated doctor, whether or not his Marketing proof came from it.
 * When it did, the place named in the stored photo is the one shown, even if Phoenix CRM retired it since:
 * the approver must see what the customer actually stands on.
 *
 * 🔴 Degrades to null on any failure. A decision screen always opens.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { nearestDoctorPhotoPath, signDoctorPlacePhoto, type DoctorPlaceRow } from "@/lib/marketing-requests/crm-list-check-flags";
import { CRM_PROOF_PLACE_COLUMNS, crmProofPlaceId, type CrmDoctorValidation } from "@/lib/marketing-requests/crm-doctor-proof";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";

const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

export async function loadCrmDoctorValidation(
  supabase: SupabaseClient,
  customer: {
    captured_latitude?: unknown;
    captured_longitude?: unknown;
    evidence_photo_name?: string | null;
    phoenix_crm_customer_id?: string | null;
  } | null,
  /** The customer's retained Marketing photo, already signed: the copy, when the proof came from Phoenix CRM. */
  evidencePhotoUrl: string | null,
): Promise<CrmDoctorValidation | null> {
  const doctorId = textOf(customer?.phoenix_crm_customer_id);
  const proofPlaceId = crmProofPlaceId(customer?.evidence_photo_name);
  if (!customer || (!doctorId && !proofPlaceId)) return null;
  try {
    let query = supabase.from("phoenix_crm_places").select(`${CRM_PROOF_PLACE_COLUMNS}, pin_lat, pin_lon, pin_accuracy_meters`).eq("is_test", false);
    query = proofPlaceId
      ? query.eq("id", proofPlaceId)
      : query.eq("customer_id", doctorId as string).eq("status", "active").is("retired_at", null).not("photo_path", "is", null);
    const [placesRead, doctorRead] = await Promise.all([
      query,
      doctorId
        ? supabase.from("phoenix_crm_customers").select("name, status").eq("id", doctorId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (placesRead.error) throw placesRead.error;
    if (doctorRead.error) throw doctorRead.error;
    const doctor = doctorRead.data as { name?: unknown; status?: unknown } | null;
    if (!proofPlaceId && doctor?.status !== "active") return null;
    const places = (placesRead.data ?? []) as unknown as DoctorPlaceRow[];
    const path = nearestDoctorPhotoPath(places, { lat: customer.captured_latitude, lon: customer.captured_longitude });
    const place = places.find((row) => row.photo_path === path) ?? null;
    if (!place) return null;
    const repHrId = textOf(place.created_by_hr_id);
    const [names, livePhotoUrl] = await Promise.all([
      loadPeopleNames([repHrId]),
      proofPlaceId && evidencePhotoUrl ? Promise.resolve(evidencePhotoUrl) : signDoctorPlacePhoto(supabase, path),
    ]);
    return {
      address: textOf(place.address),
      areaName: textOf(place.area_name),
      capturedAt: textOf(place.captured_at),
      doctorName: textOf(doctor?.name),
      photoUrl: livePhotoUrl,
      repName: repHrId ? nameOf(names, repHrId, "") || null : null,
      standsAsProof: Boolean(proofPlaceId),
    };
  } catch (error) {
    console.error("[marketing-validation] the doctor's Phoenix CRM validation could not be read; the approval window opens without it", error);
    return null;
  }
}
