import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { claimJobLease, createJobLeaseKeeper, isTransientLeaseTransportFailure, type JobLeaseRpcClient } from "../src/lib/platform/job-lease.ts";

/**
 * ONE CRM POLLER ACROSS EVERY PROCESS (23 Oct 2026 audit, P5-05).
 *
 * The live poller was a singleton per PROCESS only; the deploy overlap and a standby each ran their
 * own. It now claims a lease in public.job_leases before every tick and stands by when another live
 * process holds it. The lease must never be the reason the CRM stops: until the migration is applied
 * (or whenever the lease cannot be read) every claim answers "held", exactly today's behaviour.
 */

/** An in-memory claim_job_lease with the migration's semantics: free, ours, or expired → ours. */
function fakeLeaseDb(nowRef: { ms: number }) {
  const rows = new Map<string, { expiresMs: number; holder: string }>();
  const client: JobLeaseRpcClient = {
    async rpc(fn, args) {
      assert.equal(fn, "claim_job_lease");
      const key = String(args.p_job_key);
      const holder = String(args.p_holder);
      const row = rows.get(key);
      if (!row || row.holder === holder || row.expiresMs < nowRef.ms) {
        rows.set(key, { expiresMs: nowRef.ms + Number(args.p_ttl_seconds) * 1000, holder });
      }
      const current = rows.get(key)!;
      return { data: [{ expires_at: new Date(current.expiresMs).toISOString(), held: current.holder === holder, holder: current.holder }], error: null };
    },
  };
  return client;
}

