// Recruitment — which place each job post with a QR code is posted in.
//
// A CV from a QR code carries the POST's own code (PX-Q…), not the place's. Every count by place reads its
// codes through here first, so a CV from a Facebook group's poster still counts for that group.

import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import { normalizeChannelCode } from "@/lib/recruitment/outreach/channel-code";
import { fetchAllRows } from "@/lib/supabase/paginated";

/** Every advert's code, with the code of the place it is posted in. */
export async function loadAdvertPlaces(): Promise<Map<string, string>> {
  const rows = await fetchAllRows<Record<string, unknown>>(() => recruitmentDb().from("ats_job_post_adverts").select("code,channel_code"), "code");
  return new Map(rows.map((row) => [String(row.code ?? ""), String(row.channel_code ?? "")] as const));
}

/** The place's code behind any stored code: an advert gives its place, a place gives itself. */
export function placeCodeOf(code: string | null | undefined, adverts: ReadonlyMap<string, string>): string | null {
  const normal = normalizeChannelCode(textOrNull(code));
  return normal === null ? null : (adverts.get(normal) ?? normal);
}
