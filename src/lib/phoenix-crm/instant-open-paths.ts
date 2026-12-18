/**
 * The names the instant-open Visits worker and the page share (src/lib/phoenix-crm/instant-open.ts says why it
 * exists). No imports, so a client component can take these without pulling the server's day rule into the
 * browser. `public/phoenix-visits-sw.js` repeats them as plain constants; tests/instant-open-visits.test.ts holds
 * the two copies equal.
 */

/** The page the worker serves, and its scope: Visits only, so OneSignal's worker at "/" is never touched. */
export const INSTANT_OPEN_VISITS_PATH = "/employee-portals/field-crm/visits";
/** The worker script, at the site root so its scope can be the Visits page. */
export const INSTANT_OPEN_VISITS_WORKER = "/phoenix-visits-sw.js";
/** The saved page and the "served from the copy" note. */
export const INSTANT_OPEN_COPY_CACHE = "phx-visits-copy-v1";
/** The page's own script and style files, so a copy from before a deploy still finds the files it names. */
export const INSTANT_OPEN_STATIC_CACHE = "phx-visits-static-v1";
/** Both caches: the sign-in page and an un-enrolled person's Visits page delete them. */
export const INSTANT_OPEN_CACHES: readonly string[] = [INSTANT_OPEN_COPY_CACHE, INSTANT_OPEN_STATIC_CACHE];
/** The note the worker leaves when it answered a load with the copy; the page reads it once and deletes it. */
export const INSTANT_OPEN_SERVED_KEY = "/__phx-visits-copy-served";
/** A note older than this is not about the load now on screen. */
export const INSTANT_OPEN_SERVED_FRESH_MS = 60_000;
/** A copy older than this is never served, whatever the day. */
export const INSTANT_OPEN_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** When the tablet hides the page, the copy is fetched again at most this often. */
export const INSTANT_OPEN_REFRESH_EVERY_MS = 5 * 60 * 1000;
