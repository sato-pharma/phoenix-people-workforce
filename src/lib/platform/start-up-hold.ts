// Says "not ready yet" for a new server while it still loads its pages, so Railway keeps the old version serving.
//
// WHY (31 Dec 2026, "Fix the server freezes"). page-code-warm-up.ts loads every page's code at start-up and counted on a
// new server standing idle for 73 seconds, which is what fourteen releases had measured: CI was still running, so the
// release gate held them. The very next release came with its CI already green. Its first visitor arrived 17 seconds
// after the start and the loading, on a busy machine, took 32, so people were let in while their pages still loaded.
//
// 🔴 A HOLD ALWAYS ENDS BY ITSELF. It is let go when the loading ends, however it ended, and after START_UP_HOLD_LIMIT_MS
// whatever happened: a page that never loads may cost its first visitor a second, never a release. The limit is far
// inside Railway's 900 seconds, which run from the same moment.
//
// Held on `globalThis`, like running-jobs.ts: instrumentation.ts and the /api/readyz route are bundled apart, and a
// module-level value would give each its own copy, so the route would never see the hold. No imports, on purpose.

/** Four times what the loading took on the busiest machine measured (32 s). */
export const START_UP_HOLD_LIMIT_MS = 120_000;

const HOLD_KEY = Symbol.for("phoenix.startUpHold");

type Holder = Record<symbol, { until: number } | undefined>;

/** Holds visitors back until the returned function is called, or the limit passes. Safe to call the end twice. */
export function holdVisitors(limitMs: number = START_UP_HOLD_LIMIT_MS): () => void {
  const holder = globalThis as unknown as Holder;
  const hold = { until: performance.now() + limitMs };
  holder[HOLD_KEY] = hold;
  return () => {
    if (holder[HOLD_KEY] === hold) holder[HOLD_KEY] = undefined;
  };
}

/** True while this server should not be given anybody yet. */
export function visitorsAreHeld(): boolean {
  const hold = (globalThis as unknown as Holder)[HOLD_KEY];
  return hold !== undefined && performance.now() < hold.until;
}
