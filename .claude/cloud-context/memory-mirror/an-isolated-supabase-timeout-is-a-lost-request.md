---
name: an-isolated-supabase-timeout-is-a-lost-request
description: "A lone \"Supabase request timed out\" with no neighbours is one request lost between Railway and Supabase — prove it from edge_logs before touching code; query_logs DOES read edge_logs now."
metadata:
  node_type: memory
  type: project
  originSessionId: e6759558-9658-4a84-9575-3a38c03cc219
  modified: 2026-12-18T12:41:13.991Z
---

18 Dec 2026, 14:36 Cairo: the new-error Telegram "Phoenix CRM admin manager day page failed to load"
(/admin/field-crm/manager-day, Dina Hamdy's day of 17 Dec). Not a code fault:

- The timed-out read (`phoenix_crm_countable_visits_with_history`, `senior_hr_id`) runs in 0.4 ms
  (EXPLAIN ANALYZE, `phoenix_crm_visits_senior_idx`).
- Supabase's `edge_logs` had NO line for that request, while it answered every second of the same
  15 s (5–52 requests/s, all 200). The Node process was healthy (event-loop p99 27 ms).
- The reload 4 s later answered the same read in 986 ms; a third load at 14:37 was clean too.
- 12 isolated single timeouts app-wide in 30 days (no other timeout within 2 min) — about one every
  two to three days. Bursts (16 Dec: 110) are a different thing: a real stall.

**Why:** a timed-out request is deliberately never retried (`fetchWithTimeout` keeps the name
`AbortError` so postgrest-js does not spend 4 × 15 s on it), so one lost request costs one page load,
and the page says "a load failure, not an empty day. Reload the page in a minute."

**How to apply:**
1. `app_error_events.created_at` is the real moment; Railway's log timestamps are batch-ingest times,
   about 4 s later. The request started 15 s before `created_at`.
2. `mcp__supabase-production__query_logs` with `source = 'edge_logs'` WORKS (proven 18 Dec 2026) —
   the trap line in `docs/agents-session-traps-clusters.md` saying query_logs answers "does not exist"
   for edge_logs is stale. Count edge lines per second over the 15 s and look for the request's own URL.
3. No edge line, others answering → lost request. Report it, change no code. Adding a retry on timeout
   is a platform design decision (doubles the wait in a real stall), never a fix for one row.

Related: [[a-refusal-is-named-never-unexplained]]
