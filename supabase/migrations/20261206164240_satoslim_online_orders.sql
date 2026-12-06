-- satoslim_online_orders
--
-- WHAT THIS CHANGES: three new tables and one read function; nothing existing is touched.
--   satoslim_online_orders      one row per order placed on the agency's Easy Orders store (Satoslim, online).
--   satoslim_order_sync_state   one row: how far the minute sync has read (newest order, backfill floor, last run).
--   satoslim_order_returns      one row per returned order, loaded from the agency's daily returns sheet (Easy Orders
--                               does not record returns: ~93% of its orders stay "pending" for ever).
--   phx_satoslim_orders_summary the dashboard's and the daily email's figures in one read (service role only).
-- WHY: the owner (6 Dec 2026) wants a Satoslim sales dashboard for the CEO, the Finance Manager and the Marketing
--   Manager, a daily email of the orders and the returns, and a WhatsApp confirmation to each buyer. Easy Orders has
--   no "list orders" call, so Phoenix keeps its own copy, read one order number at a time.
--   The buyer's phone and first name are kept ONLY for the WhatsApp confirmation; the dashboard never shows them.
--   No address, e-mail or IP is kept.
-- ROLLBACK: drop function public.phx_satoslim_orders_summary(date, date); drop table public.satoslim_order_returns;
--   drop table public.satoslim_order_sync_state; drop table public.satoslim_online_orders;
--   (all new; the orders are a copy of Easy Orders and can be read again).
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create table if not exists public.satoslim_online_orders (
  easy_orders_id      uuid primary key,
  order_number        integer not null unique,
  ordered_at          timestamptz not null,
  source_updated_at   timestamptz,
  status              text not null,
  governorate         text,
  district            text,
  units               integer not null default 0 check (units >= 0),
  products_value      numeric(12,2) not null default 0,
  shipping_value      numeric(12,2) not null default 0,
  total_value         numeric(12,2) not null default 0,
  payment_method      text,
  payment_status      text,
  traffic_source      text not null default 'Direct',
  utm_campaign        text,
  low_quality         boolean not null default false,
  items               jsonb not null default '[]'::jsonb,
  customer_first_name text,
  customer_phone      text,
  first_synced_at     timestamptz not null default now(),
  synced_at           timestamptz not null default now()
);

comment on table public.satoslim_online_orders is
  'Satoslim online orders copied from the agency''s Easy Orders store by /api/cron/satoslim-orders-sync. Confidential product: read only through src/lib/satoslim-orders (CEO, Super Admin, Finance Manager, Marketing Manager). Phone and first name exist only for the WhatsApp order confirmation.';

create index if not exists satoslim_online_orders_ordered_at_idx on public.satoslim_online_orders (ordered_at desc);
create index if not exists satoslim_online_orders_status_idx on public.satoslim_online_orders (status);

create table if not exists public.satoslim_order_sync_state (
  id               smallint primary key default 1 check (id = 1),
  newest_number    integer,
  backfill_floor   integer,
  last_run_at      timestamptz,
  last_success_at  timestamptz,
  last_error       text,
  reads_last_run   integer not null default 0
);

insert into public.satoslim_order_sync_state (id) values (1) on conflict (id) do nothing;

create table if not exists public.satoslim_order_returns (
  order_number      integer primary key,
  returned_on       date not null,
  reason            text,
  source_file       text,
  uploaded_by_hr_id text,
  uploaded_at       timestamptz not null default now()
);

comment on table public.satoslim_order_returns is
  'Satoslim returns loaded from the agency''s daily returns sheet on the Satoslim dashboard. order_number is the Easy Orders order number; a re-upload of the same order updates its row.';

create index if not exists satoslim_order_returns_returned_on_idx on public.satoslim_order_returns (returned_on);

