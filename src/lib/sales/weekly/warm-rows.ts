/**
 * Reads the weekly sales history into memory once, just after the server starts, so that the first manager to open
 * Weekly Sales after a release does not wait for it.
 *
 * WHY (26 Dec 2026, "Make it faster"): row-cache.ts keeps the rows until they change, but a release starts a new
 * server with an empty memory, and there were about 40 releases in the day this was written. The first open after
 * each would still read 89,053 rows (4.5 to 27 s on production). Nobody waits for it: the new server is given no
 * visitor until the read has ended, however it ended (start-up-hold.ts, 31 Dec 2026). It used to begin 10 s after the
 * start, and on a release whose CI was already green that was the moment people arrived: 6 to 23 s of a busy server and
 * a busy database, and one answer in ten took over 3 s.
 *
 * It goes through loadWeeklyDashboard itself, the same read a manager's page makes, so what is kept is exactly what
 * the page asks for: the rows, and their re-pricing and de-cumulation. The answer is thrown away. A failure costs
 * nothing: the first open reads the rows as it always did.
 */

import { logInfo, logWarning } from "@/lib/observability/log";
import { unrefTimer } from "@/lib/platform/in-process-host";
import { resolveProcessRole } from "@/lib/platform/process-role";
import { holdVisitors } from "@/lib/platform/start-up-hold";

/** Long enough for the server to be listening first. Every second here is a second a release waits. */
export const WEEKLY_WARM_UP_DELAY_MS = 3_000;

let started = false;

/** Why this process must not read the history at start-up, or null when it may. */
export function weeklyWarmUpRefusal(env: Record<string, string | undefined>): string | null {
  if (env.NODE_ENV !== "production") return "not a production build";
  // A laptop's own build reads production's database too, and nobody opens the page there.
  if (!(env.RAILWAY_ENVIRONMENT_NAME ?? "").trim()) return "not running on Railway";
  const role = resolveProcessRole(env.PHOENIX_PROCESS_ROLE);
  return role === "web" || role === "all" ? null : `PHOENIX_PROCESS_ROLE is '${role}', which answers no pages`;
}

export async function readWeeklyHistoryIntoMemory(): Promise<void> {
  const { loadWeeklyDashboard } = await import("@/lib/sales/weekly/service");
  // The widest scope, so nothing is left out of what is kept. No figure leaves this function: every viewer's own
  // scope is applied to the kept rows on every open (service.ts).
  await loadWeeklyDashboard({ accessScope: { tier: "full", canViewRestricted: true, canViewHeadOffice: true }, allWeeks: true });
}

export function startWeeklyRowsWarmUp(
  env: Record<string, string | undefined> = process.env,
  read: () => Promise<void> = readWeeklyHistoryIntoMemory,
  delayMs: number = WEEKLY_WARM_UP_DELAY_MS,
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
          () => logInfo("weekly sales history is in memory", { context: { ms: Date.now() - at }, labels: { event: "weekly_rows_warmed" } }),
          (error) => logWarning("weekly sales history was not read at start-up", { error, labels: { event: "weekly_rows_warm_up_failed" } }),
        );
    }, delayMs),
  );
  return { started: true };
}

/** Test-only. */
export function _resetWeeklyRowsWarmUp(): void {
  started = false;
}
