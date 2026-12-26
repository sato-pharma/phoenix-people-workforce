/**
 * Phoenix CRM — the read behind "Go to the sign" (`../sign-spot.ts`): one photo, asked when it is opened.
 *
 * 🔴 THE COMPANY'S PLACE CHECKS ALONE (`readsCompanyPlaceChecks`: the Super Admin and the SFE Manager). To a
 * rep it would say his photo had been read, and golden rule #1 forbids that; to a district manager's board it
 * would add a reading his screen does not carry. Everyone else is answered null, never a refusal: the photo
 * opens exactly as it did.
 */

import type { PhotoPart } from "@/components/ui/photo-zoom-to-part";
import { parseListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { readsCompanyPlaceChecks, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { throwIfError } from "@/lib/phoenix-crm/server/db";
import { photoReachOf } from "@/lib/phoenix-crm/server/photos";
import { signSpotOf } from "@/lib/phoenix-crm/sign-spot";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export async function loadSignSpot(viewer: PhoenixCrmViewer, rawPath: unknown): Promise<PhotoPart | null> {
  const path = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!path || !readsCompanyPlaceChecks(viewer) || !photoReachOf(viewer)(path)) return null;

  const supabase = getSupabaseAdmin();
  // One photo is one place's or one building's (both tables keep it unique); a customer seated in a
  // building carries the building's photo, whose sign names the building.
  const [place, building] = await Promise.all([
    supabase
      .from("phoenix_crm_places")
      .select("signboard_check, customer:phoenix_crm_customers!inner(name, list_type)")
      .eq("photo_path", path)
      .is("shared_place_id", null)
      .limit(1)
      .maybeSingle(),
    supabase.from("phoenix_crm_shared_places").select("name, signboard_check").eq("photo_path", path).limit(1).maybeSingle(),
  ]);
  throwIfError(building.error);
  if (building.data) {
    const row = building.data as { name: string | null; signboard_check: unknown };
    return signSpotOf(row.signboard_check, { kind: "building", name: row.name });
  }
  throwIfError(place.error);
  if (!place.data) return null;
  const row = place.data as unknown as { signboard_check: unknown; customer: { name: string | null; list_type: string | null } | null };
  return signSpotOf(row.signboard_check, { kind: "customer", listType: parseListType(row.customer?.list_type), name: row.customer?.name ?? null });
}
