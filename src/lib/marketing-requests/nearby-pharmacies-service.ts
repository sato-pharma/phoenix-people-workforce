/**
 * The server half of "Pharmacies within 2 km" on Customer Validation (`nearby-pharmacies.ts` holds the
 * owner's words and the rules).
 *
 * Both lists are read through their own boundary, so the suggestions show a person nothing he
 * could not already open:
 *  - the doctor must be on a list of the chosen area inside the viewer's reach;
 *  - a Marketing pharmacy only where My Venues would offer it to him;
 *  - a Phoenix CRM pharmacy only from a list inside his reach.
 *
 * 🔴 It only READS. A Phoenix CRM list that cannot be read costs its own rows and never the rest: what is on
 * file is still suggested, the failure is logged, and the box says the list may be short (never "no pharmacy").
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { crmCopiedPlace } from "@/lib/marketing-requests/crm-doctor-pick";
import { loadPickedDoctorPlaces } from "@/lib/marketing-requests/crm-doctor-pick-service";
import {
  type NearbyBox,
  nearbyBoxOf,
  type NearbyPharmaciesPayload,
  type NearbyPharmacyCandidate,
  type NearbyPharmacyCode,
  rankNearbyPharmacies,
} from "@/lib/marketing-requests/nearby-pharmacies";
import { PHARMACY_RECORD_DISTRIBUTORS, pharmacyRecordGapLabel, pharmacyStands } from "@/lib/marketing-requests/pharmacy-on-record";
import { loadAttachableMarketingPharmaciesNear } from "@/lib/marketing-requests/service";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

type Row = Record<string, unknown>;

/**
 * Phoenix CRM's name for a book → the marketing distributor a NEW code is typed under. Only the two books
 * that validate a pharmacy and that the form still offers: the tender and Lacto books are closed there.
 */
const MARKETING_DISTRIBUTOR_OF: Readonly<Record<string, number>> = {
  ibn_sina: PHARMACY_RECORD_DISTRIBUTORS.ibn_sina[0],
  pharma_overseas: PHARMACY_RECORD_DISTRIBUTORS.pharma_overseas[0],
};

function codeOf(distributor: string | null, code: string | null): NearbyPharmacyCode[] {
  const distributorId = distributor ? MARKETING_DISTRIBUTOR_OF[distributor] : undefined;
  return distributorId && code ? [{ code, distributorId }] : [];
}

async function onFile(access: AccessContext, box: NearbyBox): Promise<NearbyPharmacyCandidate[]> {
  return (await loadAttachableMarketingPharmaciesNear(access, box)).map((row) => {
    const validated = pharmacyStands(row.evidenceStatus, row.record);
    return {
      address: row.address,
      codes: row.codes,
      id: row.id,
      name: row.name,
      place: null,
      point: { latitude: row.latitude, longitude: row.longitude },
      source: "on_file",
      standing: validated ? "Validated" : pharmacyRecordGapLabel(row.record) ?? "Not validated yet",
      validated,
    };
  });
}

