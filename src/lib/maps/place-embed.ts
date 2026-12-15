// A READ-ONLY MAP OF ONE PLACE, through Google's Maps Embed API (owner, 15 Dec 2026, free integration #14).
//
// The Embed API is free with no usage limit, and it draws Google's own map — the street names and shop
// labels a person recognises — inside an iframe, with nothing to load in Phoenix's own JavaScript. It is
// for ONE place shown read-only; every interactive map stays on MapLibre (src/lib/maps/open-map.ts).
//
// The key is the browser key (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY), restricted on Google's side to
// Phoenix's own addresses and to two APIs (Maps JavaScript and Maps Embed), so it is safe in a page.
// The page that frames it needs `frame-src https://www.google.com`, which only the pages that use it
// get (PLACE_EMBED_FRAME_SRC in content-security-policy.ts and next.config.ts).

export const PLACE_EMBED_ORIGIN = "https://www.google.com";

/** The Embed API "place" URL for a point, or null when the point or the key is missing or not a number. */
export function placeEmbedUrl(lat: number | null | undefined, lon: number | null | undefined, key: string | null | undefined): string | null {
  const apiKey = key?.trim();
  if (!apiKey || lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const params = new URLSearchParams({ key: apiKey, q: `${lat.toFixed(6)},${lon.toFixed(6)}`, zoom: "16" });
  return `${PLACE_EMBED_ORIGIN}/maps/embed/v1/place?${params.toString()}`;
}
