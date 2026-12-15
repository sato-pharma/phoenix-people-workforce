/**
 * The server half of "Pharmacies within 2 km" on Customer Validation (`nearby-pharmacies.ts` holds the
 * owner's words and the rules).
 *
 * Both lists are read through their own boundary, so the suggestions show a person nothing he
 * could not already open:
 *  - the doctor must be on a list of the chosen area inside the viewer's reach;
 *  - a Marketing pharmacy only where My Venues would offer it to him;
 *  - a Phoenix CRM pharmacy only from a list of an area he reaches, whatever the line: a pharmacy belongs to
 *    its area (owner, 2026-08-19). Read from his own lines' lists alone, 97 of 97 doctors showed a manager none.
 *
 * 🔴 It only READS. A Phoenix CRM list that cannot be read costs its own rows and never the rest: what is on
 * file is still suggested, the failure is logged, and the box says the list may be short (never "no pharmacy").
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { crmCopiedPlace } from "@/lib/marketing-requests/crm-doctor-pick";
import { crmPharmacyReach, loadAreaDoctorPlaces, loadPickedDoctorPlaces } from "@/lib/marketing-requests/crm-doctor-pick-service";
import {
  countNearbyPharmacies,
  estimatePharmacyPoint,
  type NearbyBox,
  nearbyBoxesOf,
  type NearbyPharmaciesPayload,
  type NearbyPharmacyCandidate,
  type NearbyPharmacyCode,
  type NearbyPoint,
  type PharmacyCall,
  rankNearbyPharmacies,
} from "@/lib/marketing-requests/nearby-pharmacies";
import { PHARMACY_RECORD_DISTRIBUTORS, pharmacyRecordGapLabel, pharmacyStands } from "@/lib/marketing-requests/pharmacy-on-record";
import { loadAttachableMarketingPharmaciesNear } from "@/lib/marketing-requests/service";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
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
      approximate: false,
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

const byId = { cursorColumn: "id", cursorOf: (row: Row) => String(row.id) };

async function fromPhoenixCrm(seatIds: readonly string[], box: NearbyBox): Promise<NearbyPharmacyCandidate[]> {
  const supabase = getSupabaseAdmin();
  const [pinned, placed, called] = await Promise.all([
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
    fetchAllRowsKeyset<Row>(
      () =>
        supabase
          .from("phoenix_crm_visits")
          .select("id, customer_id, customer:phoenix_crm_customers!inner(list_type)")
          .eq("customer.list_type", "Pharmacy")
          .eq("is_test", false)
          .gte("lat", box.minLatitude)
          .lte("lat", box.maxLatitude)
          .gte("lon", box.minLongitude)
          .lte("lon", box.maxLongitude),
      byId,
    ),
  ]);
  if (pinned.error) throw pinned.error;
  if (placed.error) throw placed.error;
  const ids = dedupeIds([
    ...((pinned.data ?? []) as Row[]).map((row) => textOrNull(row.id)),
    ...((placed.data ?? []) as unknown as Row[]).map((row) => textOrNull(row.customer_id)),
    ...called.map((row) => textOrNull(row.customer_id)),
  ]);
  const reach = new Set(seatIds);
  const out: NearbyPharmacyCandidate[] = [];
  for (const part of chunk(ids, 100)) {
    const [customers, places, codes, calls] = await Promise.all([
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
      // Every call on them, not only those inside the square: whether they agree is what makes an estimate.
      fetchAllRowsKeyset<Row>(
        () =>
          supabase
            .from("phoenix_crm_visits")
            .select("id, customer_id, lat, lon, linked_from_visit_id")
            .in("customer_id", part)
            .eq("is_test", false)
            .not("lat", "is", null)
            .not("lon", "is", null),
        byId,
      ),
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
      const point = place
        ? { latitude: place.lat, longitude: place.lng }
        : estimatePharmacyPoint(calls.filter((entry) => entry.customer_id === row.id).map(callOf));
      if (!name || !point || !reach.has(textOrNull(row.seat_id) ?? "") || isCertainWholesalerVenue(name)) continue;
      const own = ((codes.data ?? []) as Row[])
        .filter((entry) => entry.crm_customer_id === row.id)
        .flatMap((entry) => codeOf(textOrNull(entry.distributor), textOrNull(entry.code)));
      out.push({
        address: place?.address ?? null,
        approximate: !place,
        codes: own,
        id,
        name,
        place,
        point,
        source: "phoenix_crm",
        // A code a rep wrote down is not yet one the distributor knows (12 of 28 were, 2026-12-15), so it is
        // never called validated here: the form checks it the moment it is filled in.
        standing: place
          ? own.length > 0 ? "Location and code on a rep's list" : "Needs its distributor code"
          : own.length > 0 ? "Needs its location" : "Needs its location and code",
        validated: false,
      });
    }
  }
  return out;
}

function callOf(row: Row): PharmacyCall {
  return { atDoctor: Boolean(row.linked_from_visit_id), latitude: Number(row.lat), longitude: Number(row.lon) };
}

/** Null when the lists could not be read, which is never the same answer as an empty list. */
async function phoenixCrmOrUnread(seatIds: readonly string[], box: NearbyBox): Promise<NearbyPharmacyCandidate[] | null> {
  try {
    return await fromPhoenixCrm(seatIds, box);
  } catch (error) {
    console.error("[marketing-nearby-pharmacies] the Phoenix CRM lists could not be read; those on file are still suggested", error);
    return null;
  }
}

