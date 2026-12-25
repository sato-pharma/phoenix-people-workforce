import { hrIdForStorage } from "@/lib/hr-id";
import { nearestCare, type CareKind, type NearbyCare } from "@/lib/medical-insurance/nearest-care";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * - `not_covered`: nobody on the register carries that HR id.
 * - `no_home`: their record holds no home we can place.
 * - `ok`: the nearest places. `confirmed` is false when the home was placed from an imported address nobody has
 *   checked, so the distance is a guide.
 */
export type NearestCareAnswer =
  | { places: []; status: "no_home" | "not_covered" }
  | { confirmed: boolean; places: NearbyCare[]; status: "ok" };

export async function loadNearestCare(employeeHrId: string, kind: CareKind): Promise<NearestCareAnswer> {
  const hrId = hrIdForStorage(employeeHrId);
  if (!hrId) return { places: [], status: "not_covered" };
  const supabase = getSupabaseAdmin();
  const [cover, home] = await Promise.all([
    supabase.from("medical_insurance_members").select("id").eq("hr_id", hrId).eq("member_type", "employee").limit(1),
    supabase.from("employee_locations").select("residence_latitude,residence_longitude,geocode_status").eq("employee_hr_id", hrId).limit(1),
  ]);
  if (cover.error) throw cover.error;
  if (home.error) throw home.error;
  if (!cover.data?.length) return { places: [], status: "not_covered" };
  const row = home.data?.[0];
  if (typeof row?.residence_latitude !== "number" || typeof row.residence_longitude !== "number") return { places: [], status: "no_home" };
  return {
    confirmed: row.geocode_status === "success",
    places: nearestCare({ lat: row.residence_latitude, lng: row.residence_longitude }, kind),
    status: "ok",
  };
}
