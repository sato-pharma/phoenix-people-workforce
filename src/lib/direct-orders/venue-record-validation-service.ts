/**
 * The server half of a Direct Orders venue validated from what Phoenix already holds about it. The owner's
 * words, the two grounds and what is never touched are in `venue-record-validation.ts`.
 *
 * It runs for one venue when an order is raised on it, when its Phoenix CRM contact is declared and when a
 * rep sends its evidence; and every hour for every venue still waiting
 * (`/api/cron/marketing-list-check`). The hourly run also gives a location to the validated pharmacies that
 * have a code and no location of their own; that writes their `record_*` columns and nothing else.
 *
 * The proof is written FIRST and the venue is confirmed after it, through the one door every confirmation
 * takes (`confirmDirectOrderPharmacyOnRecord`), which reads the proof again itself. A run that stops
 * between the two leaves the venue waiting with its proof on file, and the next run only confirms it.
 */

import { randomUUID } from "node:crypto";

import {
  automaticVenueDecisionLabel,
  crmListAnswersVenue,
  isCustomerProofClaim,
  ownCapturedLocation,
  provenRecordCodes,
  VENUE_VALIDATED_IN_CRM_NOTE,
  VENUE_VALIDATED_IN_MARKETING_NOTE,
  VENUE_VALIDATED_ON_CODE_NOTE,
  venueWaitsForItsRecord,
  type VenueClaimRow,
  type VenueRecordCode,
} from "@/lib/direct-orders/venue-record-validation";
import { DIRECT_ORDER_EVIDENCE_BUCKET, resolveAreaProximity } from "@/lib/direct-orders/pharmacy-validation";
import { confirmDirectOrderPharmacyOnRecord } from "@/lib/direct-orders/service";
import { hrIdForStorage } from "@/lib/hr-id";
import { notFoundError } from "@/lib/http/api-errors";
import { chooseCrmDoctorProof, CRM_PROOF_PLACE_COLUMNS, crmDoctorProofs, type CrmDoctorProof } from "@/lib/marketing-requests/crm-doctor-proof";
import { MARKETING_EVIDENCE_BUCKET } from "@/lib/marketing-requests/evidence-photo-storage";
import { hasUsableLocation } from "@/lib/marketing-requests/pharmacy-on-record";
import { logError } from "@/lib/observability/log";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { downloadPlacePhotoById } from "@/lib/phoenix-crm/server/photos";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import type { PinLookups } from "@/lib/venues/distributor-address-pin-service";
import { findPharmacyLocations, pharmacyCodeFamily, type PharmacyCodeOnFile, type PharmacyLocationFound } from "@/lib/venues/pharmacy-location-on-file";
import { normalizeVenueType, type VenueType } from "@/lib/venues/venue-type";

type Row = Record<string, unknown>;

const VENUE_COLUMNS =
  "id, phoenix_pharmacy_code, pharmacy_name, venue_type, brick_id, area_code, doctor_name, crm_contact_id, created_by_hr_id, active, merged_into_pharmacy_id, verification_status, hold_release_ground, record_latitude, record_longitude, record_location_source";
const CLAIM_COLUMNS =
  "id, pharmacy_id, status, validation_route, decided_by_hr_id, decision_notes, storage_path, captured_at, captured_latitude, captured_longitude";
const MARKETING_CUSTOMER_COLUMNS =
  "id, phoenix_crm_customer_id, active, merged_into_customer_id, validation_status, evidence_status, captured_latitude, captured_longitude, captured_accuracy_meters, captured_address, captured_at, created_by_hr_id, owner_hr_id";

export type VenueOnRecordOutcome = {
  /** `customer` and `code` validate a waiting venue; `location` only places a validated one. */
  ground: "code" | "customer" | "location";
  locationFrom: "direct_orders" | PharmacyLocationFound["source"];
  venueCode: string;
  venueId: string;
  venueName: string;
};