/** Every pharmacy he may be shown around these points, each one once however many squares hold it. */
async function pharmaciesAround(
  access: AccessContext,
  places: readonly NearbyPoint[],
): Promise<{ candidates: NearbyPharmacyCandidate[]; phoenixCrmUnread: boolean }> {
  const { seatIds } = await crmPharmacyReach(access);
  const perBox = await Promise.all(
    nearbyBoxesOf(places).map((box) => Promise.all([onFile(access, box), phoenixCrmOrUnread(seatIds, box)])),
  );
  const unique = new Map(perBox
    .flatMap(([filed, crm]) => [...filed, ...(crm ?? [])])
    .map((candidate) => [`${candidate.source}:${candidate.id}`, candidate]));
  return { candidates: [...unique.values()], phoenixCrmUnread: perBox.some(([, crm]) => crm === null) };
}

/** GET: the pharmacies within 2,000 m of the doctor he picked. Throws when the doctor is not his to pick. */
export async function loadPharmaciesNearDoctor(
  access: AccessContext,
  input: { areaSeatId: unknown; crmCustomerId: unknown },
): Promise<NearbyPharmaciesPayload> {
  const doctor = await loadPickedDoctorPlaces(access, input);
  if (doctor.places.length === 0) return { doctorValidated: doctor.validated, pharmacies: [], phoenixCrmUnread: false };
  const { candidates, phoenixCrmUnread } = await pharmaciesAround(access, doctor.places);
  return { doctorValidated: doctor.validated, pharmacies: rankNearbyPharmacies(doctor.places, candidates), phoenixCrmUnread };
}

/**
 * GET: how many pharmacies each validated doctor of the area will be offered, for the list he picks from. The
 * same pharmacies and the same rule as the box. Throws when a list could not be read: a short count is wrong.
 */
export async function countPharmaciesNearDoctors(
  access: AccessContext,
  input: { areaSeatId: unknown },
): Promise<{ counts: Record<string, number> }> {
  const doctors = await loadAreaDoctorPlaces(access, input.areaSeatId);
  if (doctors.size === 0) return { counts: {} };
  const { candidates, phoenixCrmUnread } = await pharmaciesAround(access, [...doctors.values()].flat());
  if (phoenixCrmUnread) throw new Error("The Phoenix CRM pharmacy lists could not be read, so nothing is counted.");
  return { counts: countNearbyPharmacies(doctors, candidates) };
}
