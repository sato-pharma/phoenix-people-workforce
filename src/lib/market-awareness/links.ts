/**
 * Market Awareness — the one link that opens ONE request, and how the pages read it back.
 *
 * WHY THIS EXISTS (owner, 6 Dec 2026: "this is not the first time the response buttons disappear on
 * the CEO … fix it from the root cause"). The Approve / Return / Reject buttons went missing for a
 * decider three times — the National Sales Managers on 9 Sep, the CEO on 4 Oct, the CEO again on
 * 6 Dec — and every time for the same reason: a door showed a request without its decision. Each fix
 * added another door to the one screen that had the buttons instead of putting them on the request.
 * #964 put the shared controls on the request's own detail panel; this closes the last door, the
 * notification link. Every held / returned / rejected / approved notice names
 * `/employee-portals/market-awareness?activity=<id>`, and until now nothing read `?activity=`: the
 * workspace opened on the bare list in both shells, and the portal page's hop for the admin-shell CEO
 * dropped the query on the way. A held request's Release button was one notice away and unreachable.
 *
 * Every notice, both pages and the workspace use these, so the name of the query and the shape of
 * the id are written once.
 */

/** The query parameter a notification link uses to name one request. */
export const MARKET_AWARENESS_ACTIVITY_QUERY = "activity";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The request a page was asked to open, or `null`. Anything that is not one activity id is dropped
 * rather than passed on, so a mangled link opens the list instead of an error.
 */
export function readActivityLink(value: string | string[] | null | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim() ?? "";
  return UUID.test(trimmed) ? trimmed.toLowerCase() : null;
}

/** `base`, opened on one request when there is one to open. */
export function marketAwarenessActivityHref(base: string, activityId: string | null | undefined): string {
  const id = readActivityLink(activityId);
  return id ? `${base}?${MARKET_AWARENESS_ACTIVITY_QUERY}=${id}` : base;
}
