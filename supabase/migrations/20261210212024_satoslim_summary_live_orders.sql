-- satoslim_summary_live_orders
--
-- WHAT THIS CHANGES: phx_satoslim_orders_summary (the Satoslim dashboard's and the 08:30 email's figures) counts
--   each buyer's LIVE order once:
--   * an order Easy Orders holds as canceled is left out of orders, boxes, value, days, months, governorates,
--     sources and bundles, and counted apart as totals.canceled / totals.canceled_units;
--   * an order Phoenix made in place of a buyer's order (the WhatsApp offer replacement, recorded on the chat as
--     answers.easy_orders.replacement) counts on the day the BUYER ordered — the chat's own order's day — not on
--     the day Phoenix made it. Its original is canceled by Phoenix, so it is left out by the rule above.
--   The "Status in Easy Orders" table still lists every order, canceled ones included: it shows the store as it is.
-- WHY: owner, 10 Dec 2026 ("fix the system to what it should be doing"). The figures counted every row of the store
--   copy: a buyer who picked an offer on WhatsApp was counted twice (her canceled order and Phoenix's replacement —
--   4 buyers and 12 extra boxes on 8 Dec), a canceled order was counted as a sale (7 on 8 Dec, 4 on 9 Dec), and the
--   replacement for an order of 9 Dec 22:24 (25531 → 25556) landed on 10 Dec.
-- ROLLBACK: re-apply the function body from 20261206164240_satoslim_online_orders.sql. Read-only function, no data
--   is written or lost.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

create or replace function public.phx_satoslim_orders_summary(p_from date, p_to date)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with replaced as (
    -- Phoenix's replacement order → the buyer's own order, from the chat that made it.
    select distinct on ((c.answers->'easy_orders'->'replacement'->>'order_number')::int)
      (c.answers->'easy_orders'->'replacement'->>'order_number')::int as replacement_number,
      c.easy_orders_id as buyer_order_id
    from public.satoslim_whatsapp_conversations c
    where jsonb_typeof(c.answers->'easy_orders'->'replacement') = 'object'
      and (c.answers->'easy_orders'->'replacement'->>'order_number') ~ '^[0-9]+$'
  ),
  every_order as (
    select
      coalesce((buyer.ordered_at at time zone 'Africa/Cairo')::date, (so.ordered_at at time zone 'Africa/Cairo')::date) as day,
      lower(trim(coalesce(so.status, ''))) in ('canceled', 'cancelled') as is_canceled,
      so.*
    from public.satoslim_online_orders so
    left join replaced rep on rep.replacement_number = so.order_number
    left join public.satoslim_online_orders buyer on buyer.easy_orders_id = rep.buyer_order_id and buyer.order_number <> so.order_number
    -- A replacement is made after the buyer's order, within the bot's 7-day window: its own time is never before
    -- p_from, and at most 8 days past p_to. The day it counts on is then settled below.
    where so.ordered_at >= (p_from::timestamp at time zone 'Africa/Cairo')
      and so.ordered_at < ((p_to + 9)::timestamp at time zone 'Africa/Cairo')
  ),
  all_o as (
    select * from every_order where day between p_from and p_to
  ),
  o as (
    select * from all_o where not is_canceled
  ),
  r as (
    select ret.returned_on, ret.order_number, so.easy_orders_id, so.units, so.products_value
    from public.satoslim_order_returns ret
    left join public.satoslim_online_orders so on so.order_number = ret.order_number
    where ret.returned_on between p_from and p_to
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
        'orders', (select count(*) from o), 'units', (select coalesce(sum(units), 0) from o),
        'value', (select coalesce(sum(products_value), 0) from o), 'shipping', (select coalesce(sum(shipping_value), 0) from o),
        'low_quality', (select count(*) filter (where low_quality) from o),
        'canceled', count(*) filter (where is_canceled), 'canceled_units', coalesce(sum(units) filter (where is_canceled), 0)) from all_o),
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
        from all_o group by status) x), '[]'::jsonb),
    'bundles', coalesce((select jsonb_agg(b order by (b->>'units')::int) from (
        select jsonb_build_object('units', units, 'orders', count(*)) b
        from o group by units) x), '[]'::jsonb)
  );
$function$;

revoke execute on function public.phx_satoslim_orders_summary(date, date) from public, anon, authenticated;
grant execute on function public.phx_satoslim_orders_summary(date, date) to service_role;

commit;
