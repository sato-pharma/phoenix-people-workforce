-- production_planning_order_timing
--
-- WHAT THIS CHANGES: two columns for the Production Planner's "When to order" tab.
--   prodplan_products.sales_product_code   the product's own code in the monthly closing (IV001). Null = not
--                                          linked, and the tab says so. Two factories may carry one code
--                                          (Royafloxacin 500 mg).
--   prodplan_settings.reorder_safety_days  days kept between an order arriving and the stock running out.
-- and links the five products that have closing sales.
--
-- WHY: the reorder alarm counts batches, and a batch is a different length of time for every product. On the
-- July to November 2026 closings a batch of Saginkgo (1,000 boxes) lasts about six days and a batch of Ivyronc
-- (12,500 bottles) about seven weeks. The tab turns the batches in stock into dates.
--
-- ROLLBACK: alter table public.prodplan_products drop column sales_product_code;
--           alter table public.prodplan_settings drop column reorder_safety_days;

begin;

alter table public.prodplan_products
  add column if not exists sales_product_code text;

alter table public.prodplan_settings
  add column if not exists reorder_safety_days integer not null default 30;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'prodplan_products_sales_code_shape') then
    alter table public.prodplan_products
      add constraint prodplan_products_sales_code_shape
      check (sales_product_code is null or sales_product_code ~ '^[A-Z]{2}[0-9]{3}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'prodplan_settings_safety_days_range') then
    alter table public.prodplan_settings
      add constraint prodplan_settings_safety_days_range
      check (reorder_safety_days between 0 and 365);
  end if;
end $$;

comment on column public.prodplan_products.sales_product_code is
  'The product''s code in the monthly closing (IV001). Null = not linked; the When to order tab says so.';
comment on column public.prodplan_settings.reorder_safety_days is
  'Extra days kept between an order arriving and the stock running out, on the When to order tab.';

update public.prodplan_products p
   set sales_product_code = v.sales_code
  from (values
    ('IVYRONC', 'IV001'),
    ('GUAMUSIN', 'GU001'),
    ('SAGINKGO', 'SA001'),
    ('ROYAFLOXACIN', 'RO001'),
    ('ROYAFLOXACIN_EGPI', 'RO001')
  ) as v(code, sales_code)
 where p.code = v.code
   and p.sales_product_code is null;

commit;
