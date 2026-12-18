---
name: the-15-dec-freeze-was-postgrest-connections-filling-the-4gb-box
description: "15 Dec 2026 16:49-16:53 Cairo the production database machine (Medium, 3,864 MB) ran out of memory and froze; the memory sits in PostgREST's ~29 pooled connections, and `notify pgrst, 'reload schema'` gives it back within a minute with no failed request."
metadata:
  node_type: memory
  type: project
---

Measured 15 Dec 2026 from the worker's `db_host` lines (read across its earlier deployments), all Cairo:

- 16:30 free 1,904 MB, swap 251 -> 16:38 free 313, swap 259 -> 16:43 free 293, swap 1,023 (full, 1 GB) ->
  16:49:38 free 157 -> last served request 16:49:46 -> `autovacuum worker took too long to start` 16:50:48 ->
  every service boots 16:52:22, Postgres 16:52:24, last PostgREST 503 at 16:53:00. cpuCount 2 and memTotalMb 3,864
  on both sides, so NOT a resize. 1,919 failed requests logged; requests from 16:49:47 to 16:51:43 left almost no log.
- **The memory is in PostgREST's pooled connections.** Three memory returns line up with pool events: schema
  reloads at 15:31:20 (1,096 -> 1,949) and 16:30:28 (664 -> 1,904), and the pool's own 30-minute recycle at
  16:01 (583 -> 1,329). 16:19 (608 -> 1,574) matches neither. The freeze came 19 minutes after the 16:30 reload.
- **Proved by doing it:** 17:12:33 `notify pgrst, 'reload schema'` -> connections 29 -> 8, free 382 -> 1,503 MB,
  swap 564 -> 105 by 17:13:23, 0 of 3,413 requests failed. It retires idle connections and lets busy ones finish.
- **What grew: saved queries.** PostgREST kept a prepared copy of every query shape on every connection (another
  session's finding, PR 1192, live since 17:20 as a role setting on `authenticator`). With it off, a connection
  levels out at about 30 MB after 12 minutes; the pool's maximum of 40 is about 1.2 GB.
- The low-memory alarm (under 100 MB for five minutes) did NOT fire: the machine froze at 157 MB.

**Why:** the 4 GB size was bought to stop this and did not; the pool refills it in 13-20 minutes at a busy hour.
**How to apply:** on a low `memAvailableMb` with swap climbing, reload the schema first, then look for load.
Two fixes followed the same evening: 1192 (the cause) and 1194 (the alarm line from 100 to 400 MB, and the worker
refreshing the connections itself on the first low reading; check that it merged). What one connection holds is read
by calling `rest_connection_memory()` THROUGH the API. Two sessions fixed this at once, so look for a sibling's
migration in production's ledger before starting on an incident. The compute size stays the
owner's money decision on the Supabase screen. Related: [[the-25-oct-restart-was-the-2gb-box-swapping-again]],
[[a-database-restart-can-be-a-compute-resize]].
