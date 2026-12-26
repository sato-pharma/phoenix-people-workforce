import type { AccessContext } from "@/lib/auth/permissions";
import { assessCaptureTrust, type CaptureFix } from "@/lib/evidence/capture-trust";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  listDirectOrderPharmacyValidations,
  type DirectOrderValidationRow,
  type DirectOrderValidationStatus,
} from "@/lib/direct-orders/pharmacy-validation";
import { automaticVenueDecisionMethod } from "@/lib/direct-orders/venue-record-validation";

import { assertVerifiedCapturesAccess } from "./access";
import { loadDirectOrderDistributorCodes } from "./distributor-codes";
import { employeeName, employeeTitle, loadEmployeesWithManagers, resolveManager } from "./employee-lookup";
import { buildCaptureLocation } from "./location";
import type { VerifiedDirectOrderCaptureRow } from "./types";

// ─────────────────────────────────────────────────────────────────────────────
// The Direct Orders tab of the Verified Captures gallery.
//
// A direct-order pharmacy is verified when the desk decided it real — `approved_new` (genuinely new,
// given a code) or `matched_existing` (it existed under another spelling). SCOPE, owner's choice
// 2026-09-24: the FIELD lane (live photo + GPS) and the INVOICE lane (a distributor invoice, no
// photo/GPS), but NOT catalogue-directory pharmacies — those were never captured in the field, carry
// no photo and no location, and so have nothing to show on a captures gallery. Catalogue pharmacies
// have no validation row at all, so filtering to the two decided lanes excludes them for free.
//
// Reuses `listDirectOrderPharmacyValidations`, which already signs the photo, invoice and licence
// URLs and resolves the requester's name and the pin. All this loader adds is the district manager
// (the requester's manager) and the row shape the gallery renders.
// ─────────────────────────────────────────────────────────────────────────────

const VERIFIED_STATUSES: DirectOrderValidationStatus[] = ["approved_new", "matched_existing"];

export async function listVerifiedDirectOrderCaptures(
  access: AccessContext,
): Promise<VerifiedDirectOrderCaptureRow[]> {
  assertVerifiedCapturesAccess(access);

  // Both of this page's readers, the Super Admin and the SFE Manager, see every lane. Ask with no
  // status filter and keep the two decided-real statuses ourselves, so a future third status cannot
  // silently slip onto the tab.
  const validations = await listDirectOrderPharmacyValidations(access, { gallery: true });
  const verified = validations.filter((row) => VERIFIED_STATUSES.includes(row.status));
  if (verified.length === 0) return [];

  const supabase = getSupabaseAdmin();
  const requesterHrIds = verified.map((row) => row.requestedByHrId);
  const decidedByHrIds = verified.map((row) => row.decidedByHrId);
  const validationIds = [...new Set(verified.map((row) => row.id).filter(Boolean))];
  const pharmacyIds = [...new Set(verified.map((row) => row.pharmacyId).filter(Boolean))];
  const keptRecords = await loadKeptRecords(pharmacyIds, supabase);
  const [directory, distributorCodes, capturedByValidation, geographyByPharmacy] = await Promise.all([
    loadEmployeesWithManagers([...requesterHrIds, ...decidedByHrIds], supabase),
    loadDirectOrderDistributorCodes(
      verified.map((row) => keptRecords.get(row.pharmacyId)?.id ?? row.pharmacyId),
      supabase,
    ),
    // The rich captured-address blob ("… Egypt · Brick X · Area Y · Region Z") is not on the shared
    // validation row, so read it here keyed by validation id.
    loadCapturedAddresses(validationIds, supabase),
    // The pharmacy's own free-text address and its resolved brick/area, for the fallback when a
    // capture carried no reverse-geocoded blob.
    loadPharmacyGeography(pharmacyIds, supabase),
  ]);

  return verified.map((row) => {
    const manager = resolveManager(directory, row.requestedByHrId);
    const geography = geographyByPharmacy.get(row.pharmacyId);
    const settledBy = settledAutomaticallyBy(row);
    const kept = keptRecords.get(row.pharmacyId);
    const pharmacyId = kept?.id ?? row.pharmacyId;
    const phoenixCode = kept ? kept.code : row.phoenixPharmacyCode;
    return {
      id: row.id,
      pharmacyId,
      pharmacyName: kept?.name ?? row.pharmacyName,
      pharmacyCode: phoenixCode && phoenixCode !== "—" ? phoenixCode : null,
      route: row.validationRoute,
      repHrId: row.requestedByHrId || null,
      repName: row.requestedByName || null,
      repTitle: employeeTitle(directory, row.requestedByHrId),
      managerHrId: manager.hrId,
      managerName: manager.name,
      managerTitle: manager.title,
      verifiedAt: row.decidedAt,
      verifiedByName: settledBy ? "Automatic" : employeeName(directory, row.decidedByHrId),
      verifiedByTitle: settledBy ?? employeeTitle(directory, row.decidedByHrId),
      photoUrl: row.photoUrl,
      invoiceUrl: row.invoiceUrl,
      invoiceIsPdf: row.invoiceContentType === "application/pdf",
      licenseUrl: row.licenseUrl,
      location: buildCaptureLocation({
        latitude: row.capturedLatitude,
        longitude: row.capturedLongitude,
        capturedAddress: capturedByValidation.get(row.id)?.capturedAddress ?? null,
        rawFallback: geography?.pharmacyAddress ?? row.claimedAddress ?? null,
        brick: geography?.brick ?? null,
        area: geography?.area ?? null,
      }),
      distributorCodes: distributorCodes.get(pharmacyId) ?? [],
      photoTrust: assessCaptureTrust({
        locationFix: {
          capturedAt: capturedByValidation.get(row.id)?.locationCapturedAt ?? null,
          latitude: row.capturedLatitude,
          longitude: row.capturedLongitude,
        },
        photoFix: capturedByValidation.get(row.id)?.photoFix ?? null,
      }),
    } satisfies VerifiedDirectOrderCaptureRow;
  });
}

