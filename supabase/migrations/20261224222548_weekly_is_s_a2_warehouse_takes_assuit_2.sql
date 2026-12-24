-- Weekly Sales: Ibn Sina's Assiut 2 Warehouse (depot 'A2') counts to Assuit 2 on every Ibn Sina feed, from July 2026.
--
-- WHAT
--   1. One row in public.weekly_sales_branch_region_map: distributor_code 'IS-S', 'A2' -> UE Upper Egypt, area UE4.
--   2. The stored public.weekly_sales_rows of that depot, month-cycles from 2026-07, take the same region and area:
--        IS-S  every week so far          CA Cairo, no area       -> UE / UE4
--        IS    July, August, September    CA Cairo, no area       -> UE / UE4
--        IS-L  the week of 2026-10-11     UE Upper Egypt, no area -> UE / UE4
--      Region and area only. No unit, value, stock, week or product column is written, and raw_row stays as the
--      record of how each row was imported.
--
-- WHY
--   Nobody ever mapped 'A2' on IS-S. An unmapped depot is meant to block the upload, but resolveRegion (parser.ts)
--   falls back to normalizeSoft, which strips a trailing digit: 'A2' became 'a', the same as 'A3' Cairo Central
--   Warehouse, so the depot was filed under Cairo without a word. IS did the same until its own 'A2' row landed on
--   2026-10-18 (20261018141640). The one IS-L week was stored before 20261013120001 gave its row the area.
--
--   OWNER RULINGS, 2026-12-24 (asked in chat as multiple choice):
--     the Sato feed  -> "from july"
--     the main feed  -> "Yes, move CNS too", for July to September, so all of this warehouse's sales show under Assiut
--   The area itself is his ruling of 2026-10-13, "wire to assuit 2".
--
-- MONTHLY CLOSING is not touched: this is weekly data only.
--
-- ROLLBACK
--   delete from public.weekly_sales_branch_region_map
--    where distributor_code = 'IS-S' and normalized_branch = 'a2' and updated_by = 'claude-is-s-a2-assuit2-2026-12-24';
--   update public.weekly_sales_rows set region_code = 'CA', region_name = 'Cairo', area_code = null
--    where branch_code = 'A2' and ((distributor_code = 'IS-S' and week_start <= '2026-12-19')
--       or (distributor_code = 'IS' and cycle_month between '2026-07-01' and '2026-09-01'));
--   update public.weekly_sales_rows set area_code = null
--    where branch_code = 'A2' and distributor_code = 'IS-L' and week_start = '2026-10-11';
--
-- Idempotent: the insert takes the table's own unique key, and the update skips a row already on UE / UE4.

insert into public.weekly_sales_branch_region_map (
  distributor_code, raw_branch, normalized_branch, source_file_type, branch_header_raw,
  region_code, region_name, area_code, excluded, created_by, updated_by
)
values
  ('IS-S', 'A2', 'a2', 'any', 'Assiut 2 Warehouse', 'UE', 'Upper Egypt', 'UE4', false, 'B-10', 'claude-is-s-a2-assuit2-2026-12-24')
on conflict (distributor_code, source_file_type, normalized_branch, coalesce(branch_column_index, -1))
  do nothing;

update public.weekly_sales_rows
   set region_code = 'UE', region_name = 'Upper Egypt', area_code = 'UE4'
 where distributor_code in ('IS', 'IS-S', 'IS-L')
   and branch_code = 'A2'
   and cycle_month >= date '2026-07-01'
   and (region_code, area_code) is distinct from ('UE', 'UE4');
