/**
 * The server half of a pharmacy validated on its record (`pharmacy-on-record.ts` holds the owner's words
 * and the rule). It runs at the end of every Customer Validation save, for the pharmacies on the form,
 * and every hour for all the pharmacies still waiting (`/api/cron/marketing-list-check`).
 *
 * For each pharmacy it
 *  1. fills a MISSING location from another part of Phoenix that holds the same Ibn Sina or POS code
 *     (`pharmacy-location-on-file.ts`): a verified Direct Orders pharmacy, a pharmacy on a rep's Phoenix
 *     CRM list, or, when neither knows it, the point its address in the distributor sheet leads to. The row
 *     says where it was copied from (`location_source`), so a copy is never taken for a visit;
 *  2. marks it validated once it has both a location and a recognised code;
 *  3. releases the customers' links that waited only for it, and the customer with them.
 *
 * 🔴 It only ever moves `pending` forward. It never releases a rejected or removed link, a link a person
 * holds, one whose pharmacy is in another governorate than its code or more than 4 km from the customer,
 * or a customer a person took back; it never validates a wholesaler, never replaces a location, never
 * marks a photo as taken, and writes nothing to Direct Orders or Phoenix CRM tables. A failure costs the
 * save nothing: the next hour tries again.
 */

import { writeAuditLog } from "@/lib/admin/audit";
import {
  capturedAddressOf,
  hasUsableLocation,
  MARKETING_PHARMACY_ON_RECORD_NOTE,
  MARKETING_PHARMACY_SHEET_LOCATION_NOTE,
  pharmacyCodeIsRecognised,
  pharmacyRecordDistributor,
} from "@/lib/marketing-requests/pharmacy-on-record";
import {
  checkCapturedGovernorate,
  MARKETING_PAST_LIMIT_NOTE,
  MARKETING_PENDING_CUSTOMER_NOTE,
  marketingCustomerHalf,
  marketingPairIsPastLimit,
  marketingPharmacyRecord,
} from "@/lib/marketing-requests/service";
import { MARKETING_MANUAL_HOLD_MARKER } from "@/lib/marketing-requests/types";
import { pharmacyCodeKey } from "@/lib/phoenix-crm/pharmacy-details-rules";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { findPharmacyLocations, type PharmacyCodeOnFile, type PharmacyLocationSource } from "@/lib/venues/pharmacy-location-on-file";
import { isCertainWholesalerVenue } from "@/lib/venues/wholesaler-venue-guard";

type Row = Record<string, unknown>;

const PHARMACY_COLUMNS =
  "id, pharmacy_code, display_name, owner_hr_id, active, merged_into_pharmacy_id, validation_status, validation_notes, evidence_status, captured_latitude, captured_longitude, captured_address, captured_at, location_source";
const CODE_COLUMNS =
  "id, pharmacy_id, distributor_id, normalized_pharmacy_code, reference_id, reference_status, master_match_kind, active";
const LINK_COLUMNS = "id, customer_id, pharmacy_id, distributor_code_id, active, validation_status, validation_notes";
const CUSTOMER_COLUMNS =
  "id, active, merged_into_customer_id, evidence_status, validation_status, validated_by_hr_id, captured_latitude, captured_longitude";

export type PharmacyOnRecordOutcome = {
  displayName: string;
  locationFrom: PharmacyLocationSource | null;
  /** True when this run moved the pharmacy from waiting to validated. */
  markedValidated: boolean;
  pharmacyCode: string | null;
  pharmacyId: string;
  releasedCustomerIds: string[];
  releasedLinkIds: string[];
};

