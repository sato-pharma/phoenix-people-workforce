/**
 * Direct-order and marketing pharmacies by place and by Sato code — read for Phoenix CRM's customer potential
 * (owner, 13 Dec 2026), which links a PM customer to the pharmacies near his clinic.
 *
 * WHY THIS FILE IS HERE AND NOT IN PHOENIX CRM. Outside its own tables Phoenix CRM's server code reads only the
 * organogram, people's names and the product list (`tests/phoenix-crm-boundary.test.ts`). These tables belong to
 * Direct Orders and Marketing, so their reads live in this domain and Phoenix CRM calls them — the same way it
 * reads the call rate from `src/lib/crm` and the targets from `src/lib/sales`.
 *
 * Every function here only READS. Phoenix never makes or changes a Sato code: the direct-order desk does.
 */

import { isUuid } from "@/lib/http/uuid";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export type SightingBox = { minLat: number; maxLat: number; minLon: number; maxLon: number };

/** `validated`: the evidence gate, SFE or an administrator cleared it; one still pending or rejected is not. */
export type MarketingPharmacyPoint = { id: string; name: string; lat: number; lon: number; validated: boolean; nursery: boolean };

export type DirectOrderValidationPoint = {
  pharmacyId: string;
  claimedName: string;
  capturedLat: number | null;
  capturedLon: number | null;
  photoLat: number | null;
  photoLon: number | null;
};

/** `verified`: the direct-order desk's own standing, never waiting for review or rejected. */
export type DirectOrderPharmacyRef = { id: string; name: string; code: string; verified: boolean; nursery: boolean };

export type DirectOrderPharmacyByCode =
  | { status: "missing" }
  | { status: "merged"; intoCode: string | null }
  | { status: "inactive" }
  | { status: "active"; id: string };

type Row = Record<string, unknown>;

const DIRECT_ORDER_VALIDATED = ["matched_existing", "approved_new"];
const MARKETING_VALIDATED = new Set(["system_validated", "sfe_validated", "admin_approved"]);

/** The read's own error is thrown as it came, so the calling route maps it exactly as it maps any other read. */
function fail(error: unknown): void {
  if (error) throw error;
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The active, unmerged marketing pharmacies captured inside the box. A box about 3 km across holds tens, so the read is not paged. */
export async function readMarketingPharmaciesInBox(box: SightingBox): Promise<MarketingPharmacyPoint[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("marketing_pharmacies")
    .select("id, display_name, captured_latitude, captured_longitude, validation_status, venue_type")
    .eq("active", true)
    .is("merged_into_pharmacy_id", null)
    .gte("captured_latitude", box.minLat)
    .lte("captured_latitude", box.maxLat)
    .gte("captured_longitude", box.minLon)
    .lte("captured_longitude", box.maxLon);
  fail(error);
  return ((data ?? []) as Row[]).map((row) => ({
    id: String(row.id),
    name: String(row.display_name ?? ""),
    lat: Number(row.captured_latitude),
    lon: Number(row.captured_longitude),
    validated: MARKETING_VALIDATED.has(String(row.validation_status ?? "")),
    nursery: row.venue_type === "nursery",
  }));
}

/**
 * The validated direct-order pharmacy claims whose captured reading OR photo falls inside the box. The two are
 * read apart because either can stand inside while the other stands out; a claim found by both comes back twice,
 * and the caller keeps one per pharmacy.
 */
export async function readDirectOrderValidationsInBox(box: SightingBox): Promise<DirectOrderValidationPoint[]> {
  const supabase = getSupabaseAdmin();
  const columns = "pharmacy_id, claimed_pharmacy_name, captured_latitude, captured_longitude, photo_latitude, photo_longitude";
  const [byCapture, byPhoto] = await Promise.all([
    supabase
      .from("direct_order_pharmacy_validations")
      .select(columns)
      .in("status", DIRECT_ORDER_VALIDATED)
      .gte("captured_latitude", box.minLat)
      .lte("captured_latitude", box.maxLat)
      .gte("captured_longitude", box.minLon)
      .lte("captured_longitude", box.maxLon),
    supabase
      .from("direct_order_pharmacy_validations")
      .select(columns)
      .in("status", DIRECT_ORDER_VALIDATED)
      .gte("photo_latitude", box.minLat)
      .lte("photo_latitude", box.maxLat)
      .gte("photo_longitude", box.minLon)
      .lte("photo_longitude", box.maxLon),
  ]);
  fail(byCapture.error);
  fail(byPhoto.error);
  return [...((byCapture.data ?? []) as Row[]), ...((byPhoto.data ?? []) as Row[])].map((row) => ({
    pharmacyId: String(row.pharmacy_id ?? ""),
    claimedName: String(row.claimed_pharmacy_name ?? ""),
    capturedLat: numberOrNull(row.captured_latitude),
    capturedLon: numberOrNull(row.captured_longitude),
    photoLat: numberOrNull(row.photo_latitude),
    photoLon: numberOrNull(row.photo_longitude),
  }));
}

/** The direct-order pharmacy each marketing pharmacy IS, through the venue link the transfer saved. */
export async function readMarketingDirectOrderVenues(marketingPharmacyIds: ReadonlyArray<string>): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (marketingPharmacyIds.length === 0) return result;
  const { data, error } = await getSupabaseAdmin()
    .from("marketing_pharmacy_direct_order_venues")
    .select("marketing_pharmacy_id, direct_order_pharmacy_id")
    .in("marketing_pharmacy_id", [...marketingPharmacyIds]);
  fail(error);
  for (const row of (data ?? []) as Row[]) result.set(String(row.marketing_pharmacy_id), String(row.direct_order_pharmacy_id));
  return result;
}

