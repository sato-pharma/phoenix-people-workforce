import { employeeRegionFields, resolveRegionByIds } from "@/lib/employees/region-resolver";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * THE TEAM A PERSON BELONGS TO: THE ONE ACTIVE TEAM ON THEIR OWN AREA THAT CARRIES THEIR REGION'S NAME.
 *
 * Measured on production 31 Dec 2026, over every active employee who has a team: 123 of 123 follow it, reps,
 * district, regional and national managers and head office alike, and no area offers two answers. A manager's
 * area IS his region, so the same sentence covers him (`manager-area-region.ts` checks that half every night).
 *
 * Both halves matter. Several teams on one area are named for different regions, and a region's name is also
 * carried by teams that hang off its reps' areas, so the area alone or the name alone picks a wrong one.
 */

export type RegionTeamRow = { id: number; name: string | null };

const nameKey = (value: string | null | undefined) => String(value ?? "").trim().toLowerCase();

/** The area's team for this region, or null when none, or more than one, carries the name: never a guess. */
export function pickRegionTeam(teamsOnTheArea: readonly RegionTeamRow[], regionName: string | null | undefined): number | null {
  const region = nameKey(regionName);
  if (!region) return null;
  const named = teamsOnTheArea.filter((team) => nameKey(team.name) === region);
  return named.length === 1 ? named[0].id : null;
}

/**
 * The team for somebody hired onto this line and area. The region is worked out the way `upsertEmployee` writes
 * it on the record (line and area first, the typed name only when they name no sales seat), so the team and the
 * region on one record cannot disagree. Throws when the teams cannot be read; null means there is no single answer.
 */
export async function regionTeamIdFor(seat: { areaId: number | null; lineId: number | null; regionName: string | null }): Promise<number | null> {
  if (!seat.areaId) return null;
  const region = employeeRegionFields(await resolveRegionByIds(seat.lineId, seat.areaId), seat.regionName);
  const { data, error } = await getSupabaseAdmin().from("teams").select("id,name").eq("area_id", seat.areaId).eq("is_active", true);
  if (error) throw new Error(`The area's teams could not be read: ${error.message}`);
  return pickRegionTeam((data ?? []) as RegionTeamRow[], region.region_name);
}