export async function runJobLeaseTests() {
  const clock = { ms: Date.parse("2026-10-23T10:00:00Z") };
  const db = fakeLeaseDb(clock);

  const a = createJobLeaseKeeper({ client: () => db, holder: "host-a:1:aaaa", jobKey: "crm-live-poll", ttlSeconds: 180 });
  const b = createJobLeaseKeeper({ client: () => db, holder: "host-b:1:bbbb", jobKey: "crm-live-poll", ttlSeconds: 180 });

  assert.equal(await a.ensure(), true, "the first process claims the lease");
  assert.equal(await b.ensure(), false, "a second live process stands by — two pollers never tick together");
  clock.ms += 60_000;
  await a.renew();
  clock.ms += 150_000; // 210 s after the first claim: past the ttl of the FIRST claim, inside the renewal's
  assert.equal(await b.ensure(), false, "a holder that keeps renewing keeps the lease through a long run");
  clock.ms += 200_000; // the holder died: no renewal
  assert.equal(await b.ensure(), true, "once the holder stops renewing, the standby takes over within the ttl");
  assert.equal(await a.ensure(), false, "and the old holder, if it was only stalled, now stands by");

  // Fail open: no function yet (migration not applied), any error, or an unreadable answer.
  const missing: JobLeaseRpcClient = {
    async rpc() {
      return { data: null, error: { code: "PGRST202", message: "Could not find the function public.claim_job_lease" } };
    },
  };
  const result = await claimJobLease(missing, { holder: "h", jobKey: "crm-live-poll", ttlSeconds: 180 });
  assert.equal(result.held, true, "before the migration is applied the poller runs exactly as it did");
  assert.equal(result.reason, "lease_unavailable");
  const throwing: JobLeaseRpcClient = {
    rpc() {
      throw new Error("network down");
    },
  };
  assert.equal((await claimJobLease(throwing, { holder: "h", jobKey: "k", retryDelayMs: 0, ttlSeconds: 180 })).held, true, "a lease that cannot be read never stops the poller");

  // ONE DROPPED CONNECTION IS NOT AN OUTAGE (10 Dec 2026, 06:18 Cairo: crm-housekeeping "TypeError: fetch failed",
  // the next tick fine). supabase-js hands a thrown fetch back as { code: "", message: "TypeError: fetch failed" }.
  const flaky = (failures: Array<{ code: string; message: string } | Error>) => {
    const calls = { n: 0 };
    const client: JobLeaseRpcClient = {
      async rpc(fn, args) {
        calls.n += 1;
        const failure = failures.shift();
        if (failure instanceof Error) throw failure;
        if (failure) return { data: null, error: failure };
        return fakeLeaseDb({ ms: Date.parse("2026-12-10T04:18:43Z") }).rpc(fn, args);
      },
    };
    return { calls, client };
  };
  const dropped = flaky([{ code: "", message: "TypeError: fetch failed" }]);
  const afterDrop = await claimJobLease(dropped.client, { holder: "h", jobKey: "crm-housekeeping", retryDelayMs: 0, ttlSeconds: 1200 });
  assert.equal(afterDrop.reason, "acquired", "🔴 a dropped connection is asked again, and the second ask claims the lease");
  assert.equal(dropped.calls.n, 2, "exactly one retry");
  const thrown = flaky([new TypeError("fetch failed")]);
  assert.equal((await claimJobLease(thrown.client, { holder: "h", jobKey: "k", retryDelayMs: 0, ttlSeconds: 60 })).reason, "acquired", "a thrown fetch failure is retried too");
  const twice = flaky([{ code: "", message: "TypeError: fetch failed" }, { code: "", message: "TypeError: fetch failed" }]);
  assert.equal((await claimJobLease(twice.client, { holder: "h", jobKey: "k", retryDelayMs: 0, ttlSeconds: 60 })).reason, "lease_unavailable", "only once — a second drop is reported");
  assert.equal(twice.calls.n, 2);
  const missingOnce = flaky([{ code: "PGRST202", message: "Could not find the function public.claim_job_lease" }]);
  await claimJobLease(missingOnce.client, { holder: "h", jobKey: "k", retryDelayMs: 0, ttlSeconds: 60 });
  assert.equal(missingOnce.calls.n, 1, "a PostgREST-coded error is a real answer — never retried");
  const timedOut = flaky([{ code: "", message: "AbortError: Supabase request timed out." }]);
  await claimJobLease(timedOut.client, { holder: "h", jobKey: "k", retryDelayMs: 0, ttlSeconds: 60 });
  assert.equal(timedOut.calls.n, 1, "a timeout already cost the client's whole budget — never retried");
  assert.equal(isTransientLeaseTransportFailure({ code: "57P01", message: "terminating connection" }), false);
  assert.equal(isTransientLeaseTransportFailure(Object.assign(new TypeError("fetch failed"), { cause: new Error("ECONNRESET") })), true);

  // The keeper: one unreadable tick is a WARNING; the Super Admin's ERROR only when the next tick is unreadable too.
  const captured: Array<{ line: string; stream: "err" | "out" }> = [];
  const originalError = console.error;
  const originalLog = console.log;
  console.error = (line: unknown) => captured.push({ line: String(line), stream: "err" });
  console.log = (line: unknown) => captured.push({ line: String(line), stream: "out" });
  try {
    const drop = { code: "", message: "TypeError: fetch failed" };
    const blip = flaky([drop, drop]);
    const keeper = createJobLeaseKeeper({ client: () => blip.client, holder: "h", jobKey: "crm-housekeeping", retryDelayMs: 0, ttlSeconds: 1200 });
    assert.equal(await keeper.ensure(), true, "an unreadable lease still runs the tick");
    assert.equal(await keeper.ensure(), true, "and the next tick claims it normally");
    assert.equal(captured.filter((c) => c.stream === "err" && c.line.includes("job_lease_unavailable")).length, 0, "🔴 a one-tick blip raises NO error");
    assert.equal(captured.filter((c) => c.line.includes("job_lease_unavailable_once")).length, 1, "it is said once, as a warning");
    captured.length = 0;
    const outage = flaky([drop, drop, drop, drop, drop, drop]);
    const down = createJobLeaseKeeper({ client: () => outage.client, holder: "h", jobKey: "crm-housekeeping", retryDelayMs: 0, ttlSeconds: 1200 });
    await down.ensure();
    await down.ensure();
    await down.ensure();
    const errors = captured.filter((c) => c.stream === "err" && c.line.includes("\"job_lease_unavailable\""));
    assert.equal(errors.length, 1, "a lease unreadable on two ticks running raises the error, once per process");
  } finally {
    console.error = originalError;
    console.log = originalLog;
  }
  const blank: JobLeaseRpcClient = {
    async rpc() {
      return { data: [], error: null };
    },
  };
  assert.equal((await claimJobLease(blank, { holder: "h", jobKey: "k", ttlSeconds: 180 })).held, true);

  // The migration: one table, RLS on, browser roles locked out, takeover only when free/ours/expired.
  const migration = readFileSync("supabase/migrations/20261023140000_job_leases.sql", "utf8");
  assert.match(migration, /create table if not exists public\.job_leases/);
  assert.match(migration, /alter table public\.job_leases enable row level security;/);
  assert.match(migration, /revoke all on public\.job_leases from anon, authenticated;/);
  assert.match(migration, /where l\.holder = excluded\.holder or l\.expires_at < now\(\);/, "a live holder's lease is never taken");
  assert.match(migration, /revoke execute on function public\.claim_job_lease\(text, text, integer\) from public, anon, authenticated;/);
}