async function readIn(table: string, columns: string, column: string, ids: readonly string[], equals: Record<string, unknown> = {}): Promise<Row[]> {
  const rows: Row[] = [];
  for (const part of chunk(dedupeIds(ids), 100)) {
    let query = getSupabaseAdmin().from(table).select(columns).in(column, part);
    for (const [key, value] of Object.entries(equals)) query = query.eq(key, value as never);
    const read = await query;
    if (read.error) throw read.error;
    rows.push(...((read.data ?? []) as unknown as Row[]));
  }
  return rows;
}

/** Everything waiting, and every validated pharmacy that has no location on record yet. */
async function loadVenuesToSettle(): Promise<string[]> {
  const supabase = getSupabaseAdmin();
  const [waiting, unplaced] = await Promise.all([
    supabase.from("direct_order_pharmacies").select("id").eq("active", true).eq("verification_status", "pending_review")
      .is("merged_into_pharmacy_id", null).order("created_at").limit(900),
    supabase.from("direct_order_pharmacies").select("id").eq("active", true).eq("verification_status", "verified").eq("venue_type", "pharmacy")
      .is("merged_into_pharmacy_id", null).is("record_location_source", null).order("created_at").limit(900),
  ]);
  if (waiting.error) throw waiting.error;
  if (unplaced.error) throw unplaced.error;
  return dedupeIds([...((waiting.data ?? []) as Row[]), ...((unplaced.data ?? []) as Row[])].map((row) => String(row.id)));
}

/** Each venue's codes, each saying whether another venue holds the same one, however many zeros it is written with. */
async function loadVenueCodes(venueIds: readonly string[]): Promise<Map<string, VenueRecordCode[]>> {
  const columns = "pharmacy_id, distributor_code, customer_code, mapped_brick_id";
  const own = await readIn("direct_order_pharmacy_distributor_codes", columns, "pharmacy_id", venueIds);
  const spellings = own.flatMap((row) => {
    const key = pharmacyCodeKey(String(row.customer_code ?? ""));
    return [String(row.customer_code ?? ""), key, key.padStart(10, "0")];
  });
  const holders = await readIn("direct_order_pharmacy_distributor_codes", columns, "customer_code", spellings);
  const sameCode = (left: Row, right: Row) =>
    String(left.distributor_code ?? "").trim().toUpperCase() === String(right.distributor_code ?? "").trim().toUpperCase() &&
    pharmacyCodeKey(String(left.customer_code ?? "")) === pharmacyCodeKey(String(right.customer_code ?? ""));
  const byVenue = new Map<string, VenueRecordCode[]>();
  for (const row of own) {
    const venueId = String(row.pharmacy_id);
    const other = holders.find((holder) => String(holder.pharmacy_id) !== venueId && sameCode(holder, row));
    byVenue.set(venueId, [...(byVenue.get(venueId) ?? []), {
      customerCode: String(row.customer_code ?? ""),
      distributorCode: String(row.distributor_code ?? ""),
      mappedBrickId: textOrNull(row.mapped_brick_id),
      ownedByOtherPharmacyId: other ? String(other.pharmacy_id) : null,
    }]);
  }
  return byVenue;
}

/** One validated customer with a location and a photo: from a Phoenix CRM place, or from Marketing. */
type CustomerProof = {
  accuracyMeters: number | null;
  address: string | null;
  capturedAt: string;
  capturedByHrId: string | null;
  latitude: number;
  longitude: number;
  note: string;
  photo: { accuracyMeters: number | null; capturedAt: string | null; latitude: number | null; longitude: number | null };
  /** The Phoenix CRM place whose photo is copied, or the stored Marketing photo that is pointed at. */
  source: { kind: "crm"; placeId: string } | { bucket: string; kind: "marketing"; path: string };
};

const numberOrNull = (value: unknown): number | null =>
  value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);

const fromCrm = (proof: CrmDoctorProof): CustomerProof => ({
  accuracyMeters: proof.accuracyMeters,
  address: proof.address,
  capturedAt: proof.capturedAt,
  capturedByHrId: proof.capturedByHrId,
  latitude: proof.lat,
  longitude: proof.lng,
  note: VENUE_VALIDATED_IN_CRM_NOTE,
  photo: { accuracyMeters: proof.photoAccuracyMeters, capturedAt: proof.photoCapturedAt, latitude: proof.photoLat, longitude: proof.photoLng },
  source: { kind: "crm", placeId: proof.placeId },
});