/** Which waiting links of a pharmacy that stands on record are released. Pure, so each refusal is pinned. */
export function planOnRecordReleases(input: {
  codes: ReadonlyArray<Row>;
  customers: ReadonlyArray<Row>;
  links: ReadonlyArray<Row>;
  pharmacy: Row;
  references: ReadonlyArray<Row>;
}): Array<{ customerId: string; linkId: string }> {
  if (!marketingPharmacyRecord(input.pharmacy, input.codes as never).onRecord) return [];
  const customers = new Map(input.customers.map((row) => [String(row.id), row]));
  const codes = new Map(input.codes.map((row) => [String(row.id), row]));
  const references = new Map(input.references.map((row) => [Number(row.id), row]));
  return input.links.flatMap((link) => {
    if (link.active === false || link.validation_status !== "pending" || String(link.pharmacy_id) !== String(input.pharmacy.id)) return [];
    if (String(link.validation_notes ?? "").includes(MARKETING_MANUAL_HOLD_MARKER)) return [];
    const customer = customers.get(String(link.customer_id));
    const code = codes.get(String(link.distributor_code_id ?? ""));
    if (!customer || !code || customer.active === false || customer.merged_into_customer_id || customer.validation_status === "rejected") return [];
    // Pending with a name beside it is a verdict a person took back, whatever photo he has.
    if (customer.validation_status === "pending" && textOrNull(customer.validated_by_hr_id)) return [];
    if (marketingCustomerHalf(customer as never) !== "complete") return [];
    const reference = references.get(Number(code.reference_id ?? 0));
    const governorate = checkCapturedGovernorate({
      capturedAddress: capturedAddressOf(textOrNull(input.pharmacy.captured_address), input.pharmacy.location_source),
      registeredAddress: textOrNull(reference?.raw_pharmacy_address),
      registeredRegion: textOrNull(reference?.raw_region),
    });
    if (governorate.verdict === "disagrees") return [];
    if (marketingPairIsPastLimit({ latitude: customer.captured_latitude, longitude: customer.captured_longitude }, input.pharmacy)) return [];
    return [{ customerId: String(customer.id), linkId: String(link.id) }];
  });
}

/** The link's own note once its pharmacy stands on record: what it waited for goes, where it came from stays. */
export function onRecordLinkNote(existing: unknown): string {
  const kept = String(existing ?? "")
    .replace("Waiting for a complete live photo and location on both the customer and the pharmacy.", "")
    .replace(MARKETING_PENDING_CUSTOMER_NOTE, "")
    .replace(MARKETING_PAST_LIMIT_NOTE, "")
    .replace(/The pharmacy is not validated yet:[^.]*\./g, "")
    .replace(/\s+/g, " ")
    .trim();
  return kept.includes(MARKETING_PHARMACY_ON_RECORD_NOTE) ? kept : [kept, MARKETING_PHARMACY_ON_RECORD_NOTE].filter(Boolean).join(" ");
}

async function readIn(table: string, columns: string, column: string, ids: readonly string[]): Promise<Row[]> {
  const rows: Row[] = [];
  for (const part of chunk(dedupeIds(ids), 100)) {
    const read = await getSupabaseAdmin().from(table).select(columns).in(column, part);
    if (read.error) throw read.error;
    rows.push(...((read.data ?? []) as unknown as Row[]));
  }
  return rows;
}

/** The pharmacies with something waiting: their own validation, a customer's link to them, or the place of a copied point that was removed. */
async function loadWaitingPharmacyIds(): Promise<string[]> {
  const supabase = getSupabaseAdmin();
  const [pharmacies, links, emptied] = await Promise.all([
    supabase.from("marketing_pharmacies").select("id").eq("active", true).eq("validation_status", "pending")
      .not("owner_hr_id", "is", null).is("merged_into_pharmacy_id", null).order("created_at").limit(900),
    supabase.from("marketing_customer_pharmacies").select("pharmacy_id").eq("active", true).eq("validation_status", "pending")
      .order("created_at").limit(900),
    // Google dropped the listing it stood on, so the point went with it and the mark stayed.
    supabase.from("marketing_pharmacies").select("id").eq("active", true).not("location_source", "is", null)
      .is("captured_latitude", null).is("merged_into_pharmacy_id", null).order("created_at").limit(900),
  ]);
  if (pharmacies.error) throw pharmacies.error;
  if (links.error) throw links.error;
  if (emptied.error) throw emptied.error;
  return dedupeIds([
    ...((pharmacies.data ?? []) as Row[]).map((row) => textOrNull(row.id)),
    ...((links.data ?? []) as Row[]).map((row) => textOrNull(row.pharmacy_id)),
    ...((emptied.data ?? []) as Row[]).map((row) => textOrNull(row.id)),
  ]);
}

/**
 * Settles the named pharmacies, or every one still waiting. With `dryRun` it answers what it would do and
 * writes nothing. Throws on a failed read; a write that loses a race to a person is left alone.
 */
