// Phoenix's STANDBY SCHEDULER — a Cloudflare Worker (owner, 15 Dec 2026).
//
// Every 10 minutes, from Cloudflare's network, it calls Phoenix's /api/cron/standby-tick with the cron
// secret. That route starts the heartbeat sweep only when cron-job.org has missed it, so this Worker is
// a second clock that costs nothing while the first one works. Why and how:
// src/lib/observability/standby-scheduler.ts.
//
// Secrets (set by scripts/cloudflare-standby-deploy.mjs, never in this file): CRON_SECRET.
// Plain variable (wrangler.toml): PHOENIX_URL.

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(tick(env));
  },
  // A GET with no secret answers only that the Worker is alive; it never calls Phoenix.
  async fetch() {
    return new Response("Phoenix standby scheduler: alive. It runs on its own clock every 10 minutes.\n", {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },
};

async function tick(env) {
  const response = await fetch(`${env.PHOENIX_URL}/api/cron/standby-tick`, {
    headers: { authorization: `Bearer ${env.CRON_SECRET}`, "user-agent": "phoenix-standby-scheduler" },
    method: "GET",
    signal: AbortSignal.timeout(25_000),
  });
  const body = await response.text();
  // Cloudflare keeps this line in the Worker's logs; Phoenix's own heartbeat is the real record.
  console.log(`standby-tick ${response.status} ${body.slice(0, 300)}`);
  if (!response.ok) throw new Error(`standby-tick answered ${response.status}`);
}
