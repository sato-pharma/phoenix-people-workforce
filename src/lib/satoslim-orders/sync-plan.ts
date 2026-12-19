/**
 * Which Easy Orders order numbers one sync run reads. Pure: the tests load it.
 *
 * Easy Orders has NO "list orders" call in its public API — only one order by its number (short id). And it
 * allows 40 requests a minute. So each run spends a small budget of reads, in this order:
 *
 *   1. FORWARD — the orders after the newest one Phoenix holds, until Easy Orders answers "not found"
 *      (the run stops at the first missing number past the newest; an order number is never reused).
 *   2. BACKFILL — the orders before the oldest one Phoenix holds, down to order 1, so the history fills in over
 *      the first hours without a separate job. Numbers Easy Orders answers "not found" for (a deleted order)
 *      are skipped, never retried for ever: the low-water mark moves past them.
 *
 * The page's figures are honest only once the backfill reaches order 1; until then the page says how far it got.
 */

export const SYNC_READS_PER_RUN = 30;

export type SyncCursor = {
  /** Highest order number held, or null when nothing is held yet. */
  newest: number | null;
  /** Lowest order number the backfill has reached (held or skipped as missing), or null when nothing is held. */
  backfillFloor: number | null;
};

export type SyncPlan = { forwardFrom: number | null; backfill: number[] };

/**
 * The backfill numbers for this run, newest first, after `forwardReads` reads went to new orders.
 * With nothing held, the first run starts from the store's newest order (found by `findNewest`), not here.
 */
export function backfillNumbers(cursor: SyncCursor, budgetLeft: number): number[] {
  if (cursor.backfillFloor === null || cursor.backfillFloor <= 1 || budgetLeft <= 0) return [];
  const out: number[] = [];
  for (let n = cursor.backfillFloor - 1; n >= 1 && out.length < budgetLeft; n -= 1) out.push(n);
  return out;
}

/** True once every order from number 1 to the newest held has been read (or found missing). */
export function backfillComplete(cursor: SyncCursor): boolean {
  return cursor.backfillFloor !== null && cursor.backfillFloor <= 1;
}

/**
 * Orders copied before 7 Dec 2026 carry no buyer name or address; each run re-reads up to this many of them,
 * newest first, before the history backfill takes the rest of the budget — so the recent months fill first and
 * the backfill still moves every run.
 */
export const DETAILS_READS_PER_RUN = 20;

export function detailsReadsFor(budgetLeft: number): number {
  return Math.max(0, Math.min(budgetLeft, DETAILS_READS_PER_RUN));
}

/**
 * 🔴 AN ORDER IS READ AGAIN AFTER ITS FIRST COPY (19 Dec 2026 audit: not one of 8,118 orders had been, so an order the
 * agency cancelled kept counting as live). Each run re-reads up to this many orders placed in the last
 * REFRESH_WINDOW_DAYS, the least recently read first — ~40 orders a day, so each is read again about every two hours.
 */
export const REFRESH_READS_PER_RUN = 10;
export const REFRESH_WINDOW_DAYS = 14;

export function refreshReadsFor(budgetLeft: number): number {
  return Math.max(0, Math.min(budgetLeft, REFRESH_READS_PER_RUN));
}

/**
 * The start of the note the sync saves when it has found no new order for a day. It is a WARNING, not a failed read:
 * the dashboard says so in those words, and an email beside it says its "no orders" may be wrong.
 */
export const SYNC_QUIET_NOTE_PREFIX = "no order newer than number";

export function isSyncQuietNote(lastError: string | null | undefined): boolean {
  return (lastError ?? "").startsWith(SYNC_QUIET_NOTE_PREFIX);
}
