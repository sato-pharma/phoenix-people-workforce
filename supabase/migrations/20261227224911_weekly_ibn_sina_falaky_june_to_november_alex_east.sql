-- Weekly Sales: Ibn Sina's Falaky branch (depot '45') counts to Alex East for June to November 2026 too.
--
-- WHAT
--   The stored public.weekly_sales_rows of that depot on 'IS', 'IS-S' and 'IS-L', month-cycles 2026-06 to 2026-11:
--   area AB3 Alex West -> AB1 Alex East (352 rows). Area only. No region, unit, value, stock, week or product column is
--   written, and raw_row stays as the record of how each row was imported.
--
-- WHY
--   20261227224440 moved the branch from December. OWNER, 2026-12-28 (in chat): "Move June to November".
--   May 2026 (19 rows) stays on Alex West: he did not name it.
--
-- MONTHLY CLOSING is not touched: this is weekly data only.
--
-- ROLLBACK
--   update public.weekly_sales_rows set area_code = 'AB3'
--    where distributor_code in ('IS', 'IS-S', 'IS-L') and branch_code = '45' and area_code = 'AB1'
--      and cycle_month between '2026-06-01' and '2026-11-01';
--
-- Idempotent: it acts only where the area is still AB3.

update public.weekly_sales_rows
   set area_code = 'AB1'
 where distributor_code in ('IS', 'IS-S', 'IS-L')
   and branch_code = '45'
   and cycle_month between date '2026-06-01' and date '2026-11-01'
   and area_code = 'AB3';
