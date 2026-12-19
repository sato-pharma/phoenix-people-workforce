---
paths:
  - "src/lib/crm/{sync-run-groups,cutover,housekeeping-scheduler,vendor-row-types}.ts"
  - "src/lib/platform/in-process-host.ts"
  - "tests/crm-cutover.test.ts"
---

# Module memory — Field CRM sync — the retired iReports360 sync's record, the cutover switch and the housekeeping timer

**Scope:** What outlived the iReports360 sync: the vendor sync-run log and its history panel, the cutover and retirement switch (crm_cutover), the in-process host guards, and the CRM housekeeping timer (contact-master refresh, probation double-visit capture). The poller and every vendor call were removed on 6 November 2026.

Loaded because this session opened a file of this module (or the module-memory hook matched the work). **It binds exactly like AGENTS.md.** A rule or fact learned here goes into **Rules** below, in the same PR as the work; if a rule changed, EDIT its line — never add a second one that contradicts it. How it all works — the 1,200-byte bullet limit, the first-bold-span rule, the notes and the fold: `docs/module-memory.md`.

<!-- module-memory:rules:begin — hand-written; add this module's rules here -->
## Rules

- 🔴 **THE SYNC RUN LOG IS READ THROUGH `(status, started_at)` AND `(status, completed_at desc)` — NEVER DROP EITHER AS UNUSED-LOOKING** (26 Oct 2026, load audit). The reaper read all 48,182 rows for its 0 or 1 running row (36 ms, 0.1 ms now) and `readDeepRunMarkers` went from 11.9 ms to 1.0 ms. `getLatestSuccessfulSyncRunFor` stays a 10.7 ms whole-table read on purpose: 99.9% of rows are successes, so no index helps it. Pinned by `tests/db-load-sweep-skipscan.test.ts`; account: `docs/perf/2026-10-25-db-load-baseline.md`.
- 🔴 **iREPORTS360 IS RETIRED — `vendor_sync_retired_at` = 6 NOV 2026 03:16 CAIRO, ON THE OWNER'S WORD, AND ITS CODE IS GONE** ("no more accepted visits or records on old crm"). Last pull: parity 28 Oct–6 Nov 318 = 318; its rows stay and every report keeps reading them through the combined views. A module once wired to the old CRM is REWIRED to Phoenix CRM, never closed (his words, same night). Never restore a vendor call, job, button or the `IREPORTS360_*` secrets without his own words. Account and the poller's five retired rules: `docs/crm-cutover-runbook.md`, "Done — iReports360 retired".
- 🔴 **THE HOUSEKEEPING TIMER RUNS UNCONDITIONALLY — NEVER GATE IT ON `vendor_sync_retired_at` AGAIN** (6 Nov 2026). With the poller deleted it is the ONLY caller of the contact-master refresh and the probation double-visit capture; an unreadable or unset setting would stop both silently. It keeps the in-process host guards (`src/lib/platform/in-process-host.ts`, still switched by `PHOENIX_LIVE_CRM_POLL` — the name is historical, never rename or remove it). Pinned by `tests/crm-cutover.test.ts`.
- 🔴 **CLOSING iREPORTS360 NEVER SETS A CUTOVER DATE — `vendor_sync_retired_at` STANDS ALONE SINCE `20261031150000`** (31 Oct 2026). Every team already moves on its own start date; the global `cutover_date` would also pick the month decision 18 never charges, switch the KPI rules and open vacation-day requests — the owner's money decision, never a side effect of closing the API. Never re-add `crm_cutover_retire_needs_date`, never make `parseCrmCutoverRow` drop an undated retirement, and never retire while `crm_visits_unified` still serves a recent `source = 'ireports360'` row (36 active people on 31 Oct: 9 with no Phoenix visit, 27 with days recorded only in iReports360). Order: `docs/crm-cutover-runbook.md`, "Closing iReports360 when every team started on its own date". Pinned by `tests/crm-cutover.test.ts`.
<!-- module-memory:rules:end -->

**Memory notes (9):** `.claude/module-notes/crm-sync.md` — open it before acting on anything this module's notes may cover.