/** The validated customer behind each venue, by the Phoenix CRM contact declared on it. */
async function loadCustomerProofs(venues: ReadonlyArray<{ brickId: string | null; contactId: number | null; id: string; venueType: VenueType }>): Promise<Map<string, CustomerProof>> {
  const proofs = new Map<string, CustomerProof>();
  const declared = venues.filter((venue) => venue.contactId !== null);
  if (declared.length === 0) return proofs;
  const contactIds = declared.map((venue) => String(venue.contactId));
  const columns = "id, status, list_type, own_contact_crm_id, reference_contact_crm_id";
  const customers = new Map([
    ...await readIn("phoenix_crm_customers", columns, "own_contact_crm_id", contactIds, { is_test: false }),
    ...await readIn("phoenix_crm_customers", columns, "reference_contact_crm_id", contactIds, { is_test: false }),
  ].map((row) => [String(row.id), row]));
  if (customers.size === 0) return proofs;
  const ids = [...customers.keys()];
  const [places, marketing, centres] = await Promise.all([
    readIn("phoenix_crm_places", `${CRM_PROOF_PLACE_COLUMNS}, retired_at`, "customer_id", ids, { is_test: false, status: "active" }),
    readIn("marketing_customers", MARKETING_CUSTOMER_COLUMNS, "phoenix_crm_customer_id", ids, { active: true, evidence_status: "complete" }),
    readIn("geo_locations", "source_key, latitude, longitude", "source_key", declared.flatMap((venue) => (venue.brickId ? [venue.brickId] : [])), {
      geocode_status: "success",
      source_type: "brick_centroid",
    }),
  ]);
  const validated = marketing.filter((row) => !row.merged_into_customer_id
    && (row.validation_status === "system_validated" || row.validation_status === "sfe_validated")
    && textOrNull(row.captured_at) && hasUsableLocation(row.captured_latitude, row.captured_longitude));
  const photos = (await readIn(
    "marketing_evidence_files",
    "entity_id, storage_bucket, storage_path, captured_at, captured_latitude, captured_longitude, captured_accuracy_meters, created_at",
    "entity_id",
    validated.map((row) => String(row.id)),
    { entity_type: "customer", evidence_type: "location_photo" },
  ))
    .filter((row) => textOrNull(row.storage_path))
    .sort((left, right) => String(right.created_at ?? "").localeCompare(String(left.created_at ?? "")));

  for (const venue of declared) {
    const own = [...customers.values()].filter((row) =>
      (Number(row.own_contact_crm_id ?? 0) === venue.contactId || Number(row.reference_contact_crm_id ?? 0) === venue.contactId)
      && crmListAnswersVenue(venue.venueType, row.list_type));
    const ownIds = new Set(own.map((row) => String(row.id)));
    const centre = centres.find((row) => String(row.source_key) === venue.brickId);
    const anchor = { latitude: numberOrNull(centre?.latitude), longitude: numberOrNull(centre?.longitude) };
    const inCrm = own.flatMap((row) => crmDoctorProofs({
      places: places.filter((place) => String(place.customer_id) === String(row.id) && !place.retired_at),
      status: row.status,
    }));
    // A doctor with two clinics: the one nearest the venue's own brick stands behind it.
    const chosen = chooseCrmDoctorProof(inCrm, [anchor]);
    if (chosen) {
      proofs.set(venue.id, fromCrm(chosen));
      continue;
    }
    for (const row of validated.filter((customer) => ownIds.has(String(customer.phoenix_crm_customer_id)))) {
      const photo = photos.find((candidate) => String(candidate.entity_id) === String(row.id));
      if (!photo) continue;
      proofs.set(venue.id, {
        accuracyMeters: numberOrNull(row.captured_accuracy_meters),
        address: textOrNull(row.captured_address),
        capturedAt: String(row.captured_at),
        capturedByHrId: textOrNull(row.created_by_hr_id) ?? textOrNull(row.owner_hr_id),
        latitude: Number(row.captured_latitude),
        longitude: Number(row.captured_longitude),
        note: VENUE_VALIDATED_IN_MARKETING_NOTE,
        photo: {
          accuracyMeters: numberOrNull(photo.captured_accuracy_meters),
          capturedAt: textOrNull(photo.captured_at),
          latitude: numberOrNull(photo.captured_latitude),
          longitude: numberOrNull(photo.captured_longitude),
        },
        source: { bucket: textOrNull(photo.storage_bucket) ?? MARKETING_EVIDENCE_BUCKET, kind: "marketing", path: String(photo.storage_path) },
      });
      break;
    }
  }
  return proofs;
}

