import { photonGeocodePlace } from "@/lib/geocoding/photon";
import { googleGeocodeAddress, hasGoogleServerKey } from "@/lib/google-maps/server";
import { isNonTravelDestinationLabel } from "@/lib/outstation/non-travel-expense";
import { getSupabaseAdmin } from "@/lib/supabase/server";

// Geocode outstation expense destination strings (the historical "to_location" /
// request "to_label" — real Egyptian town/city names) to precise coordinates so the
// map plots actual destinations rather than region approximations.
//
// Results are cached persistently in the existing `geo_locations` table (no new
// migration): each distinct destination is geocoded ONCE, then served from cache.
// ONLY successful geocodes are cached — a transient failure (rate limit, network, or a
// temporarily-missing server key) is retried on the next load instead of permanently
// pinning the destination to the coarse region-centroid fallback. Everything degrades
// gracefully — if the table or the server key is unavailable we return what we have and
// the caller falls back to the region centroid.

export type Coords = { lat: number; lng: number };

const SOURCE_TYPE = "outstation_destination";
const GEOCODE_CONCURRENCY = 8;

export function normalizeDestinationKey(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

type CacheRow = {
  source_type: string;
  source_key: string;
  label: string;
  latitude: number | null;
  longitude: number | null;
  geocode_status: string;
  geocode_provider: string;
};

export async function resolveDestinationCoords(destinations: string[]): Promise<Map<string, Coords>> {
  const result = new Map<string, Coords>();
  // A Meeting or Other expense's "destination" names no place (isNonTravelDestinationLabel), so it
  // is never looked up: the map keeps its region centroid, exactly what a failed lookup gave it.
  const distinct = Array.from(new Set(
    destinations.map(normalizeDestinationKey).filter((key) => key && !isNonTravelDestinationLabel(key)),
  ));
  if (distinct.length === 0) return result;

  const supabase = getSupabaseAdmin();

  // 1. Load whatever is already cached (success OR previously-failed).
  const cachedKeys = new Set<string>();
  try {
    // PostgREST folds every .in() value into the request URL; an unbatched array of a few
    // hundred ids can push the URL past undici's ~16KB header limit and throw
    // "TypeError: fetch failed" / HeadersOverflowError — `distinct` scans every free-text
    // destination string in the company's full outstation history, so batch it.
    for (let i = 0; i < distinct.length; i += 100) {
      const batch = distinct.slice(i, i + 100);
      const { data, error } = await supabase
        .from("geo_locations")
        .select("source_key, latitude, longitude")
        .eq("source_type", SOURCE_TYPE)
        .in("source_key", batch);
      if (!error) {
        (data ?? []).forEach((row) => {
          const key = String((row as { source_key?: unknown }).source_key ?? "");
          if (!key) return;
          const lat = (row as { latitude?: number | null }).latitude;
          const lng = (row as { longitude?: number | null }).longitude;
          // Only a row with real coords counts as cached; any previously-"failed" row
          // falls back into the miss set so it re-geocodes (no permanent poisoning).
          if (lat != null && lng != null) {
            result.set(key, { lat: Number(lat), lng: Number(lng) });
            cachedKeys.add(key);
          }
        });
      }
    }
  } catch {
    // geo_locations missing — proceed with live geocoding only (no persistent cache).
  }

  // 2. Geocode the not-yet-attempted destinations in small parallel batches: Google first, and for a
  // destination Google cannot place, Photon (free OpenStreetMap, src/lib/geocoding/photon.ts) — asked one
  // at a time, because its public server is fair-use, and only for this map, which moves no money.
  const misses = distinct.filter((key) => !cachedKeys.has(key));
  const googleOn = hasGoogleServerKey();
  for (let index = 0; index < misses.length; index += GEOCODE_CONCURRENCY) {
    const batch = misses.slice(index, index + GEOCODE_CONCURRENCY);
    const geocoded = await Promise.all(
      batch.map(async (key) => {
        try {
          const coords = googleOn ? await googleGeocodeAddress(`${key}, Egypt`) : null;
          return { key, coords, provider: "google" };
        } catch {
          return { key, coords: null as Coords | null, provider: "google" };
        }
      }),
    );
    for (const entry of geocoded) {
      if (entry.coords) continue;
      const backup = await photonGeocodePlace(entry.key);
      if (backup) {
        entry.coords = backup;
        entry.provider = "photon";
      }
    }

    const toCache: CacheRow[] = [];
    geocoded.forEach(({ key, coords, provider }) => {
      if (!coords) return; // don't cache failures — let them retry on a later load
      result.set(key, coords);
      toCache.push({
        source_type: SOURCE_TYPE,
        source_key: key,
        label: key,
        latitude: coords.lat,
        longitude: coords.lng,
        geocode_status: "success",
        geocode_provider: provider,
      });
    });

    if (toCache.length > 0) {
      try {
        await supabase.from("geo_locations").upsert(toCache, { onConflict: "source_type,source_key" });
      } catch {
        // Cache write is best-effort; the geocoded coords are still used this load.
      }
    }
  }

  return result;
}