/**
 * How a capture nobody decided by hand was settled, as a line of its own; null when a person decided it.
 * An invoice is always read by a person, so one with no name on it stays unnamed.
 */
function settledAutomaticallyBy(row: DirectOrderValidationRow): string | null {
  if (row.decidedByHrId || row.validationRoute === "invoice") return null;
  const method = automaticVenueDecisionMethod(row.decisionNotes);
  return method.charAt(0).toUpperCase() + method.slice(1);
}

const CHUNK = 200;

/** captured_address per validation id — the rich reverse-geocoded blob the field app stored. */
async function loadCapturedAddresses(
  validationIds: readonly string[],
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, ValidationCaptureDetail>> {
  const byId = new Map<string, ValidationCaptureDetail>();
  for (let index = 0; index < validationIds.length; index += CHUNK) {
    const { data, error } = await supabase
      .from("direct_order_pharmacy_validations")
      // photo_* are the PHOTO’s own fix, added 2026-09-29 and distinct from captured_* beside
      // them, which is the pin. NULL on every row written before that date - not measured, never
      // “same place”. See src/lib/evidence/capture-trust.ts.
      .select("id, captured_address, captured_at, photo_captured_at, photo_latitude, photo_longitude, photo_accuracy_meters")
      .in("id", validationIds.slice(index, index + CHUNK));
    if (error) throw error;
    type Row = {
      captured_address: string | null;
      captured_at: string | null;
      id: string;
      photo_accuracy_meters: number | string | null;
      photo_captured_at: string | null;
      photo_latitude: number | string | null;
      photo_longitude: number | string | null;
    };
    for (const row of (data ?? []) as Row[]) {
      byId.set(String(row.id), {
        capturedAddress: row.captured_address,
        locationCapturedAt: row.captured_at,
        photoFix: {
          accuracyMeters: coordinate(row.photo_accuracy_meters),
          capturedAt: row.photo_captured_at,
          latitude: coordinate(row.photo_latitude),
          longitude: coordinate(row.photo_longitude),
        },
      });
    }
  }
  return byId;
}

/** What one validation row contributes: its pin’s address and time, and the PHOTO’s own fix. */
type ValidationCaptureDetail = {
  capturedAddress: string | null;
  locationCapturedAt: string | null;
  photoFix: CaptureFix;
};

/** `double precision` arrives as a number or a string depending on the driver path. */
function coordinate(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

type KeptRecord = { id: string; name: string | null; code: string | null };

/**
 * The record a merged pharmacy was merged INTO, keyed by the merged one's id; a pharmacy never merged is absent.
 *
 * A merge switches the copy off and leaves its validation photo on it, while the codes stay on the kept record,
 * so the photo read "no code" (owner, 26 Dec 2026, "Show their codes"). The photo belongs to the kept pharmacy.
 */
async function loadKeptRecords(
  pharmacyIds: readonly string[],
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, KeptRecord>> {
  type PharmacyRow = {
    id: string;
    merged_into_pharmacy_id: string | null;
    pharmacy_name: string | null;
    phoenix_pharmacy_code: string | null;
  };
  const byId = new Map<string, PharmacyRow>();
  // A kept record can itself have been merged later, so follow the links until every one is read.
  let wanted = [...pharmacyIds];
  while (wanted.length > 0) {
    const next = new Set<string>();
    for (let index = 0; index < wanted.length; index += CHUNK) {
      const { data, error } = await supabase
        .from("direct_order_pharmacies")
        .select("id, pharmacy_name, phoenix_pharmacy_code, merged_into_pharmacy_id")
        .in("id", wanted.slice(index, index + CHUNK));
      if (error) throw error;
      for (const row of (data ?? []) as PharmacyRow[]) {
        byId.set(row.id, row);
        if (row.merged_into_pharmacy_id) next.add(row.merged_into_pharmacy_id);
      }
    }
    wanted = [...next].filter((id) => !byId.has(id));
  }

  const keptById = new Map<string, KeptRecord>();
  for (const id of pharmacyIds) {
    const seen = new Set([id]);
    let kept = byId.get(id);
    while (kept?.merged_into_pharmacy_id && !seen.has(kept.merged_into_pharmacy_id)) {
      const target = byId.get(kept.merged_into_pharmacy_id);
      if (!target) break;
      seen.add(target.id);
      kept = target;
    }
    if (kept && kept.id !== id) keptById.set(id, { id: kept.id, name: kept.pharmacy_name, code: kept.phoenix_pharmacy_code });
  }
  return keptById;
}

type PharmacyGeography = { pharmacyAddress: string | null; brick: string | null; area: string | null };

/**
 * A direct-order pharmacy's own address and its resolved brick/area NAMES, for the fallback when a
 * capture carried no reverse-geocoded blob to parse. Names never codes: `brick_id` resolves through
 * `source_of_sales_bricks` and `area_code` through `areas`.
 */
async function loadPharmacyGeography(
  pharmacyIds: readonly string[],
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, PharmacyGeography>> {
  const byPharmacy = new Map<string, PharmacyGeography>();
  if (pharmacyIds.length === 0) return byPharmacy;

  type PharmacyRow = {
    id: string;
    pharmacy_address: string | null;
    brick_id: string | null;
    area_code: string | null;
  };
  const rows: PharmacyRow[] = [];
  for (let index = 0; index < pharmacyIds.length; index += CHUNK) {
    const { data, error } = await supabase
      .from("direct_order_pharmacies")
      .select("id, pharmacy_address, brick_id, area_code")
      .in("id", pharmacyIds.slice(index, index + CHUNK));
    if (error) throw error;
    rows.push(...((data ?? []) as PharmacyRow[]));
  }

  const brickIds = [...new Set(rows.map((row) => row.brick_id).filter((v): v is string => Boolean(v)))];
  const areaCodes = [...new Set(rows.map((row) => row.area_code).filter((v): v is string => Boolean(v)))];

  const [brickNames, areaNames] = await Promise.all([
    loadBrickNames(brickIds, supabase),
    loadAreaNames(areaCodes, supabase),
  ]);

  for (const row of rows) {
    byPharmacy.set(row.id, {
      pharmacyAddress: row.pharmacy_address,
      brick: row.brick_id ? brickNames.get(row.brick_id) ?? null : null,
      area: row.area_code ? areaNames.get(row.area_code) ?? null : null,
    });
  }
  return byPharmacy;
}

async function loadBrickNames(
  brickIds: readonly string[],
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (let index = 0; index < brickIds.length; index += CHUNK) {
    const { data, error } = await supabase
      .from("source_of_sales_bricks")
      .select("brick_id, brick_name")
      .in("brick_id", brickIds.slice(index, index + CHUNK));
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ brick_id: string | null; brick_name: string | null }>) {
      if (row.brick_id && row.brick_name && !names.has(row.brick_id)) names.set(row.brick_id, row.brick_name);
    }
  }
  return names;
}

async function loadAreaNames(
  areaCodes: readonly string[],
  supabase: ReturnType<typeof getSupabaseAdmin>,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (let index = 0; index < areaCodes.length; index += CHUNK) {
    const { data, error } = await supabase
      .from("areas")
      .select("code, name")
      .in("code", areaCodes.slice(index, index + CHUNK));
    if (error) throw error;
    for (const row of (data ?? []) as Array<{ code: string | null; name: string | null }>) {
      if (row.code && row.name) names.set(row.code, row.name);
    }
  }
  return names;
}
