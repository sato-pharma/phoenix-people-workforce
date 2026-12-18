// Keeps the CV meaning vectors current without a cron of its own: the meaning search calls this AFTER it
// has answered (next/server `after`), so nobody waits on it. At most one refresh per server every
// CV_MEANING_REFRESH_EVERY_MS; a CV whose text has not changed costs nothing (its hash matches).
// A failure is a WARNING, never an ERROR (an ERROR is a System Audit row and pages the owner; an AI account
// that is out of credit is already alarmed by the AI board), and never reaches the person searching.

import { logWarning } from "@/lib/observability/log";
import { refreshCvMeaningVectors } from "@/lib/recruitment/cv-meaning-vectors";

export const CV_MEANING_REFRESH_EVERY_MS = 10 * 60_000;
/** CVs read for meaning in one background refresh at most. */
export const CV_MEANING_REFRESH_LIMIT = 100;

let lastStartedAt = 0;
let running: Promise<void> | null = null;

/** Whether a refresh may start now: none running, and the last one began long enough ago. */
export function cvMeaningRefreshDue(nowMs: number, lastMs: number, isRunning: boolean): boolean {
  return !isRunning && nowMs - lastMs >= CV_MEANING_REFRESH_EVERY_MS;
}

export async function refreshCvMeaningVectorsSoon(nowMs = Date.now()): Promise<void> {
  if (!cvMeaningRefreshDue(nowMs, lastStartedAt, running !== null)) return;
  lastStartedAt = nowMs;
  running = refreshCvMeaningVectors({ limit: CV_MEANING_REFRESH_LIMIT })
    .then(() => undefined)
    .catch((error: unknown) => {
      logWarning("CV meaning vectors could not be refreshed", { error, labels: { event: "cv_meaning_refresh_failed" } });
    })
    .finally(() => {
      running = null;
    });
  await running;
}
