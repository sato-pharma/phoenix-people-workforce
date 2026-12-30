/**
 * The Arabic shaper for the map's own labels. Without it MapLibre draws every Arabic street, district and
 * city name letter by letter, left to right and unjoined: "القاهرة" reads "ةرهاقلا" on the tiles. The file is
 * Mapbox's BSD-2 plugin (0.3.0, the version MapLibre's own docs name; licence beside it), served from this
 * origin so the page policy needs nothing new (script-src 'self' 'wasm-unsafe-eval'). Its own module so the
 * tests can read the path without loading the map engine.
 *
 * The version is in the name on purpose: next.config.ts serves /maplibre/ as immutable for a year, so a new
 * plugin version gets a new file name, never new bytes under this one.
 */
export const MAP_RTL_TEXT_PLUGIN_URL = "/maplibre/mapbox-gl-rtl-text-0.3.0.js";

/** How long the page waits before the one retry of a failed shaper download. */
export const SHAPER_RETRY_DELAY_MS = 3_000;

/**
 * ONE RETRY ON A SLOW LINE (owner, 19 Dec 2026: "retry the map's Arabic labels once on a slow line").
 *
 * MapLibre imports the shaper inside its map worker, and when that one download fails it stays in "error"
 * for the life of the page: a second setRTLTextPlugin call throws "cannot be called multiple times", and
 * nothing public resets it (maplibre-gl 5.24.2). It happened on 19 Dec 2026 at 19:03 Cairo, to a Medical
 * Representative's Android phone on 3G at 0.05 Mbps, 42 s after a reload of Phoenix CRM. In that
 * state the map draws no place names until the page is reloaded (tried in a browser, 30 Dec 2026).
 *
 * So the page downloads the file itself first, reading it to the end so the browser keeps it, and tries a
 * second time after a short pause if the first attempt fails. Only then is MapLibre given the address; its
 * worker finds the file already in the browser's cache. Never more than two attempts, and never throws:
 * when both fail the map is handed the address anyway, which is exactly what it did before.
 */
export async function warmArabicShaper(
  readWholeFile: (url: string) => Promise<boolean>,
  pause: (ms: number) => Promise<void>,
): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      if (await readWholeFile(MAP_RTL_TEXT_PLUGIN_URL)) return true;
    } catch {
      // A dropped connection is a failed attempt, not an error to report.
    }
    if (attempt === 1) await pause(SHAPER_RETRY_DELAY_MS);
  }
  return false;
}
