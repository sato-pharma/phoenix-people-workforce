// When this server process started, to the second, from the process's own uptime.
//
// `/api/healthz` publishes it and the saved-key notice (src/lib/observability/saved-key-notice.ts) records it, so
// the two can be matched: a container that recorded itself and never took traffic is not the one that answers.
// Each bundle that imports this reads the clock for itself, so two copies in one process can fall either side of a
// second. Compare them with a second or two to spare, never for equality.

export function processStartedAt(): string {
  return new Date(Math.floor((Date.now() - process.uptime() * 1000) / 1000) * 1000).toISOString();
}
