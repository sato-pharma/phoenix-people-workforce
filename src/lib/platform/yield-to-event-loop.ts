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
