import { OPEN_HOSPITALS, type OpenHospitalRow } from "@/lib/medical-insurance/open-hospitals-generated";
import { haversineKm } from "@/lib/pharmacy-search/geo";

/**
 * The hospitals and clinics of the open map nearest to one point, nearest first.
 *
 * THE OPEN MAP IS NOT THE INSURER'S NETWORK. It is what volunteers have drawn, so a hospital can be missing, and one
 * listed here is not thereby one Libano-Suisse pays for. Every screen that shows this list says both.
 *
 * PURE: the point comes in, no point ever goes out — a caller answers with names and distances, never a home.
 */

export type CareKind = "clinic" | "hospital";

export type NearbyCare = { distanceKm: number; emergency: boolean; kind: CareKind; mapUrl: string; name: string };

export const NEARBY_CARE_SHOWN = 10;
/** Farther than this is not "near", and in a town the map barely covers it would read as the nearest there is. */
export const NEARBY_CARE_MOST_KM = 40;

export function careKindFrom(value: string | null | undefined): CareKind {
  return value === "clinic" ? "clinic" : "hospital";
}

export function nearestCare(
  from: { lat: number; lng: number },
  kind: CareKind,
  limit = NEARBY_CARE_SHOWN,
  places: readonly OpenHospitalRow[] = OPEN_HOSPITALS,
): NearbyCare[] {
  const letter = kind === "hospital" ? "h" : "c";
  return places
    .filter((place) => place[1] === letter)
    .map(([name, , lat, lng, emergency]) => ({
      distanceKm: haversineKm({ latitude: from.lat, longitude: from.lng }, { latitude: lat, longitude: lng }),
      emergency: emergency === 1,
      kind,
      // The hospital's own place and nothing else: a link that carried the home would hand it to a map company.
      mapUrl: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      name,
    }))
    .filter((place) => place.distanceKm <= NEARBY_CARE_MOST_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.name.localeCompare(b.name, "ar"))
    .slice(0, limit)
    .map((place) => ({ ...place, distanceKm: Math.round(place.distanceKm * 10) / 10 }));
}