/**
 * Does the point stand in the venue's own area, by the desk's own measure: false means it is another place,
 * and the venue waits for a person. Null means nobody could measure it, which never refuses.
 */
async function insideOwnArea(areaCode: string | null, point: { latitude: number; longitude: number } | null): Promise<boolean | null> {
  if (!point) return null;
  return (await resolveAreaProximity({ areaCode, latitude: point.latitude, longitude: point.longitude })).inside;
}

/** The customer's photo and location, kept on the venue as a claim Phoenix decided itself. */
async function writeCustomerClaim(venue: Row, proof: CustomerProof, insideArea: boolean | null, now: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  const claimId = randomUUID();
  let bucket = DIRECT_ORDER_EVIDENCE_BUCKET;
  let path = `${String(venue.id)}/${claimId}.jpg`;
  if (proof.source.kind === "crm") {
    const photo = await downloadPlacePhotoById(proof.source.placeId);
    if (!photo) throw notFoundError("The customer's Phoenix CRM photo could not be read.", "customer_photo_unreadable");
    const upload = await supabase.storage.from(bucket).upload(path, photo, { contentType: "image/jpeg", upsert: false });
    if (upload.error) throw upload.error;
  } else {
    bucket = proof.source.bucket;
    path = proof.source.path;
  }
  const insert = await supabase.from("direct_order_pharmacy_validations").insert({
    captured_accuracy_meters: proof.accuracyMeters,
    captured_address: proof.address,
    captured_at: proof.capturedAt,
    captured_latitude: proof.latitude,
    captured_longitude: proof.longitude,
    claimed_address: proof.address,
    claimed_doctor_name: textOrNull(venue.doctor_name),
    claimed_pharmacy_name: String(venue.pharmacy_name ?? ""),
    claimed_reason: proof.note,
    decided_at: now,
    decision_notes: proof.note,
    gps_inside_requester_area: insideArea,
    id: claimId,
    pharmacy_id: String(venue.id),
    photo_accuracy_meters: proof.photo.accuracyMeters,
    photo_captured_at: proof.photo.capturedAt,
    photo_latitude: proof.photo.latitude,
    photo_longitude: proof.photo.longitude,
    requested_at: now,
    // The person who stood there; the venue's own creator when nobody is on file.
    requested_by_hr_id: hrIdForStorage(proof.capturedByHrId) ?? hrIdForStorage(textOrNull(venue.created_by_hr_id)),
    requester_area_code: textOrNull(venue.area_code),
    status: "approved_new",
    storage_bucket: bucket,
    storage_path: path,
    validation_route: "field",
  });
  if (!insert.error) return;
  if (proof.source.kind === "crm") await supabase.storage.from(bucket).remove([path]).catch(() => undefined);
  throw insert.error;
}

/** A rep's photo still waiting for the desk is settled with its venue; an invoice claim stays the desk's. */
async function closeWaitingClaims(
  venueId: string,
  claims: readonly VenueClaimRow[],
  decision: { code: { customerCode: string; distributorCode: string } | null; note: string },
  now: string,
): Promise<void> {
  const waiting = claims.filter((claim) => claim.status === "pending" && claim.validation_route !== "invoice").map((claim) => claim.id);
  if (waiting.length === 0) return;
  const write = await getSupabaseAdmin()
    .from("direct_order_pharmacy_validations")
    .update({
      decided_at: now,
      decision_notes: decision.note,
      matched_customer_code: decision.code?.customerCode ?? null,
      matched_distributor_code: decision.code?.distributorCode ?? null,
      status: decision.code ? "matched_existing" : "approved_new",
      updated_at: now,
    })
    .eq("pharmacy_id", venueId)
    .in("id", waiting)
    // A person who ruled on it while this ran wins.
    .eq("status", "pending");
  if (write.error) throw write.error;
}

