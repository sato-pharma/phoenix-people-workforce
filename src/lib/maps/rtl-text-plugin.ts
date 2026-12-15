/**
 * The Arabic shaper for the map's own labels. Without it MapLibre draws every Arabic street, district and
 * city name letter by letter, left to right and unjoined: "القاهرة" reads "ةرهاقلا" on the tiles. The file is
 * Mapbox's BSD-2 plugin (0.3.0, the version MapLibre's own docs name; licence beside it), served from this
 * origin so the page policy needs nothing new (script-src 'self' 'wasm-unsafe-eval'). Its own module so the
 * tests can read the path without loading the map engine.
 */
export const MAP_RTL_TEXT_PLUGIN_URL = "/maplibre/mapbox-gl-rtl-text-0.3.0.js";
