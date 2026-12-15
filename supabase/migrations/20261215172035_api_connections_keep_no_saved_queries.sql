-- api_connections_keep_no_saved_queries
--
-- WHAT THIS CHANGES: the database's API layer (PostgREST) stops keeping a prepared copy of every query on
--   every connection. A request is still sent with its values as parameters; it is planned each time.
--
-- WHY (production restart, 15 Dec 2026, 16:52 Cairo): the machine ran out of memory. 157 MB was left of
--   3,864 MB and the 1 GB swap was full when it stopped answering, and 42 requests failed with a 5xx. PostgREST
--   never drops a prepared statement before its connection is recycled (30 minutes), and Phoenix sends many
--   different queries: 976 shapes in the 20 minutes after the restart, about 343 of them on each of 29
--   connections. Memory therefore fell from the moment a pool opened until it was recycled, deepest in the
--   busiest hour.
--
-- MEASURED: 140 of production's own queries, prepared in one session, took it from 2.3 MB to 26.7 MB. On
--   staging, the same 200 table reads left a connection at 28 to 35 MB with this on and 6.4 MB with it off.
--
-- WHAT IT COSTS: parsing and planning on each request. 1.31 ms a call, weighted over the 247 busiest read
--   shapes on production, against 8.86 ms to run one. The dearest (crm_visits_unified) plans in 21 ms.
--
-- ROLLBACK: alter role authenticator reset pgrst.db_prepared_statements; then notify pgrst, 'reload config';

alter role authenticator set pgrst.db_prepared_statements = 'false';

-- PostgREST reads this when it loads its config. Connections already open keep what they saved until they
-- are recycled, at most 30 minutes later.
notify pgrst, 'reload config';
