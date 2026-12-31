/**
 * Let the event loop run before the next stretch of synchronous work.
 *
 * The web process answers every page and every button on ONE thread. An `await` on a value that is
 * already there (a cache hit, a promise that settled earlier) resumes as a microtask, and microtasks
 * run back to back without the event loop ever reaching I/O — so several requests whose heavy work
 * follows a cache hit run as one unbroken block, and everyone else waits for all of them.
 *
 * 🔴 WHY (12 Nov 2026, 14:33 Cairo, read from production's logs on 14 Nov): nine Medical Reps opened
 * Weekly Stock within six seconds. The weekly rows were already in the in-process cache, so each
 * rep's build — re-price, de-cumulate and narrow 66,526 rows — followed with no real wait, and the
 * nine ran end to end: the server froze for 3.1 s, and every page in flight (Weekly Sales, Source of
 * Sales, the CRM plan) finished in the same millisecond as the nine, after 3 to 10.6 s.
 *
 * `setImmediate` queues the rest of the work behind the I/O that is ready, so a slow build is paused
 * between its heavy steps instead of holding the thread through all of them. It changes no result.
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** How long a paced stretch of work may hold the thread before it lets everyone else be answered. */
export const PACE_MS = 25;

export type Pacer = {
  /** True once this stretch has held the thread for its share. Cheap enough to ask on every row. */
  due: () => boolean;
  /** Let the event loop run, then start a new stretch. */
  rest: () => Promise<void>;
};

/**
 * For work that is one long loop rather than a few heavy steps: ask `due()` as it goes and `await rest()` when
 * it says so. Timed, never counted: a row of forty styled cells and a row of two are not the same work.
 */
export function createPacer(holdMs: number = PACE_MS): Pacer {
  let since = performance.now();
  return {
    due: () => performance.now() - since >= holdMs,
    rest: async () => {
      await yieldToEventLoop();
      since = performance.now();
    },
  };
}

/**
 * One rule, two ways to run it. A rule written as a generator yields where it could be paused; it decides nothing
 * about pausing, so the test, a small caller and the page server all run the same lines.
 */
export function runSteps<T>(work: Generator<void, T>): T {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/**
 * The rows in the very order `[...rows].sort(compare)` gives, equal rows left as they stood, sorted `slice` at a time
 * and then joined, with a place to pause after each. One `sort` of 100,000 names holds the thread for over half a second.
 */
export function* sortSteps<T>(rows: readonly T[], compare: (left: T, right: T) => number, slice = 1_000): Generator<void, T[]> {
  let runs: T[][] = [];
  for (let at = 0; at < rows.length; at += slice) {
    runs.push(rows.slice(at, at + slice).sort(compare));
    yield;
  }
  while (runs.length > 1) {
    const joined: T[][] = [];
    for (let at = 0; at < runs.length; at += 2) joined.push(at + 1 < runs.length ? yield* joinSteps(runs[at], runs[at + 1], compare, slice) : runs[at]);
    runs = joined;
  }
  return runs[0] ?? [];
}

/** Two sorted lists as one. The left row goes first when neither is before the other, as `sort` leaves it. */
function* joinSteps<T>(left: readonly T[], right: readonly T[], compare: (left: T, right: T) => number, slice: number): Generator<void, T[]> {
  const joined: T[] = [];
  let l = 0;
  let r = 0;
  while (l < left.length || r < right.length) {
    const takeRight = l >= left.length || (r < right.length && compare(left[l], right[r]) > 0);
    joined.push(takeRight ? right[r++] : left[l++]);
    if (joined.length % slice === 0) yield;
  }
  return joined;
}

/** The same work, letting everyone else be answered whenever it has held the thread for its share. */
export async function runStepsPaced<T>(work: Generator<void, T>, holdMs: number = PACE_MS): Promise<T> {
  const pace = createPacer(holdMs);
  let step = work.next();
  while (!step.done) {
    if (pace.due()) await pace.rest();
    step = work.next();
  }
  return step.value;
}