async function fromPhoenixCrm(reachSeatIds: readonly string[], box: NearbyBox): Promise<NearbyPharmacyCandidate[]> {
  const supabase = getSupabaseAdmin();
  const [pinned, placed] = await Promise.all([
    supabase
      .from("phoenix_crm_customers")
      .select("id")
      .eq("list_type", "Pharmacy")
      .eq("is_test", false)
      .in("status", ["active", "pending"])
      .gte("pharmacy_pin_lat", box.minLatitude)
      .lte("pharmacy_pin_lat", box.maxLatitude)
      .gte("pharmacy_pin_lon", box.minLongitude)
      .lte("pharmacy_pin_lon", box.maxLongitude),
    supabase
      .from("phoenix_crm_places")
      .select("customer_id, customer:phoenix_crm_customers!inner(list_type)")
      .eq("customer.list_type", "Pharmacy")
      .eq("is_test", false)
      .eq("status", "active")
      .is("retired_at", null)
      .gte("lat", box.minLatitude)
      .lte("lat", box.maxLatitude)
      .gte("lon", box.minLongitude)
      .lte("lon", box.maxLongitude),
  ]);
  if (pinned.error) throw pinned.error;
  if (placed.error) throw placed.error;
  const ids = dedupeIds([
    ...((pinned.data ?? []) as Row[]).map((row) => textOrNull(row.id)),
    ...((placed.data ?? []) as unknown as Row[]).map((row) => textOrNull(row.customer_id)),
  ]);
  const reach = new Set(reachSeatIds);
  const out: NearbyPharmacyCandidate[] = [];
  for (const part of chunk(ids, 100)) {
    const [customers, places, codes] = await Promise.all([
      supabase
        .from("phoenix_crm_customers")
        .select("id, seat_id, name, status, pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_address")
        .in("id", part)
        .eq("list_type", "Pharmacy")
        .eq("is_test", false)
        .in("status", ["active", "pending"]),
      supabase
        .from("phoenix_crm_places")
        .select("customer_id, lat, lon, address, captured_at")
        .in("customer_id", part)
        .eq("is_test", false)
        .eq("status", "active")
        .is("retired_at", null),
      supabase.from("phoenix_crm_pharmacy_codes").select("crm_customer_id, distributor, code").in("crm_customer_id", part),
    ]);
    if (customers.error) throw customers.error;
    if (places.error) throw places.error;
    if (codes.error) throw codes.error;
    for (const row of (customers.data ?? []) as Row[]) {
      const id = String(row.id);
      const name = textOrNull(row.name);
      const place = crmCopiedPlace({
        kind: "pharmacy",
        pin: { address: row.pharmacy_pin_address, lat: row.pharmacy_pin_lat, lon: row.pharmacy_pin_lon },
        places: ((places.data ?? []) as Row[])
          .filter((entry) => entry.customer_id === row.id)
          .map((entry) => ({ address: entry.address, capturedAt: entry.captured_at, lat: entry.lat, lon: entry.lon })),
        status: row.status,
      });
      if (!name || !place || !reach.has(textOrNull(row.seat_id) ?? "") || isCertainWholesalerVenue(name)) continue;
      const own = ((codes.data ?? []) as Row[])
        .filter((entry) => entry.crm_customer_id === row.id)
        .flatMap((entry) => codeOf(textOrNull(entry.distributor), textOrNull(entry.code)));
      out.push({
        address: place.address,
        codes: own,
        id,
        name,
        place,
        point: { latitude: place.lat, longitude: place.lng },
        source: "phoenix_crm",
        // A code a rep wrote down is not yet one the distributor knows (12 of 28 were, 2026-12-15), so it is
        // never called validated here: the form checks it the moment it is filled in.
        standing: own.length > 0 ? "Location and code on a rep's list" : "Needs its distributor code",
        validated: false,
      });
    }
  }
  return out;
}

/** Null when the lists could not be read, which is never the same answer as an empty list. */
async function phoenixCrmOrUnread(reachSeatIds: readonly string[], box: NearbyBox): Promise<NearbyPharmacyCandidate[] | null> {
  try {
    return await fromPhoenixCrm(reachSeatIds, box);
  } catch (error) {
    console.error("[marketing-nearby-pharmacies] the Phoenix CRM lists could not be read; those on file are still suggested", error);
    return null;
  }
}

/** GET: the pharmacies within 2,000 m of the doctor he picked. Throws when the doctor is not his to pick. */
export async function loadPharmaciesNearDoctor(
  access: AccessContext,
  input: { areaSeatId: unknown; crmCustomerId: unknown },
): Promise<NearbyPharmaciesPayload> {
  const doctor = await loadPickedDoctorPlaces(access, input);
  if (doctor.places.length === 0) return { doctorValidated: doctor.validated, pharmacies: [], phoenixCrmUnread: false };
  const perPlace = await Promise.all(
    doctor.places.map((place) => nearbyBoxOf(place)).map((box) => Promise.all([
      onFile(access, box),
      phoenixCrmOrUnread(doctor.reachSeatIds, box),
    ])),
  );
  // Two clinics a street apart ask about the same pharmacies: each one counts once.
  const unique = new Map(perPlace.flatMap(([filed, crm]) => [...filed, ...(crm ?? [])]).map((candidate) => [`${candidate.source}:${candidate.id}`, candidate]));
  return {
    doctorValidated: doctor.validated,
    pharmacies: rankNearbyPharmacies(doctor.places, [...unique.values()]),
    phoenixCrmUnread: perPlace.some(([, crm]) => crm === null),
  };
}
