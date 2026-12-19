/**
 * The names the instant-open worker (Visits and Plan) and the pages share (src/lib/phoenix-crm/instant-open.ts says why it
 * exists). No imports, so a client component can take these without pulling the server's day rule into the
 * browser. `public/phoenix-visits-sw.js` repeats them as plain constants; tests/instant-open-visits.test.ts holds
 * the two copies equal.
 */

/** The page the worker serves, and its scope: Visits only, so OneSignal's worker at "/" is never touched. */
export const INSTANT_OPEN_VISITS_PATH = "/employee-portals/field-crm/visits";
/**
 * The Plan page, saved and opened the same way (owner, 19 Dec 2026: "give the Plan page a saved copy like Visits").
 * Its own registration of the same worker, scoped to the Plan page alone; the worker reads which page it serves
 * from its own scope.
 */
export const INSTANT_OPEN_PLAN_PATH = "/employee-portals/field-crm/plan";
/** The List page, the third (owner, 19 Dec 2026: "The List instead" — the reps' most-opened page after Visits). */
export const INSTANT_OPEN_LIST_PATH = "/employee-portals/field-crm/list";
/** Every page the worker may save and open from its copy. Nothing else is ever answered from a copy. */
export const INSTANT_OPEN_PAGES: readonly string[] = [INSTANT_OPEN_VISITS_PATH, INSTANT_OPEN_PLAN_PATH, INSTANT_OPEN_LIST_PATH];
/** The worker script, at the site root so its scope can be one page. */
export const INSTANT_OPEN_VISITS_WORKER = "/phoenix-visits-sw.js";
/** The saved page and the "served from the copy" note. */
export const INSTANT_OPEN_COPY_CACHE = "phx-visits-copy-v1";
/** The page's own script and style files, so a copy from before a deploy still finds the files it names. */
export const INSTANT_OPEN_STATIC_CACHE = "phx-visits-static-v1";
/** Both caches: the sign-in page and an un-enrolled person's Visits, Plan or List page delete them. */
export const INSTANT_OPEN_CACHES: readonly string[] = [INSTANT_OPEN_COPY_CACHE, INSTANT_OPEN_STATIC_CACHE];
/** The note the worker leaves when it answered a load with the copy; the page reads it once and deletes it. */
export const INSTANT_OPEN_SERVED_KEY = "/__phx-visits-copy-served";
/** The Plan's own note, so a Visits copy open never makes the Plan think it opened from its copy, or the reverse. */
export const INSTANT_OPEN_PLAN_SERVED_KEY = "/__phx-plan-copy-served";
/** And the List's. */
export const INSTANT_OPEN_LIST_SERVED_KEY = "/__phx-list-copy-served";

/** The served note of one page, or null for a page that is never opened from a copy. */
export function servedKeyFor(path: string): string | null {
  if (path === INSTANT_OPEN_VISITS_PATH) return INSTANT_OPEN_SERVED_KEY;
  if (path === INSTANT_OPEN_PLAN_PATH) return INSTANT_OPEN_PLAN_SERVED_KEY;
  if (path === INSTANT_OPEN_LIST_PATH) return INSTANT_OPEN_LIST_SERVED_KEY;
  return null;
}
/** A note older than this is not about the load now on screen. */
export const INSTANT_OPEN_SERVED_FRESH_MS = 60_000;
/** A copy older than this is never served, whatever the day. */
export const INSTANT_OPEN_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** When the tablet hides the page, the copy is fetched again at most this often. */
export const INSTANT_OPEN_REFRESH_EVERY_MS = 5 * 60 * 1000;