/**
 * The direct-order pharmacies by id, each with its Sato code — a pharmacy merged into another stands as the one
 * it was merged into, and an inactive one or one with no code yet is left out.
 */
export async function loadDirectOrderPharmacyRefs(ids: ReadonlyArray<string>): Promise<Map<string, DirectOrderPharmacyRef>> {
  const result = new Map<string, DirectOrderPharmacyRef>();
  const wanted = ids.filter((id) => isUuid(id));
  if (wanted.length === 0) return result;
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("direct_order_pharmacies")
    .select("id, pharmacy_name, phoenix_pharmacy_code, active, verification_status, venue_type, merged_into_pharmacy_id")
    .in("id", wanted);
  fail(error);
  const rows = (data ?? []) as Row[];
  const mergedTargets = rows.map((row) => textOrNull(row.merged_into_pharmacy_id)).filter((id): id is string => Boolean(id));
  const targets = new Map<string, Row>();
  if (mergedTargets.length > 0) {
    const merged = await supabase.from("direct_order_pharmacies").select("id, pharmacy_name, phoenix_pharmacy_code, active, verification_status, venue_type").in("id", mergedTargets);
    fail(merged.error);
    for (const row of (merged.data ?? []) as Row[]) targets.set(String(row.id), row);
  }
  for (const row of rows) {
    const target = textOrNull(row.merged_into_pharmacy_id) ? targets.get(String(row.merged_into_pharmacy_id)) : row;
    if (!target || target.active === false) continue;
    const code = textOrNull(target.phoenix_pharmacy_code);
    if (!code) continue;
    result.set(String(row.id), {
      id: String(target.id),
      name: String(target.pharmacy_name ?? ""),
      code,
      verified: target.verification_status === "verified",
      nursery: target.venue_type === "nursery",
    });
  }
  return result;
}

/** The direct-order pharmacy holding this Sato code, and whether it can be used: missing, merged (into which code), inactive or active. */
export async function findDirectOrderPharmacyByCode(code: string): Promise<DirectOrderPharmacyByCode> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("direct_order_pharmacies").select("id, active, merged_into_pharmacy_id").eq("phoenix_pharmacy_code", code).maybeSingle();
  fail(error);
  const found = data as Row | null;
  if (!found) return { status: "missing" };
  if (textOrNull(found.merged_into_pharmacy_id)) {
    const target = await supabase.from("direct_order_pharmacies").select("phoenix_pharmacy_code").eq("id", String(found.merged_into_pharmacy_id)).maybeSingle();
    fail(target.error);
    return { status: "merged", intoCode: textOrNull((target.data as Row | null)?.phoenix_pharmacy_code) };
  }
  if (found.active === false) return { status: "inactive" };
  return { status: "active", id: String(found.id) };
}

export type DirectOrderDistributorCodeRow = { distributorCode: string; customerCode: string };

/**
 * Each direct-order pharmacy's distributor codes as the desk holds them (`direct_order_pharmacy_distributor_codes`),
 * by pharmacy id. Phoenix CRM puts the Pharma Overseas and Ibn Sina ones on a linked pharmacy the moment its Sato
 * code is on it (owner, 13 Dec 2026: "the system identify this pharmacy distributor code and put it"). A pharmacy
 * with none comes back with an empty list. One pharmacy holds a handful, so the read is not paged.
 */
export async function readDirectOrderDistributorCodes(pharmacyIds: ReadonlyArray<string>): Promise<Map<string, DirectOrderDistributorCodeRow[]>> {
  const result = new Map<string, DirectOrderDistributorCodeRow[]>();
  const wanted = [...new Set(pharmacyIds.filter((id) => isUuid(id)))];
  for (const id of wanted) result.set(id, []);
  if (wanted.length === 0) return result;
  const { data, error } = await getSupabaseAdmin()
    .from("direct_order_pharmacy_distributor_codes")
    .select("pharmacy_id, distributor_code, customer_code")
    .in("pharmacy_id", wanted);
  fail(error);
  for (const row of (data ?? []) as Row[]) {
    const distributorCode = textOrNull(row.distributor_code);
    const customerCode = textOrNull(row.customer_code);
    if (!distributorCode || !customerCode) continue;
    result.get(String(row.pharmacy_id))?.push({ distributorCode, customerCode });
  }
  return result;
}
