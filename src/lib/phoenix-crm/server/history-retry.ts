/**
 * Phoenix CRM — asking again when a read behind a judgement came back short.
 *
 * The silent location detectors judge a capture against its history. A history read that failed is
 * an empty history to them, so a capture judged on one passes clean without having been checked.
 * This asks again, a little later, before it settles for less: most failed reads are a statement
 * timeout or a dropped connection that the next ask does not meet.
 *
 * Pure, with the clock handed in, so the rule is tested by calling it.
 */

/** How long to wait before each further ask. Two waits, so three asks in all. */
export const HISTORY_RETRY_WAITS_MS: readonly number[] = [1_500, 4_000];

export type ReadAttempt<T> = { value: T; unread: number };

export type RetriedRead<T> = {
  /** The last answer that came back, or null when every ask threw. */
  value: T | null;
  /** How many of its reads were still missing on the last ask; zero means it was read whole. */
  unread: number;
  /** How many times it was asked. */
  asks: number;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Ask until every read answers, or the waits run out. An ask that throws counts as wholly unread and
 * is asked again like any other; the answer kept is the fullest one seen, never a later, emptier one.
 */
export async function readUntilWhole<T>(
  ask: () => Promise<ReadAttempt<T>>,
  waitsMs: readonly number[] = HISTORY_RETRY_WAITS_MS,
  sleep: (ms: number) => Promise<void> = wait,
): Promise<RetriedRead<T>> {
  let best: ReadAttempt<T> | null = null;
  let asks = 0;
  for (;;) {
    asks += 1;
    try {
      const attempt = await ask();
      if (best === null || attempt.unread < best.unread) best = attempt;
      if (attempt.unread === 0) break;
    } catch {
      // Counted as unread below; asked again while a wait remains.
    }
    const next = waitsMs[asks - 1];
    if (next === undefined) break;
    await sleep(next);
  }
  return { value: best ? best.value : null, unread: best ? best.unread : Number.POSITIVE_INFINITY, asks };
}
