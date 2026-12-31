// Says "not ready yet" for a new server while it still loads what everybody needs, so Railway keeps the old version serving.
//
// WHY (31 Dec 2026, "Fix the server freezes"). page-code-warm-up.ts loads every page's code at start-up and counted on a
// new server standing idle for 73 seconds, which is what fourteen releases had measured: CI was still running, so the
// release gate held them. The very next release came with its CI already green. Its first visitor arrived 17 seconds
// after the start and the loading, on a busy machine, took 32, so people were let in while their pages still loaded.
//
// THREE LOADS HOLD, AND THE LAST ONE LETS GO (the same day, "Fix the slow minute"). The pages' code, the weekly sales
// history (sales/weekly/warm-rows.ts) and the double-visit weeks (double-visit-analytics/warm-weeks.ts). Five releases
// were compared answer by answer: where all three were done before the first visitor, 3 of 217 answers in his first
// minute took over 3 s; where he came while they ran, 64 of 623 did, the worst 42 s. So each takes its own hold, and
// one ending never lets people in on another.
//
// 🔴 A HOLD ALWAYS ENDS BY ITSELF. It is let go when its loading ends, however it ended, and after START_UP_HOLD_LIMIT_MS
// whatever happened: a load that never ends may cost its first visitor a wait, never a release. The limit is far
// inside Railway's 900 seconds, which run from the same moment.
//
// Held on `globalThis`, like running-jobs.ts: instrumentation.ts and the /api/readyz route are bundled apart, and a
// module-level value would give each its own copy, so the route would never see the hold. No imports, on purpose.

/** Four times what the loading took on the busiest machine measured (32 s). */
export const START_UP_HOLD_LIMIT_MS = 120_000;

const HOLD_KEY = Symbol.for("phoenix.startUpHold");

type Holder = Record<symbol, Set<{ until: number }> | undefined>;

/** Holds visitors back until the returned function is called, or the limit passes. Ends its own hold only; safe to call twice. */
export function holdVisitors(limitMs: number = START_UP_HOLD_LIMIT_MS): () => void {
  const holds = ((globalThis as unknown as Holder)[HOLD_KEY] ??= new Set());
  const hold = { until: performance.now() + limitMs };
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
}

/** True while this server should not be given anybody yet. */
export function visitorsAreHeld(): boolean {
  const now = performance.now();
  return [...((globalThis as unknown as Holder)[HOLD_KEY] ?? [])].some((hold) => now < hold.until);
}

// The first "ready" a server gives: from that moment Railway may send it people, so from then on a freeze is felt.
const LET_IN_KEY = Symbol.for("phoenix.visitorsLetIn");

type LetIn = { done: boolean; waiting: Array<() => void> };

function letIn(): LetIn {
  const holder = globalThis as unknown as Record<symbol, LetIn | undefined>;
  return (holder[LET_IN_KEY] ??= { done: false, waiting: [] });
}

/** Said by /api/readyz each time it answers "ready"; only the first counts. */
export function visitorsMayComeNow(): void {
  const state = letIn();
  state.done = true;
  for (const tell of state.waiting.splice(0)) tell();
}

/** Calls `tell` once, when people may first arrive; at once when they already may. */
export function whenVisitorsMayCome(tell: () => void): void {
  const state = letIn();
  if (state.done) tell();
  else state.waiting.push(tell);
}

/** Test-only. */
export function _resetVisitorsLetIn(): void {
  Object.assign(letIn(), { done: false, waiting: [] });
}
