/** Keeps the Drug Authority location codes a confirmed sales file carried, for the pharmacy register. */

import { logWarning } from "@/lib/observability/log";
import { locationCodesOf } from "@/lib/pharmacy-register/location-code";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/** 🔴 It never fails an import: the sales are already saved, and what it could not keep the next file brings again. */
export async function keepLocationCodes(rows: Parameters<typeof locationCodesOf>[0]): Promise<number> {
  try {
    const codes = locationCodesOf(rows);
    const seenAt = new Date().toISOString();
    for (let at = 0; at < codes.length; at += 500) {
      const { error } = await getSupabaseAdmin()
        .from("pharmacy_register_location_codes")
        .upsert(codes.slice(at, at + 500).map(({ company, codeKey, locationCode }) => ({ company, code_key: codeKey, location_code: locationCode, last_seen_at: seenAt })), { onConflict: "company,code_key,location_code" });
      if (error) throw error;
    }
    return codes.length;
  } catch (error) {
    logWarning("The location codes of a sales file were not kept", { error, labels: { event: "location_codes_not_kept" } });
    return 0;
  }
}
