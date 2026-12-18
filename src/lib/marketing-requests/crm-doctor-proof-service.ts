/**
 * The server half of "a doctor validated in Phoenix CRM needs no second photo" (`crm-doctor-proof.ts`
 * holds the rule and the owner's words).
 *
 * 🔴 The reach is the pick's own (`crmDoctorReach`): a District Manager stands on HIS reps' validations,
 * a rep on his own list, a company role on any. A linked doctor outside it gives no proof and the form
 * asks for a capture as before. Nothing here writes to Phoenix CRM.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { resolveEvidenceLocation } from "@/lib/evidence/location-service";
import { resolveGovernorate } from "@/lib/geo/egypt-locations";
import { validationError } from "@/lib/http/api-errors";
import { crmDoctorReach } from "@/lib/marketing-requests/crm-doctor-pick-service";
import {
  CRM_PROOF_PLACE_COLUMNS,
  chooseCrmDoctorProof,
  crmDoctorProofs,
  crmDoctorProofSummary,
  crmProofCapture,
  type CrmDoctorProof,
  type CrmDoctorProofSummary,
} from "@/lib/marketing-requests/crm-doctor-proof";
import type { OrgSeat } from "@/lib/phoenix-crm/scope";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { downloadPlacePhotoById } from "@/lib/phoenix-crm/server/photos";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;
type ProofAccess = Pick<AccessContext, "hrId" | "role" | "scope">;

/** The usable proofs of each of these doctors that sits inside the viewer's reach. Throws on a failed read. */
export async function loadCrmDoctorProofs(
  access: ProofAccess,
  crmCustomerIds: ReadonlyArray<string>,
  reachCache?: { reach?: OrgSeat[] },
): Promise<Map<string, CrmDoctorProof[]>> {
  const out = new Map<string, CrmDoctorProof[]>();
  const ids = dedupeIds(crmCustomerIds);
  if (ids.length === 0) return out;
  const reach = reachCache?.reach ?? (await crmDoctorReach(access));
  if (reachCache) reachCache.reach = reach;
  const seatIds = new Set(reach.map((seat) => seat.seatId));
  const supabase = getSupabaseAdmin();
  for (const part of chunk(ids, 100)) {
    const doctors = await supabase
      .from("phoenix_crm_customers")
      .select("id, seat_id, status")
      .in("id", part)
      .eq("is_test", false)
      .eq("status", "active")
      .in("list_type", ["AM", "PM"]);
    if (doctors.error) throw doctors.error;
    const reachable = ((doctors.data ?? []) as Row[]).filter((row) => seatIds.has(String(row.seat_id)));
    if (reachable.length === 0) continue;
    const places = await supabase
      .from("phoenix_crm_places")
      .select(CRM_PROOF_PLACE_COLUMNS)
      .in("customer_id", reachable.map((row) => String(row.id)))
      .eq("is_test", false)
      .eq("status", "active")
      .is("retired_at", null)
      .not("photo_path", "is", null);
    if (places.error) throw places.error;
    const rows = (places.data ?? []) as unknown as Row[];
    for (const doctor of reachable) {
      const id = String(doctor.id);
      const proofs = crmDoctorProofs({ places: rows.filter((row) => row.customer_id === id), status: doctor.status });
      if (proofs.length > 0) out.set(id, proofs);
    }
  }
  return out;
}

/**
 * The customers still short of their own photo whose linked doctor is already validated, keyed by
 * marketing customer id. A failed read gives none: the page opens and asks for a capture as before.
 */
export async function loadCrmProofsForCustomers(
  access: ProofAccess,
  customers: ReadonlyArray<{ evidence_status?: string | null; id: string; phoenix_crm_customer_id?: string | null }>,
): Promise<Record<string, CrmDoctorProofSummary>> {
  const waiting = customers.flatMap((row) => {
    const doctorId = textOrNull(row.phoenix_crm_customer_id);
    return doctorId && row.evidence_status !== "complete" ? [{ doctorId, id: row.id }] : [];
  });
  if (waiting.length === 0) return {};
  try {
    const proofs = await loadCrmDoctorProofs(access, waiting.map((row) => row.doctorId));
    const names = await loadPeopleNames([...proofs.values()].flat().map((proof) => proof.capturedByHrId));
    return Object.fromEntries(waiting.flatMap((row) => {
      const summary = crmDoctorProofSummary(proofs.get(row.doctorId) ?? [], (hrId) => nameOf(names, hrId, "") || null);
      return summary ? [[row.id, summary]] : [];
    }));
  } catch (error) {
    console.error("[marketing-validation] the Phoenix CRM validations could not be read; the form asks for a capture instead", error);
    return {};
  }
}

/**
 * Everything the save writes for a customer who stands on his doctor's Phoenix CRM validation, read
 * before a single row is written. The area and governorate are Google's answer for the clinic, as a live
 * capture's are; the governorate falls back to the one the stored address names.
 */
export async function buildCrmProofEvidence(input: {
  customerName: string;
  pharmacies: ReadonlyArray<{ latitude: number | string | null; longitude: number | string | null }>;
  proofs: ReadonlyArray<CrmDoctorProof>;
}) {
  const proof = chooseCrmDoctorProof(input.proofs, input.pharmacies);
  if (!proof) return null;
  const [bytes, located] = await Promise.all([
    downloadPlacePhotoById(proof.placeId),
    resolveEvidenceLocation({ accuracyMeters: proof.accuracyMeters, latitude: proof.lat, longitude: proof.lng }).catch(() => null),
  ]);
  if (!bytes || bytes.length === 0) {
    throw validationError(
      `The Phoenix CRM photo of "${input.customerName}" could not be opened. Press "Capture here instead" and take the photo at the clinic.`,
      "crm_doctor_photo_unreadable",
    );
  }
  const capture = crmProofCapture(proof, `data:image/jpeg;base64,${Buffer.from(bytes).toString("base64")}`);
  const area = textOrNull(located?.components.area);
  const governorate = textOrNull(located?.components.city) ?? resolveGovernorate(proof.address);
  return {
    capture: { ...capture, capturedAddress: capture.capturedAddress ?? textOrNull(located?.address) },
    capturedByHrId: proof.capturedByHrId,
    extractedAreaName: area,
    extractedGovernorateName: governorate,
    regionName: [area, governorate].filter(Boolean).join(", ") || null,
  };
}
