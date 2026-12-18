---
paths:
  - "src/lib/observability/query-stats-snapshot.ts"
  - "app/api/cron/db-health-snapshot/**"
  - "scripts/index-advice.mjs"
  - "scripts/lib/index-advice.mjs"
  - "supabase/migrations/*{index_advice,pgaudit,saved_queries,auth_bundle}*"
  - "tests/index-advice-and-pgaudit*"
  - "tests/api-connections-keep-no-saved-queries*"
  - "src/lib/phoenix-crm/server/manager-plan-writers.ts"
  - "app/api/employees/*/photo/**"
  - "tests/fewer-employees-reads*"
---

# Module memory — Database — slow queries, index advice and the pgaudit log

**Scope:** The nightly pg_stat_statements snapshot, the index advisor's capture and what may be built from it, and pgaudit's record of schema and permission changes.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE INDEX ADVISOR ONLY ADVISES, AND PGAUDIT LOGS SCHEMA AND PERMISSION CHANGES ONLY** (owner, 15 Dec 2026). `node scripts/index-advice.mjs` prints `pg_index_advice`. Never build a suggestion by hand or automatically: a worthwhile one (planned cost down 20%+) ships as a migration; one an existing valid, non-partial index of the same kind already STARTS with moves to `covered`. Function calls are left out (`pg_stat_statements.track = top` hides their work). `hypopg.use_real_oids` is set in the BODY with `set_config`, never as a SET clause: it fails when hypopg is not loaded. `pgaudit.log` stays `ddl, role`; read it with the Supabase MCP `query_logs` (`docs/owner-operations-recipes.md`, "Database").
- 🔴 **THE INDEX ADVICE RUNS ONLY IN pg_cron JOB `phoenix-index-advice`, NEVER THROUGH THE API OR A POOLED CONNECTION** (15 Dec 2026, `20261215132258`). `index_advisor()` runs `deallocate all`, so called through PostgREST it dropped the prepared statements of the connection it was given and the next requests there failed with 26000 (`/api/auth/pulse` on production; 26 of 120 reads on staging after one capture). Never grant `phx_capture_index_advice` or its `_run()` to `service_role`, never call them from a route or a script. The 90 s limit is in the cron COMMAND, because one on the function does nothing over a direct connection; the body stops asking after 60 s. Run one now: `docs/owner-operations-recipes.md`, "Database". Account: `docs/observability.md`, "The in-house register". Pinned by `tests/index-advice-and-pgaudit.test.ts`.
- 🔴 **POSTGREST KEEPS NO PREPARED STATEMENTS ON PRODUCTION — NEVER TURN `pgrst.db_prepared_statements` BACK ON** (15 Dec 2026, `20261215172035`). It drops one only when the connection is recycled (30 minutes), and Phoenix sends ~977 query shapes: 29 connections filled the 3,864 MB machine until it stopped answering at 16:49 Cairo, 42 requests failed. Planning each time costs ~1.3 ms a call. The setting lives on the role `authenticator`, so a restored or new project comes back without it. 🔴 A fall in free memory that ends when the pool is replaced is memory held by connections, not a heavy query: read the worker's `db_host` lines beside `pg_stat_activity.backend_start`. Account: `docs/observability.md`, "Memory held by the API's connections".
- 🔴 **THE PHOENIX CRM PLANNER ROSTERS ARE READ ONCE FOR EVERYBODY WHO ASKS TOGETHER — `unstable_cache` DOES NOT JOIN CALLERS** (15 Dec 2026). Every Phoenix CRM page builds its viewer through `loadProductManagerRoster` and `loadTrainingManagerRoster`; each time their five minutes ran out, every request in that moment read them again (28 in ten seconds at 16:55 Cairo). `readRoleRosterOnce` (`memoInFlight`, zero lifetime) sits INSIDE the cached function, because the cache starts its own refresh per caller: outside it would join nobody. Never give it a lifetime — the roster would grow older than five minutes. Pinned by `tests/fewer-employees-reads.test.ts`.
- 🔴 **A CACHED COPY'S AGE COMES FROM A STAMP INSIDE IT — `unstable_cache` NEVER THROWS WHEN ITS REFRESH FAILS** (owner, 15 Dec 2026: *"fix the CRM manager lists outliving their limit in an outage"*). Inside a request it hands back the old copy, refreshes behind the page and only logs a failure, so a `catch` around it never runs in an outage and stamping the answer `Date.now()` makes an old copy look new for ever. `rosterWithinLimit` (`phoenix-crm/server/manager-plan-writers.ts`) reads the stamp: past fifteen minutes it reads the roster itself and waits, and answers nobody only if that read fails — a quiet spell ages a copy too, with the database well. The suite's `next/cache` stub keeps nothing and cannot show this; `tests/crm-roster-age-limit.test.ts` runs Next's real function in its own process.
- 🔴 **AN EMPLOYEE'S PICTURE IS SHOWN WITHOUT READING HIS MANAGER WHEN THE SEAT CANNOT DEPEND ON IT — CHANGING ONE ALWAYS READS THE RECORD** (15 Dec 2026). `GET /api/employees/:hrId/photo` runs once per face, and read `employees` each time: 2,128 of the 7,449 reads between 16:00 and 17:00 Cairo. `assertCanViewTargetPhoto` now asks `canSeeEmployee` with no manager first, so a whole-company seat and a person's own picture cost no read; every other seat still reads the manager and is still refused. `POST` and `DELETE` keep the read: it is what answers "not found" before a write. Pinned by `tests/fewer-employees-reads.test.ts`.
- 🔴 **`phx_auth_session_bundle` KEYS A TEST ACCOUNT ON THE EMPLOYEE IT MIRRORS — A KEY, NEVER A DECISION** (15 Dec 2026, `20261215174808`). It used to key on the test account's own blank `hr_id`, so the app read that employee in a second call on every request (265 in an hour for one test login). The mirrored person is still read fresh each time, so a test account stops the day that person leaves; every refusal stays in `resolveSessionState`, and its second read stays when the key differs AND when the ten-minute copy stands in for a failed login call: a test account is never let in on the copy alone. A change to this function is rehearsed over every account in a rolled-back block first: each sign-in runs it. Pinned by `tests/auth-session-bundle.test.ts` and `tests/fewer-employees-reads.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
