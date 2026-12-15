---
paths:
  - "src/lib/observability/query-stats-snapshot.ts"
  - "app/api/cron/db-health-snapshot/**"
  - "scripts/index-advice.mjs"
  - "scripts/lib/index-advice.mjs"
  - "supabase/migrations/*{index_advice,pgaudit}*"
  - "tests/index-advice-and-pgaudit*"
---

# Module memory — Database — slow queries, index advice and the pgaudit log

**Scope:** The nightly pg_stat_statements snapshot, the index advisor's capture and what may be built from it, and pgaudit's record of schema and permission changes.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE INDEX ADVISOR ONLY ADVISES, AND PGAUDIT LOGS SCHEMA AND PERMISSION CHANGES ONLY** (owner: "index_advisor pgaudit", 15 Dec 2026). The nightly `db-health-snapshot` then runs `phx_capture_index_advice()` into `pg_index_advice`; `node scripts/index-advice.mjs` prints it. Never build a suggestion by hand or automatically: a worthwhile one (planned cost down 20%+) ships as a migration. A suggestion an existing valid, non-partial index of the same kind already STARTS with is never offered: it moves to `covered`, naming that index (owner, 15 Dec 2026 — the first capture offered two duplicates). Function calls are left out because production has `pg_stat_statements.track = top`, so the work inside them is invisible to the advisor. 🔴 `hypopg.use_real_oids` is set in the BODY with `set_config`, never as a SET clause: the clause fails when hypopg is not loaded yet. `pgaudit.log` stays `ddl, role`; read it with the Supabase MCP `query_logs` (recipe in `docs/owner-operations-recipes.md`, "Database").
<!-- module-memory:rules:end -->

**Memory notes (0):** none filed under this module yet.