export async function validatePharmaciesOnRecord(options: {
  dryRun?: boolean;
  /** How many pharmacies nobody has placed may be looked up from their sheet address in this run. */
  maxPinLookups?: number;
  pharmacyIds?: readonly string[];
  timeBudgetMs?: number;
} = {}): Promise<PharmacyOnRecordOutcome[]> {
  const ids = options.pharmacyIds ? dedupeIds(options.pharmacyIds) : await loadWaitingPharmacyIds();
  if (ids.length === 0) return [];
  const pharmacies = (await readIn("marketing_pharmacies", PHARMACY_COLUMNS, "id", ids))
    .filter((row) => row.active !== false && !row.merged_into_pharmacy_id && row.validation_status !== "rejected"
      && !isCertainWholesalerVenue(textOrNull(row.display_name)));
  const codes = (await readIn("marketing_pharmacy_distributor_codes", CODE_COLUMNS, "pharmacy_id", pharmacies.map((row) => String(row.id))))
    .filter((row) => row.active !== false);
  const codesOf = (pharmacyId: unknown) => codes.filter((row) => row.pharmacy_id === pharmacyId);
  const recognised = (pharmacyId: unknown): PharmacyCodeOnFile[] => codesOf(pharmacyId).flatMap((row) => {
    const distributor = pharmacyRecordDistributor(row.distributor_id);
    const known = pharmacyCodeIsRecognised({
      distributorId: row.distributor_id,
      masterMatchKind: textOrNull(row.master_match_kind),
      referenceStatus: textOrNull(row.reference_status),
    });
    return distributor && known ? [{ distributor, key: pharmacyCodeKey(String(row.normalized_pharmacy_code ?? "")) }] : [];
  });

  const noLocation = pharmacies.filter((row) => !hasUsableLocation(row.captured_latitude, row.captured_longitude));
  const locations = await findPharmacyLocations(
    noLocation.map((row) => ({ codes: recognised(row.id), id: String(row.id) })),
    // A dry run asks Google nothing: an answer is kept, and keeping one is a write.
    { except: "marketing", maxPinLookups: options.dryRun ? 0 : options.maxPinLookups ?? 0 },
  );

  const links = (await readIn("marketing_customer_pharmacies", LINK_COLUMNS, "pharmacy_id", pharmacies.map((row) => String(row.id))))
    .filter((row) => row.active !== false && row.validation_status === "pending");
  const customers = await readIn("marketing_customers", CUSTOMER_COLUMNS, "id", links.map((row) => String(row.customer_id)));
  const references = await readIn(
    "marketing_pharmacy_code_references",
    "id, raw_pharmacy_address, raw_region",
    "id",
    codes.flatMap((row) => (Number(row.reference_id ?? 0) > 0 ? [String(row.reference_id)] : [])),
  );

  const supabase = getSupabaseAdmin();
  const stopAt = Date.now() + (options.timeBudgetMs ?? Number.POSITIVE_INFINITY);
  const outcomes: PharmacyOnRecordOutcome[] = [];
  for (const stored of pharmacies) {
    if (Date.now() >= stopAt) break;
    const now = new Date().toISOString();
    const found = hasUsableLocation(stored.captured_latitude, stored.captured_longitude) ? null : locations.found.get(String(stored.id)) ?? null;
    const fromSheet = found?.source === "distributor_address" || found?.source === "shop_point";
    const notes = fromSheet && !String(stored.validation_notes ?? "").includes(MARKETING_PHARMACY_SHEET_LOCATION_NOTE)
      ? [textOrNull(stored.validation_notes), MARKETING_PHARMACY_SHEET_LOCATION_NOTE].filter(Boolean).join(" ")
      : stored.validation_notes;
    let pharmacy: Row = found
      ? { ...stored, captured_address: found.address ?? stored.captured_address, captured_latitude: found.latitude, captured_longitude: found.longitude, location_source: found.source }
      : stored;
    if (!marketingPharmacyRecord(pharmacy, codesOf(stored.id) as never).onRecord) continue;
    const isWaiting = stored.validation_status === "pending";
    const releases = planOnRecordReleases({ codes: codesOf(stored.id), customers, links, pharmacy, references });
    if (!found && !isWaiting && releases.length === 0) continue;
    const outcome: PharmacyOnRecordOutcome = {
      displayName: textOrNull(stored.display_name) ?? "",
      locationFrom: found?.source ?? null,
      markedValidated: isWaiting,
      pharmacyCode: textOrNull(stored.pharmacy_code),
      pharmacyId: String(stored.id),
      releasedCustomerIds: releases.map((row) => row.customerId),
      releasedLinkIds: releases.map((row) => row.linkId),
    };
    if (options.dryRun) {
      outcomes.push(outcome);
      continue;
    }

    if (found) {
      const write = await supabase
        .from("marketing_pharmacies")
        .update({
          // Nobody stood at a point read from an address, so it carries no capture time.
          captured_at: fromSheet ? null : found.capturedAt ?? now,
          captured_latitude: found.latitude,
          captured_longitude: found.longitude,
          location_source: found.source,
          ...(found.address ? { captured_address: found.address } : {}),
          ...(fromSheet ? { validation_notes: notes } : {}),
          // A location without a photo of its own: never "complete".
          ...(stored.evidence_status === "missing" ? { evidence_status: "pending" } : {}),
          updated_at: now,
        })
        .eq("id", outcome.pharmacyId)
        .is("captured_latitude", null)
        .select("id")
        .maybeSingle();
      if (write.error) throw write.error;
      // Somebody placed it while this ran: theirs stands, and the next run reads it.
      if (!write.data) continue;
      pharmacy = { ...pharmacy, evidence_status: stored.evidence_status === "missing" ? "pending" : stored.evidence_status };
    }
    if (isWaiting) {
      const write = await supabase
        .from("marketing_pharmacies")
        .update({
          updated_at: now,
          validation_notes: pharmacy.evidence_status === "complete" ? textOrNull(notes) : onRecordLinkNote(notes),
          validation_status: "system_validated",
        })
        .eq("id", outcome.pharmacyId)
        .eq("validation_status", "pending")
        .select("id")
        .maybeSingle();
      if (write.error) throw write.error;
      outcome.markedValidated = Boolean(write.data);
    }
    outcome.releasedLinkIds = [];
    outcome.releasedCustomerIds = [];
    for (const release of releases) {
      const link = links.find((row) => row.id === release.linkId) as Row;
      const write = await supabase
        .from("marketing_customer_pharmacies")
        .update({
          updated_at: now,
          validation_notes: pharmacy.evidence_status === "complete" ? link.validation_notes ?? null : onRecordLinkNote(link.validation_notes),
          validation_status: "system_validated",
        })
        .eq("id", release.linkId)
        // A person who ruled on it while this ran wins.
        .eq("validation_status", "pending")
        .select("id")
        .maybeSingle();
      if (write.error) throw write.error;
      if (!write.data) continue;
      outcome.releasedLinkIds.push(release.linkId);
      outcome.releasedCustomerIds.push(release.customerId);
      // A customer with his own live photo and location whose row still reads "pending" is validated with
      // his link, or his approvers are told nobody validated him. Never one a person took back.
      const customer = await supabase
        .from("marketing_customers")
        .update({ updated_at: now, validation_status: "system_validated" })
        .eq("id", release.customerId)
        .eq("validation_status", "pending")
        .eq("evidence_status", "complete")
        .is("validated_by_hr_id", null);
      if (customer.error) throw customer.error;
    }
    await writeAuditLog({
      actorLoginId: null,
      entityId: outcome.pharmacyId,
      entityType: "marketing_pharmacy",
      newValues: {
        locationFrom: outcome.locationFrom,
        markedValidated: outcome.markedValidated,
        pharmacyCode: outcome.pharmacyCode,
        releasedCustomerIds: outcome.releasedCustomerIds,
        releasedLinkIds: outcome.releasedLinkIds,
        source: "marketing_pharmacy_validated_on_record",
      },
      oldValues: { validationStatus: stored.validation_status ?? null },
      summary: `Pharmacy ${outcome.displayName} validated on its record: location and distributor code on file`,
    });
    outcomes.push(outcome);
  }
  const released = dedupeIds(outcomes.flatMap((row) => row.releasedCustomerIds));
  if (released.length > 0 && !options.dryRun) {
    // A customer validated here is validated in Direct Orders too, and so is his pharmacy: on its photo, or
    // on its code and location when it has none (owner, 2026-12-15). Never throws.
    const { syncMarketingValidationToDirectOrdersQuietly } = await import("@/lib/marketing-requests/direct-order-venue-sync");
    await syncMarketingValidationToDirectOrdersQuietly(released);
  }
  return outcomes;
}

/** One lookup answers in about a second; a form with several unplaced pharmacies leaves the rest to the hour. */
const SAVE_PIN_LOOKUPS = 1;

/** The same for a save's own pharmacies: never throws, and answers the links it released. */
export async function validatePharmaciesOnRecordQuietly(pharmacyIds: readonly string[]): Promise<Set<string>> {
  if (pharmacyIds.length === 0) return new Set();
  try {
    const outcomes = await validatePharmaciesOnRecord({ maxPinLookups: SAVE_PIN_LOOKUPS, pharmacyIds });
    return new Set(outcomes.flatMap((row) => row.releasedLinkIds));
  } catch (error) {
    console.error("[marketing-pharmacy-on-record] the pharmacies of this save were not settled; the hourly pass will cover them", error);
    return new Set();
  }
}