/** Only ever fills an empty place, so two runs or a person never overwrite one another. */
async function writeRecordLocation(venueId: string, found: PharmacyLocationFound, now: string): Promise<boolean> {
  const write = await getSupabaseAdmin()
    .from("direct_order_pharmacies")
    .update({
      record_address: found.address,
      record_latitude: found.latitude,
      record_located_at: found.capturedAt ?? now,
      record_location_source: found.source,
      record_longitude: found.longitude,
      updated_at: now,
    })
    .eq("id", venueId)
    .is("record_location_source", null)
    .select("id")
    .maybeSingle();
  if (write.error) throw write.error;
  return Boolean(write.data);
}

/**
 * Settles the named venues, or everything there is to settle. With `dryRun` it answers what it would do,
 * writes nothing and asks Google nothing. Throws on a failed read; one venue that could not be written is
 * logged and left for the next run.
 */
export async function validateDirectOrderVenuesOnRecord(options: {
  dryRun?: boolean;
  lookups?: PinLookups;
  /** How many pharmacies nobody has placed may be looked up from their sheet address in this run. */
  maxPinLookups?: number;
  timeBudgetMs?: number;
  venueIds?: readonly string[];
} = {}): Promise<VenueOnRecordOutcome[]> {
  const stopAt = Date.now() + (options.timeBudgetMs ?? Number.POSITIVE_INFINITY);
  const ids = options.venueIds ? dedupeIds(options.venueIds) : await loadVenuesToSettle();
  if (ids.length === 0) return [];
  const [venueRows, claimRows, codesByVenue] = await Promise.all([
    readIn("direct_order_pharmacies", VENUE_COLUMNS, "id", ids),
    readIn("direct_order_pharmacy_validations", CLAIM_COLUMNS, "pharmacy_id", ids),
    loadVenueCodes(ids),
  ]);

  const venues = venueRows.flatMap((row) => {
    const id = String(row.id);
    const claims = claimRows.filter((claim) => String(claim.pharmacy_id) === id) as unknown as VenueClaimRow[];
    const codes = codesByVenue.get(id) ?? [];
    const status = String(row.verification_status ?? "");
    const waits = venueWaitsForItsRecord({
      active: row.active !== false,
      distributorCodes: codes,
      holdReleaseGround: textOrNull(row.hold_release_ground),
      mergedIntoPharmacyId: textOrNull(row.merged_into_pharmacy_id),
      pharmacyName: String(row.pharmacy_name ?? ""),
      verificationStatus: status,
    }, claims);
    const venueType = normalizeVenueType(row.venue_type);
    const placed = ownCapturedLocation(claims) !== null || hasUsableLocation(row.record_latitude, row.record_longitude);
    const provenCodes = venueType === "pharmacy" ? provenRecordCodes(textOrNull(row.brick_id), codes) : [];
    const onlyNeedsPlace = status === "verified" && row.active !== false && !row.merged_into_pharmacy_id && !placed;
    if (!waits && !onlyNeedsPlace) return [];
    return [{
      areaCode: textOrNull(row.area_code),
      brickId: textOrNull(row.brick_id),
      claims,
      code: provenCodes[0] ?? null,
      contactId: Number(row.crm_contact_id ?? 0) > 0 ? Number(row.crm_contact_id) : null,
      id,
      placed,
      provenCodes,
      row,
      venueType,
      waits,
    }];
  });

  const proofs = await loadCustomerProofs(venues.filter((venue) => venue.waits && !venue.claims.some(isCustomerProofClaim)));
  const locations = await findPharmacyLocations(
    venues.flatMap((venue) => {
      const codes = venue.provenCodes.flatMap((code): PharmacyCodeOnFile[] => {
        const distributor = pharmacyCodeFamily(code.distributorCode);
        return distributor ? [{ distributor, key: pharmacyCodeKey(code.customerCode) }] : [];
      });
      return venue.placed || codes.length === 0 ? [] : [{ codes, id: venue.id }];
    }),
    // A dry run asks Google nothing: an answer is kept, and keeping one is a write.
    { except: "direct_orders", lookups: options.lookups, maxPinLookups: options.dryRun ? 0 : options.maxPinLookups ?? 0 },
  );

  const outcomes: VenueOnRecordOutcome[] = [];
  for (const venue of venues) {
    if (Date.now() >= stopAt) break;
    const now = new Date().toISOString();
    const outcome = (ground: VenueOnRecordOutcome["ground"], locationFrom: VenueOnRecordOutcome["locationFrom"]): VenueOnRecordOutcome => ({
      ground,
      locationFrom,
      venueCode: String(venue.row.phoenix_pharmacy_code ?? ""),
      venueId: venue.id,
      venueName: String(venue.row.pharmacy_name ?? ""),
    });
    try {
      const earlier = venue.waits ? venue.claims.find(isCustomerProofClaim) ?? null : null;
      const proof = proofs.get(venue.id) ?? null;
      const proofInside = await insideOwnArea(venue.areaCode, proof);
      const usesProof = proof !== null && proofInside !== false;
      const located = locations.found.get(venue.id) ?? null;
      const found = located && (await insideOwnArea(venue.areaCode, located)) !== false ? located : null;

      if (!venue.waits) {
        if (!found) continue;
        if (options.dryRun || await writeRecordLocation(venue.id, found, now)) outcomes.push(outcome("location", found.source));
        continue;
      }

      const ownPlace = ownCapturedLocation(venue.claims);
      const placedOnCode = venue.code !== null && (
        ownPlace !== null ? (await insideOwnArea(venue.areaCode, ownPlace)) !== false : venue.placed || found !== null);
      if (!earlier && !usesProof && !placedOnCode) continue;
      const byCustomer = earlier !== null || usesProof;
      const note = earlier?.decision_notes ?? (usesProof && proof ? proof.note : VENUE_VALIDATED_ON_CODE_NOTE);
      const result = byCustomer
        ? outcome("customer", note.includes(VENUE_VALIDATED_IN_MARKETING_NOTE) ? "marketing" : "phoenix_crm")
        : outcome("code", ownPlace ? "direct_orders" : found?.source ?? (String(venue.row.record_location_source) as PharmacyLocationFound["source"]));
      if (options.dryRun) {
        outcomes.push(result);
        continue;
      }

      if (!earlier && usesProof && proof) {
        await writeCustomerClaim(venue.row, proof, proofInside, now);
      } else if (!byCustomer && found && !ownPlace) {
        await writeRecordLocation(venue.id, found, now);
      }
      const trust = await getSupabaseAdmin()
        .from("direct_order_pharmacies")
        .update(venue.code
          ? { trust_state: "trusted", trusted_at: now, trusted_reason: `Recognised code ${venue.code.distributorCode}/${venue.code.customerCode}`, updated_at: now }
          : { probation_started_at: now, trust_state: "provisional", updated_at: now })
        .eq("id", venue.id)
        .eq("verification_status", "pending_review");
      if (trust.error) throw trust.error;
      await closeWaitingClaims(venue.id, venue.claims, { code: byCustomer ? null : venue.code, note }, now);
      await confirmDirectOrderPharmacyOnRecord(venue.id);
      console.info(`[direct-order-venue-on-record] ${result.venueCode} ${automaticVenueDecisionLabel(note)}`);
      outcomes.push(result);
    } catch (error) {
      logError("A direct-order venue could not be validated on its record", {
        context: { venueId: venue.id },
        error,
        labels: { event: "direct_order_venue_on_record_failed" },
      });
    }
  }
  return outcomes;
}

/**
 * The same inside a request, for that request's own venue: never throws, never asks Google, and says
 * whether the venue was validated by it.
 */
export async function validateDirectOrderVenueOnRecordQuietly(venueId: string): Promise<boolean> {
  try {
    return (await validateDirectOrderVenuesOnRecord({ venueIds: [venueId] })).some((row) => row.ground !== "location");
  } catch (error) {
    logError("A direct-order venue was not read against its record; the hourly pass will cover it", {
      context: { venueId },
      error,
      labels: { event: "direct_order_venue_on_record_failed" },
    });
    return false;
  }
}
