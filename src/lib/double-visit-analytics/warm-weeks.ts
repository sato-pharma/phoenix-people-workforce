/**
 * Reads the double-visit weeks into memory once, just after the server starts, so that the first manager to open his
 * home after a release does not wait for them.
 *
 * WHY (26 Dec 2026, "speed up manager cards"): the home's double-visit card counts weeks more than 7 days old from a
 * copy kept in memory for an hour (readWindowSharingSettledWeeks in service.ts). A release starts a new server with an
 * empty memory, and there are about 40 releases a day, so many a morning's first open read the year again: about
 * 22,000 visits in four requests. Nobody waits for it: the new server is given no visitor until the read has ended,
 * however it ended (src/lib/platform/start-up-hold.ts, 31 Dec 2026).
 *
 * It is the card's own read, so what is kept is exactly what the card asks for, for the same hour and no longer. A
 * failure costs nothing: the first open reads the weeks as it always did. The same shape as the weekly sales history's
 * (src/lib/sales/weekly/warm-rows.ts), which says which processes may read at start-up.
 */

import { logInfo, logWarning } from "@/lib/observability/log";
import { unrefTimer } from "@/lib/platform/in-process-host";
import { holdVisitors } from "@/lib/platform/start-up-hold";
import { WEEKLY_WARM_UP_DELAY_MS, weeklyWarmUpRefusal } from "@/lib/sales/weekly/warm-rows";

/** After the weekly sales history has set off, so the two do not ask in the same moment. */
export const DOUBLE_VISIT_WARM_UP_DELAY_MS = WEEKLY_WARM_UP_DELAY_MS + 5_000;

let started = false;

async function readWeeksIntoMemory(): Promise<void> {
  const { readFocusWeeksIntoMemory } = await import("@/lib/double-visit-analytics/service");
  await readFocusWeeksIntoMemory();
}

export function startDoubleVisitWeeksWarmUp(
  env: Record<string, string | undefined> = process.env,
  read: () => Promise<void> = readWeeksIntoMemory,
  delayMs: number = DOUBLE_VISIT_WARM_UP_DELAY_MS,
): { reason?: string; started: boolean } {
  if (started) return { reason: "already started", started: false };
  const refusal = weeklyWarmUpRefusal(env);
  if (refusal) return { reason: refusal, started: false };
  started = true;
  const letVisitorsIn = holdVisitors();
  unrefTimer(
    setTimeout(() => {
      const at = Date.now();
      read()
        .finally(letVisitorsIn)
        .then(
          () => logInfo("double-visit weeks are in memory", { context: { ms: Date.now() - at }, labels: { event: "double_visit_weeks_warmed" } }),
          (error) => logWarning("double-visit weeks were not read at start-up", { error, labels: { event: "double_visit_weeks_warm_up_failed" } }),
        );
    }, delayMs),
  );
  return { started: true };
}

/** Test-only. */
export function _resetDoubleVisitWeeksWarmUp(): void {
  started = false;
}
