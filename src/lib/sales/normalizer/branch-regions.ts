import { isFiledOnAnotherBrick, placeKey } from "@/lib/sales/normalizer/address-brick";
import type { BrickRef, Crosswalks } from "@/lib/sales/normalizer/types";

// RAMCO'S BRANCH SAYS WHICH CITY A SHARED DISTRICT NAME MEANS (owner, 25 Dec 2026: "Read Ramco's branch").
// Ramco prints the branch that delivered (فرع) beside its district (منطقة). The district alone is one label for
// the whole country, so "الابراهيمية" on an "الإسكندرية شرق" row was filed in Sharkia 1, "رشدي 1" in Down town and
// "الضاهرية" in Dakahlia 1: 20 Alexandria pharmacies were moved back by hand that night.
//
// The branch never PLACES a pharmacy. It only refuses a label that points outside its zone. Then the pharmacy's
// saved brick stands when it is inside the zone, else the one brick of the same name there, else the address, else
// the saved brick, else review. An owner ruling and an in-zone label are read exactly as before.
//
// The zones hold every region the branch delivered to on production (913 pharmacy lines, Aug 2025 to Nov 2026).
// The key-account and tender desks deliver anywhere, so they are left out and their labels are read as before.
const RAMCO_ZONES: ReadonlyArray<[branches: string[], regions: string[]]> = [
  [["الإسكندرية شرق", "الإسكندرية غرب", "اسكندرية", "توالف الإسكندرية شرق", "دمنهور"], ["AB"]],
  [["شرق", "غرب", "وسط المدينة"], ["CA", "GZ", "OT"]],
  [["بنها"], ["D1", "D2", "CA"]], // Qalubeya's south is in the Cairo region
  [["المنصورة", "طنطا", "أشمون"], ["D1", "D2"]],
  [["أسيوط", "قنا"], ["UE", "OT"]],
  [["المنيا"], ["UE", "GZ"]], // Beni Suef and Fayoum are in the Giza region
];
const branchKey = (value: unknown) => String(value ?? "").trim().replace(/\s+/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه");
const ramcoRegions = new Map<string, ReadonlySet<string>>(
  RAMCO_ZONES.flatMap(([branches, regions]) => branches.map((b) => [branchKey(b), new Set(regions)] as const)),
);
const ZONES: Record<string, ReadonlyMap<string, ReadonlySet<string>>> = { RM: ramcoRegions, "RM-T": ramcoRegions };

/** The regions this distributor's branch delivers to, or null when the branch says nothing about the place. */
export function regionsOfBranch(distributorCode: string, branch: string | null | undefined): ReadonlySet<string> | null {
  return ZONES[distributorCode.trim().toUpperCase()]?.get(branchKey(branch)) ?? null;
}

const namesakeCache = new WeakMap<Crosswalks, Map<string, BrickRef[]>>();

/** The one brick inside the branch's regions that carries the label's name, or the name of the brick it pointed to. */
export function namesakeInRegions(label: string, pointedTo: BrickRef, regions: ReadonlySet<string>, maps: Crosswalks): BrickRef | null {
  let byName = namesakeCache.get(maps);
  if (!byName) {
    byName = new Map();
    for (const brick of maps.brickById.values()) {
      if (maps.movedBrickIds?.has(brick.brickId) || isFiledOnAnotherBrick(brick.brickId)) continue;
      const key = placeKey(brick.brickName);
      if (key) byName.set(key, [...(byName.get(key) ?? []), brick]);
    }
    namesakeCache.set(maps, byName);
  }
  for (const key of [placeKey(label), placeKey(pointedTo.brickName)]) {
    const inside = (key ? byName.get(key) ?? [] : []).filter((b) => regions.has(b.regionCode));
    if (inside.length) return inside.length === 1 ? inside[0] : null;
  }
  return null;
}