-- The dashboard's and the daily email's figures in one read, for orders placed in [p_from, p_to] (Cairo calendar
-- days, both ends included). Units are Satoslim units only (one product, so adding them is valid). Value is the
-- products' value, without the shipping the buyer pays. Returns are dated by the day the agency's sheet says the
-- order came back, not the day it was placed.
create or replace function public.phx_satoslim_orders_summary(p_from date, p_to date)
returns jsonb
language sql
stable
set search_path = public
as $$
  with o as (
    select (ordered_at at time zone 'Africa/Cairo')::date as day, *
    from public.satoslim_online_orders
    where (ordered_at at time zone 'Africa/Cairo')::date between p_from and p_to
  ),
  r as (
    select ret.returned_on, ret.order_number, so.easy_orders_id, so.units, so.products_value
    from public.satoslim_order_returns ret
    left join public.satoslim_online_orders so on so.order_number = ret.order_number
    where ret.returned_on between p_from and p_to
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'orders', count(*), 'units', coalesce(sum(units), 0), 'value', coalesce(sum(products_value), 0),
        'shipping', coalesce(sum(shipping_value), 0), 'low_quality', count(*) filter (where low_quality)) from o),
    'returns', (select jsonb_build_object(
        'orders', count(*), 'units', coalesce(sum(units), 0), 'value', coalesce(sum(products_value), 0),
        'unmatched', count(*) filter (where easy_orders_id is null)) from r),
    'days', coalesce((select jsonb_agg(d order by d->>'day') from (
        select jsonb_build_object('day', day, 'orders', count(*), 'units', sum(units), 'value', sum(products_value)) d
        from o group by day) x), '[]'::jsonb),
    'return_days', coalesce((select jsonb_agg(d order by d->>'day') from (
        select jsonb_build_object('day', returned_on, 'orders', count(*), 'units', coalesce(sum(units), 0)) d
        from r group by returned_on) x), '[]'::jsonb),
    'months', coalesce((select jsonb_agg(m order by m->>'month') from (
        select jsonb_build_object('month', to_char(day, 'YYYY-MM'), 'orders', count(*), 'units', sum(units), 'value', sum(products_value)) m
        from o group by to_char(day, 'YYYY-MM')) x), '[]'::jsonb),
    'governorates', coalesce((select jsonb_agg(g order by (g->>'orders')::int desc) from (
        select jsonb_build_object('governorate', coalesce(governorate, 'Not given'), 'orders', count(*), 'units', sum(units), 'value', sum(products_value)) g
        from o group by coalesce(governorate, 'Not given')) x), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(s order by (s->>'orders')::int desc) from (
        select jsonb_build_object('source', traffic_source, 'orders', count(*), 'units', sum(units), 'value', sum(products_value)) s
        from o group by traffic_source) x), '[]'::jsonb),
    'statuses', coalesce((select jsonb_agg(t order by (t->>'orders')::int desc) from (
        select jsonb_build_object('status', status, 'orders', count(*), 'units', sum(units)) t
        from o group by status) x), '[]'::jsonb),
    'bundles', coalesce((select jsonb_agg(b order by (b->>'units')::int) from (
        select jsonb_build_object('units', units, 'orders', count(*)) b
        from o group by units) x), '[]'::jsonb)
  );
$$;

revoke execute on function public.phx_satoslim_orders_summary(date, date) from public, anon, authenticated;
grant execute on function public.phx_satoslim_orders_summary(date, date) to service_role;

alter table public.satoslim_online_orders enable row level security;
alter table public.satoslim_order_sync_state enable row level security;
alter table public.satoslim_order_returns enable row level security;

revoke all on table public.satoslim_online_orders from anon, authenticated;
revoke all on table public.satoslim_order_sync_state from anon, authenticated;
revoke all on table public.satoslim_order_returns from anon, authenticated;
grant all on table public.satoslim_online_orders to service_role;
grant all on table public.satoslim_order_sync_state to service_role;
grant all on table public.satoslim_order_returns to service_role;

commit;
