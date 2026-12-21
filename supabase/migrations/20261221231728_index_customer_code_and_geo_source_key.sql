-- index_customer_code_and_geo_source_key
--
-- WHAT THIS CHANGES: two plain btree indexes, nothing else —
--   public.source_of_sales_customer_map (customer_code)
--   public.geo_locations (source_key)
--
-- WHY: the database host saturated on 21 Dec 2026, 15:29–15:50 Cairo, and every screen that waited past 15 s
-- failed. The single costliest statement on production (pg_stat_statements, 15–21 Dec 2026) was
-- `source_of_sales_customer_map where customer_code = any($1)` from loadSheetPharmacies
-- (src/lib/venues/distributor-address-pin-service.ts): 58,234 calls at 122.8 ms mean, 622 buffers a call,
-- 14.5% of ALL statement time. No index leads with customer_code: the unique key is
-- (distributor_code, customer_code), and the two customer_code indexes are partial `where active` while the read
-- has no active filter (it drops inactive rows in code), so Postgres 17 walks the whole composite index for every
-- call (EXPLAIN: Index Cond on the second column, 677 buffers, 85 ms for 40 codes). The same function reads
-- geo_locations by source_key alone against a (source_type, source_key) key: 44,014 calls at 11.7 ms, 320 buffers.
-- Both become a direct lookup.
--
-- LOCK: a plain CREATE INDEX blocks writes to the table while it builds — about a second here
-- (source_of_sales_customer_map 109,920 rows / 23 MB; geo_locations 15,052 rows / 5 MB).
--
-- ROLLBACK:
--   drop index if exists public.source_of_sales_customer_map_customer_code_btree_idx;
--   drop index if exists public.geo_locations_source_key_lookup_idx;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.
-- This file is neither: it adds two indexes and changes no row.

begin;

create index if not exists source_of_sales_customer_map_customer_code_btree_idx
  on public.source_of_sales_customer_map using btree (customer_code);

create index if not exists geo_locations_source_key_lookup_idx
  on public.geo_locations using btree (source_key);

commit;
