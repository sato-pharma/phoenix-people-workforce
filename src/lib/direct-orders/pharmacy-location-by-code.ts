/**
 * Where a distributor code stands, from the pharmacies the direct-order desk has verified.
 *
 * Read for Marketing's pharmacy record (owner, 2026-12-15: a pharmacy "in our database with location and
 * ibn sina or pos code" is validated). These tables belong to Direct Orders, so the read lives here and
 * Marketing calls it. It only READS.
 */

import { getSupabaseAdmin } from "@/lib/supabase/server";

export type DirectOrderCodeLocation = {
  address: string | null;
  capturedAt: string | null;
  customerCode: string;
  distributorCode: string;
  latitude: number;
  longitude: number;
  pharmacyId: string;
};

type Row = Record<string, unknown>;

const VALIDATED_CLAIM = ["matched_existing", "approved_new"];

/**
 * Every located claim of every verified, active pharmacy that holds one of these customer codes. The code
 * comes back as stored, so the caller compares it under its own key; a claim with no location is left out.
 */
export async function readDirectOrderLocationsByCustomerCode(
  customerCodes: readonly string[],
): Promise<DirectOrderCodeLocation[]> {
  const wanted = [...new Set(customerCodes.map((code) => code.trim()).filter(Boolean))];
  if (wanted.length === 0) return [];
  const supabase = getSupabaseAdmin();
  // In parts: Customer Validation asks for a whole area's codes at once, more than one address line may carry.
  const parts = Array.from({ length: Math.ceil(wanted.length / 200) }, (_, index) => wanted.slice(index * 200, index * 200 + 200));
  const codeRows = (await Promise.all(parts.map(async (part) => {
    const codes = await supabase
      .from("direct_order_pharmacy_distributor_codes")
      .select("pharmacy_id, distributor_code, customer_code")
      .in("customer_code", part);
    if (codes.error) throw codes.error;
    return (codes.data ?? []) as Row[];
  }))).flat();
  const pharmacyIds = [...new Set(codeRows.map((row) => String(row.pharmacy_id ?? "")).filter(Boolean))];
  if (pharmacyIds.length === 0) return [];
  const [pharmacies, claims] = await Promise.all([
    supabase
      .from("direct_order_pharmacies")
      .select("id")
      .in("id", pharmacyIds)
      .eq("active", true)
      .eq("verification_status", "verified")
      .is("merged_into_pharmacy_id", null),
    supabase
      .from("direct_order_pharmacy_validations")
      .select("pharmacy_id, captured_latitude, captured_longitude, captured_address, captured_at")
      .in("pharmacy_id", pharmacyIds)
      .in("status", VALIDATED_CLAIM)
      .not("captured_latitude", "is", null)
      .not("captured_longitude", "is", null),
  ]);
  if (pharmacies.error) throw pharmacies.error;
  if (claims.error) throw claims.error;
  const verified = new Set(((pharmacies.data ?? []) as Row[]).map((row) => String(row.id)));
  return codeRows
    .filter((row) => verified.has(String(row.pharmacy_id)))
    .flatMap((row) =>
      ((claims.data ?? []) as Row[])
        .filter((claim) => String(claim.pharmacy_id) === String(row.pharmacy_id))
        .map((claim) => ({
          address: typeof claim.captured_address === "string" && claim.captured_address.trim() ? claim.captured_address.trim() : null,
          capturedAt: typeof claim.captured_at === "string" ? claim.captured_at : null,
          customerCode: String(row.customer_code ?? ""),
          distributorCode: String(row.distributor_code ?? ""),
          latitude: Number(claim.captured_latitude),
          longitude: Number(claim.captured_longitude),
          pharmacyId: String(row.pharmacy_id),
        })));
}
