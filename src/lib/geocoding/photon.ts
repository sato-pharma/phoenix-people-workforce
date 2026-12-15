/**
 * Photon — a free OpenStreetMap geocoder (komoot's public server), used ONLY as the last backup when Google
 * finds nothing (owner, 15 Dec 2026: free integration "Photon geocoder").
 *
 * 🔴 DISPLAY ONLY. Its one caller is the outstation destination map (`destination-geocode.ts`): a town name on
 * the expense heatmap that Google could not place gets Photon's pin instead of its region's centre. It is
 * NEVER used where a coordinate moves money or a territory — the residence pin behind a trip's distance, the
 * pharmacy and brick geocoding behind sales mapping — because an OpenStreetMap town pin is coarser than
 * Google's, and those paths already have their own rules (LocationIQ, then Google, then a human).
 *
 * The public server is free under a fair-use policy: few requests, a named client, no bulk geocoding. The
 * caller caches every success in `geo_locations`, so each destination is asked once, ever. Answers outside
 * Egypt are refused, and only a place-level answer (a city, town, village, district or governorate) is taken,
 * never a street or a shop that happens to share the name.
 */

const PHOTON_URL = "https://photon.komoot.io/api/";
const PHOTON_TIMEOUT_MS = 8_000;

/** Egypt's bounding box, west, south, east, north. */
export const EGYPT_BBOX = [24.6, 21.7, 37.1, 31.8] as const;

const PLACE_VALUES = new Set(["city", "town", "village", "hamlet", "suburb", "quarter", "neighbourhood", "county", "district", "state", "municipality", "locality"]);

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: { osm_key?: string; osm_value?: string; countrycode?: string; type?: string };
};

export type PhotonPlace = { lat: number; lng: number };

function insideEgypt(lng: number, lat: number): boolean {
  const [west, south, east, north] = EGYPT_BBOX;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

/** Pure: the first place-level answer inside Egypt, or null. */
export function pickPhotonPlace(features: readonly PhotonFeature[]): PhotonPlace | null {
  for (const feature of features) {
    const [lng, lat] = feature.geometry?.coordinates ?? [];
    if (typeof lng !== "number" || typeof lat !== "number" || !Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const props = feature.properties ?? {};
    if (props.countrycode && props.countrycode.toUpperCase() !== "EG") continue;
    if (!insideEgypt(lng, lat)) continue;
    const isPlace = props.osm_key === "place" || props.osm_key === "boundary" || PLACE_VALUES.has(String(props.osm_value ?? props.type ?? ""));
    if (!isPlace) continue;
    return { lat, lng };
  }
  return null;
}

/** The request URL for one place name, held to Egypt's box. Pure, for the test. */
export function photonSearchUrl(query: string): string {
  const url = new URL(PHOTON_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "5");
  url.searchParams.set("bbox", EGYPT_BBOX.join(","));
  return url.toString();
}

/** One place name → its pin, or null. Never throws: a backup that fails leaves the caller where it was. */
export async function photonGeocodePlace(query: string, fetchImpl: typeof fetch = fetch): Promise<PhotonPlace | null> {
  const text = query.trim();
  if (!text) return null;
  try {
    const response = await fetchImpl(photonSearchUrl(text), {
      cache: "no-store",
      headers: { "user-agent": "PhoenixWorkforce/1.0 (outstation destination map; cached)" },
      signal: AbortSignal.timeout(PHOTON_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { features?: PhotonFeature[] };
    return pickPhotonPlace(body.features ?? []);
  } catch {
    return null;
  }
}
