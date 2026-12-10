-- sos_even_split_roster_weight
--
-- WHAT THIS CHANGES: sos_even_split_roster gains a per-area `weight` (numeric, not null, default 1,
-- always > 0), and phx_sos_rows_attributed shares an even-split customer's month across its roster
-- by weight / sum(weight) instead of 1 / n. The remainder of the rounding still lands on the first
-- area by area_code, exactly as before.
--
-- WHY: the owner, 2026-12-10 (Cairo evening), about CNS November and December 2026: "IN NOVEMBER
-- AND DECEMBER GIVE THE BIGGER EZ SHARE TO GIZA NOT CAIRO MINA FAROUK MUST NEVER EXCEED 90%", then
-- "MUST NEVER EXCEED 89.8% IN SEMESTER". The roster could only share a customer equally, so a
-- larger Giza share needs a weight. The November rows are weighted by a data update after the
-- application code that reads the weight is serving; this file changes no row's weight.
--
-- EVERY EXISTING MONTH IS UNCHANGED: every row takes weight 1, and with equal weights
-- round(qty * 1 / n, 6) is round(qty / n, 6) and the first-area remainder is the same, so the
-- function returns exactly what it returned before for every period.
--
-- ROLLBACK: re-create phx_sos_rows_attributed from 20260826190000_sos_even_split_ez.sql (the 1 / n
-- shares), then `alter table public.sos_even_split_roster drop column weight;`.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

alter table public.sos_even_split_roster
  add column if not exists weight numeric not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sos_even_split_roster_weight_positive'
      and conrelid = 'public.sos_even_split_roster'::regclass
  ) then
    alter table public.sos_even_split_roster
      add constraint sos_even_split_roster_weight_positive check (weight > 0);
  end if;
end $$;

comment on column public.sos_even_split_roster.weight is
  'Relative share of the even-split customer this area takes in the period: weight / sum(weight) over the customer''s roster. 1 everywhere is the equal split. Owner, 2026-12-10: EZ''s Giza areas take the bigger share in CNS November and December 2026.';

create or replace function public.phx_sos_rows_attributed(p_period text)
returns table(
  batch_id uuid, invoice_period text, distributor_code text, official_line text, region_code text,
  area_code text, brick_id text, client_code text, product_code text, product_name text,
  is_direct boolean, qty numeric, discount numeric, bonus_qty numeric, value numeric,
  validation_state text, split_applied boolean
)
language sql
stable security definer
set search_path to 'public'
as $function$
  with base as (
    select r.*
    from public.source_of_sales_import_rows r
    join public.source_of_sales_import_batches b
      on b.id = r.batch_id and b.status = 'validated' and r.invoice_period = b.period
    where r.invoice_period = p_period
  ),
  roster as (
    select
      ro.client_code, ro.official_line, ro.area_code, ro.region_code, ro.landing_brick_id,
      ro.weight as w,
      sum(ro.weight) over (partition by ro.client_code, ro.official_line) as wsum,
      row_number()   over (partition by ro.client_code, ro.official_line order by ro.area_code) as rn
    from public.sos_even_split_roster ro
    where ro.period = p_period
  ),
  tagged as (
    select
      base.*,
      (
        select 1 from public.sos_even_split_customers c
        join roster ro
          on ro.client_code = c.client_code and ro.official_line = c.official_line
        where c.active
          and c.client_code = base.client_code
          and upper(c.official_line) = upper(btrim(coalesce(base.official_line, '')))
        limit 1
      ) is not null
      and coalesce(base.is_direct, false) = false
      as is_split
    from base
  )
  select
    t.batch_id, t.invoice_period, t.distributor_code, t.official_line,
    t.region_code, t.area_code, t.brick_id, t.client_code,
    t.product_code, t.product_name, coalesce(t.is_direct, false),
    t.qty, t.discount, t.bonus_qty, t.value, t.validation_state,
    false
  from tagged t
  where not t.is_split

  union all

  select
    t.batch_id, t.invoice_period, t.distributor_code, t.official_line,
    ro.region_code, ro.area_code, ro.landing_brick_id, t.client_code,
    t.product_code, t.product_name, false,
    round(t.qty * ro.w / ro.wsum, 6)
      + case when ro.rn = 1 then t.qty - (
          select sum(round(t.qty * r2.w / r2.wsum, 6)) from roster r2
          where r2.client_code = ro.client_code and r2.official_line = ro.official_line
        ) else 0 end,
    t.discount,
    round(coalesce(t.bonus_qty, 0) * ro.w / ro.wsum, 6)
      + case when ro.rn = 1 then coalesce(t.bonus_qty, 0) - (
          select sum(round(coalesce(t.bonus_qty, 0) * r2.w / r2.wsum, 6)) from roster r2
          where r2.client_code = ro.client_code and r2.official_line = ro.official_line
        ) else 0 end,
    round(coalesce(t.value, 0) * ro.w / ro.wsum, 6)
      + case when ro.rn = 1 then coalesce(t.value, 0) - (
          select sum(round(coalesce(t.value, 0) * r2.w / r2.wsum, 6)) from roster r2
          where r2.client_code = ro.client_code and r2.official_line = ro.official_line
        ) else 0 end,
    t.validation_state,
    true
  from tagged t
  join public.sos_even_split_customers c
    on c.client_code = t.client_code
   and upper(c.official_line) = upper(btrim(coalesce(t.official_line, '')))
   and c.active
  join roster ro
    on ro.client_code = c.client_code and ro.official_line = c.official_line
  where t.is_split;
$function$;

-- A public SECURITY DEFINER function: PUBLIC, anon and authenticated get nothing; service_role
-- keeps EXECUTE (revoking PUBLIC strips it too, so it is granted back explicitly).
revoke execute on function public.phx_sos_rows_attributed(text) from public, anon, authenticated;
grant  execute on function public.phx_sos_rows_attributed(text) to service_role;

commit;
