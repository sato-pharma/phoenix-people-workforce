// A Google Sheet feed read that timed out once is a quiet line; the second in a row is an error (owner, 20 Dec 2026).
//
// The Direct Orders, Marketing Requests and CV Lifecycle sheets read their feed every minute (hourly overnight), so
// one read the database did not answer in time costs nothing: the sheet reads again on its next tick and the table
// fills. Until now every such read wrote an `app_error_events` row ("API error hidden from the caller: This link is
// not available."): four in two weeks (7, 9, 16, 20 Dec 2026), each a "Supabase request timed out." with the next
// read answered, each counted against whichever release had just shipped. His choice, asked as three options:
// "Warning, error if it repeats" — so a link that keeps timing out is still filed, as before.
//
// Per process, on purpose: there is one web instance, and the worst a second one would do is file the second
// timeout one read later. Nothing here touches the database.

import { shareTokenLookupHash } from "@/lib/share-links/token-hash";
import { logWarning } from "@/lib/observability/log";
import { isReadTimeout } from "@/lib/phoenix-crm/read-retry";

export type ShareFeedName = "direct_orders" | "marketing_requests" | "cv_lifecycle";

/** What the sheet is told on a quiet timeout: try again, nothing is wrong with the link. */
export const SHARE_FEED_TIMEOUT_MESSAGE = "This link is not available right now. Please try again shortly.";

/** Bounds the memory; there are a handful of live feeds, never hundreds. */
const MAX_TRACKED_LINKS = 200;

/** Links whose LAST read timed out, keyed `<feed>:<token hash>`, with when it happened. */
const timedOutLinks = new Map<string, number>();

function linkKey(feed: ShareFeedName, token: string): string {
  return `${feed}:${shareTokenLookupHash(token) ?? "malformed"}`;
}

/** The feed answered: its next timeout is a first one again. */
export function noteShareFeedServed(feed: ShareFeedName, token: string): void {
  timedOutLinks.delete(linkKey(feed, token));
}

/**
 * True when this failure is a FIRST timeout for this link: a WARNING line is written (`share_feed_timeout_once`) and
 * the caller answers 503 without filing an error. False for anything else — a real database answer, any other
 * fault, or a second timeout in a row — and the caller files it exactly as before.
 */
export function quietFirstShareFeedTimeout(feed: ShareFeedName, token: string, error: unknown): boolean {
  if (!isReadTimeout(error)) return false;
  const key = linkKey(feed, token);
  const previous = timedOutLinks.get(key);
  if (previous !== undefined) {
    // The second in a row: forget it, so the error is filed now and the read after it starts fresh.
    timedOutLinks.delete(key);
    return false;
  }
  if (timedOutLinks.size >= MAX_TRACKED_LINKS) {
    const oldest = timedOutLinks.keys().next().value;
    if (oldest !== undefined) timedOutLinks.delete(oldest);
  }
  timedOutLinks.set(key, Date.now());
  logWarning("Share feed read timed out; the sheet reads again on its next tick", {
    labels: { event: "share_feed_timeout_once", feed },
  });
  return true;
}

/** Tests only. */
export function resetShareFeedTimeoutsForTests(): void {
  timedOutLinks.clear();
}
