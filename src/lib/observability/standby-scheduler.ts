// The STANDBY SCHEDULER — a second clock on Cloudflare that starts the heartbeat sweep when
// cron-job.org has missed it (free integration #22, owner, 15 Dec 2026).
//
// Every scheduled job in Phoenix reports to `job_heartbeats`, and the 15-minute sweep
// (/api/cron/job-heartbeat-sweep) notices a job that stopped, tells a human and re-fires a missed
// morning job. The one thing that sweep cannot catch is its OWN scheduler going quiet: when
// cron-job.org stops calling, the sweep stops too and nothing says so (the hole named in the sweep
// route's header).
//
// A Cloudflare Worker (cloudflare/standby-scheduler/) calls /api/cron/standby-tick every 10 minutes,
// from Cloudflare's network, independent of cron-job.org and of Railway's own clock. The tick does
// one thing: if the sweep has not succeeded for longer than STANDBY_SWEEP_STALE_MINUTES it starts the
// sweep itself, and the sweep then does everything it always does — alerts, re-fires, the audit row.
// While cron-job.org is healthy the tick finds the sweep fresh and does nothing, so nothing doubles:
// no second alert, no second re-fire.

/** The sweep runs every 15 minutes; two missed runs plus a margin means cron-job.org missed it. */
export const STANDBY_SWEEP_STALE_MINUTES = 35;

/** The route the tick starts when the sweep is overdue. */
export const STANDBY_SWEEP_PATH = "/api/cron/job-heartbeat-sweep";

/** The tick's own heartbeat slug, declared in JOB_SCHEDULES so the sweep notices the Worker stopping. */
export const STANDBY_TICK_SLUG = "phoenix-cloudflare-standby" as const;

export type StandbyDecision =
  | { action: "none"; sweepAgeMinutes: number }
  | { action: "fire_sweep"; sweepAgeMinutes: number | null; reason: string };

/**
 * Pure: should the tick start the sweep now? `lastSweepSuccessAt` is the sweep's last success in the
 * register (null = never seen). A missing or unreadable timestamp FIRES: the sweep is cheap and
 * idempotent where it matters (each re-fire is claimed once a day), while a silent miss is the whole
 * fault this exists to end.
 */
export function decideStandbyAction(lastSweepSuccessAt: string | null, nowMs: number): StandbyDecision {
  const at = lastSweepSuccessAt ? Date.parse(lastSweepSuccessAt) : Number.NaN;
  if (!Number.isFinite(at)) {
    return { action: "fire_sweep", reason: "The heartbeat sweep has no success on record.", sweepAgeMinutes: null };
  }
  const ageMinutes = Math.max(0, Math.floor((nowMs - at) / 60_000));
  if (ageMinutes <= STANDBY_SWEEP_STALE_MINUTES) return { action: "none", sweepAgeMinutes: ageMinutes };
  return {
    action: "fire_sweep",
    reason: `The heartbeat sweep last succeeded ${ageMinutes} minutes ago; cron-job.org has missed it.`,
    sweepAgeMinutes: ageMinutes,
  };
}
