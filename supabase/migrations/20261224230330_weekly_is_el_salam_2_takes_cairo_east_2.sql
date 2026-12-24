-- Weekly Sales: Ibn Sina's El-Salam 2 (depot '29') counts to Cairo East 2 on the main feed, from September 2026.
--
-- WHAT
--   1. public.weekly_sales_branch_region_map, distributor_code 'IS', depot '29': area CA3 Cairo East 1 -> CA4 Cairo East 2.
--   2. The stored public.weekly_sales_rows of that depot on 'IS', month-cycles from 2026-09: area CA3 -> CA4.
--      Area only. No region, unit, value, stock, week or product column is written, and raw_row stays as the record of
--      how each row was imported.
--
-- WHY
--   One depot counted to two areas. IS-S and IS-L map it to Cairo with no area, and Weekly Sales then reads the branch
--   NAME, which names one area exactly: El-Salam City, Cairo East 2. The main feed's own row said Cairo East 1 since
--   August, so from September its rows were stored there. Before September they carried no area and read as Cairo East 2.
--
--   OWNER RULING, 2026-12-24 (asked in chat as multiple choice): "Move CNS to Cairo East 2", so the three feeds agree.
--   IS-S and IS-L are left as they are.
--
-- MONTHLY CLOSING is not touched: this is weekly data only.
--
-- ROLLBACK
--   update public.weekly_sales_branch_region_map set area_code = 'CA3', updated_by = 'rollback', updated_at = now()
--    where distributor_code = 'IS' and normalized_branch = '29' and updated_by = 'claude-is-el-salam-2-2026-12-24';
--   update public.weekly_sales_rows set area_code = 'CA3'
--    where distributor_code = 'IS' and branch_code = '29' and area_code = 'CA4'
--      and cycle_month >= '2026-09-01' and week_start <= '2026-12-20';
--
-- Idempotent: both updates act only where the area is still CA3. area_name on the map follows from the table's own
-- BEFORE trigger.

update public.weekly_sales_branch_region_map
   set area_code = 'CA4', updated_by = 'claude-is-el-salam-2-2026-12-24', updated_at = now()
 where distributor_code = 'IS'
   and normalized_branch = '29'
   and area_code = 'CA3';

update public.weekly_sales_rows
   set area_code = 'CA4'
 where distributor_code = 'IS'
   and branch_code = '29'
   and cycle_month >= date '2026-09-01'
   and area_code = 'CA3';
