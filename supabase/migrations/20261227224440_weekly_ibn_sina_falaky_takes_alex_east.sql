-- Weekly Sales: Ibn Sina's Falaky branch in Alexandria (depot '45') counts to Alex East on every feed, from December 2026.
--
-- WHAT
--   1. public.weekly_sales_branch_region_map, feeds 'IS', 'IS-S' and 'IS-L', depot '45': area AB3 Alex West -> AB1 Alex East.
--   2. The stored public.weekly_sales_rows of that depot on the three feeds, month-cycles from 2026-12: area AB3 -> AB1
--      (72 rows). Area only. No region, unit, value, stock, week or product column is written, and raw_row stays as the
--      record of how each row was imported.
--
-- WHY
--   OWNER RULING, 2026-12-28 (in chat, about the Falaky branch): "should be alex east". The Alex West area was put on this
--   depot by the bulk fill of 2026-08-12 and copied to IS-L by its seed; it was never a ruling.
--   He named no month, so the move starts at the open month. June to November stay on Alex West.
--   The depot is one place, so the three feeds move together, as Assiut 2 did. Every sales line moves with it.
--
-- NOT TOUCHED: Pharma Overseas's own الفلكي branches, Ibn Sina's Alexandria Center (depot '42'), and the Monthly Closing,
--   which reads each pharmacy's own brick.
--
-- ROLLBACK
--   update public.weekly_sales_branch_region_map set area_code = 'AB3', updated_by = 'rollback', updated_at = now()
--    where distributor_code in ('IS', 'IS-S', 'IS-L') and normalized_branch = '45' and updated_by = 'claude-is-falaky-2026-12-28';
--   update public.weekly_sales_rows set area_code = 'AB3'
--    where distributor_code in ('IS', 'IS-S', 'IS-L') and branch_code = '45' and area_code = 'AB1'
--      and cycle_month >= '2026-12-01';
--
-- Idempotent: both updates act only where the area is still AB3. area_name on the map follows from the table's own
-- BEFORE trigger.

update public.weekly_sales_branch_region_map
   set area_code = 'AB1', updated_by = 'claude-is-falaky-2026-12-28', updated_at = now()
 where distributor_code in ('IS', 'IS-S', 'IS-L')
   and normalized_branch = '45'
   and area_code = 'AB3';

update public.weekly_sales_rows
   set area_code = 'AB1'
 where distributor_code in ('IS', 'IS-S', 'IS-L')
   and branch_code = '45'
   and cycle_month >= date '2026-12-01'
   and area_code = 'AB3';
