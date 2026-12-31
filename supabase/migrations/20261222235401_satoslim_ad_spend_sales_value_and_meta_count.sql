-- satoslim_ad_spend_sales_value_and_meta_count
--
-- WHAT THIS CHANGES: one new column and two replaced functions, all of them made by 20261222231801 and read by no
--   deployed code yet.
--   satoslim_ad_spend_days.meta_orders  how many orders META says the campaign brought that day. Null = not read yet.
--   phx_satoslim_ad_spend_save          also saves meta_orders.
--   phx_satoslim_ad_costs               also answers what the orders are worth, the canceled ones, the buyers WhatsApp could
--                                       not reach, Meta's own count, the orders with no campaign number by the word their
--                                       link carried, and every day. An order whose campaign is in an ad account Phoenix
--                                       does not read (431 of them, January to August 2026) stands apart as "unknown".
-- WHY: owner, 22 Dec 2026 ("do your best to make this module the best"). A cost with no sales beside it does not say
--   whether an ad is worth its money, and some orders reach the store without their campaign's number: in December Meta
--   counted 36 orders for one campaign and the store 22, so the campaign looked dearer than it is.
--   An order Phoenix replaced by another (the buyer picked an offer) is not counted as canceled here: the sale lives on
--   in the replacement.
-- ROLLBACK: run the two functions of 20261222231801 again, then
--   alter table public.satoslim_ad_spend_days drop column meta_orders;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: a new empty column and two functions replaced in place, their grants kept.

begin;

alter table public.satoslim_ad_spend_days add column if not exists meta_orders integer check (meta_orders >= 0);

comment on column public.satoslim_ad_spend_days.meta_orders is
  'The orders META says this campaign brought on this Cairo day (its own "purchase" count: an order up to seven days after a click, one day after a view). Null = not read yet, never zero.';

create or replace function public.phx_satoslim_ad_spend_save(
  p_account_id text,
  p_name text,
  p_currency text,
  p_time_zone text,
  p_from date,
  p_to date,
  p_read_at timestamptz,
  p_rows jsonb
)
returns integer
language plpgsql
set search_path to 'public'
as $function$
declare
  v_held_from date;
  v_held_to date;
  v_saved integer;
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'The days to save are not a range: % to %', p_from, p_to;
  end if;

  insert into public.satoslim_ad_spend_accounts (account_id) values (p_account_id) on conflict (account_id) do nothing;
  select held_from, held_to into v_held_from, v_held_to
  from public.satoslim_ad_spend_accounts where account_id = p_account_id for update;

  -- The held days have no hole in them: a day nobody read must never look like a day with no spend.
  if v_held_from is not null and (p_from > v_held_to + 1 or p_to < v_held_from - 1) then
    raise exception 'Saving % to % would leave a gap beside the days held (% to %)', p_from, p_to, v_held_from, v_held_to;
  end if;

  delete from public.satoslim_ad_spend_days where account_id = p_account_id and day between p_from and p_to;

  insert into public.satoslim_ad_spend_days (account_id, campaign_id, day, campaign_name, objective, spend, meta_orders, updated_at)
  select p_account_id, r.campaign_id, r.day, r.campaign_name, r.objective, r.spend, r.meta_orders, p_read_at
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb))
    as r(campaign_id text, day date, campaign_name text, objective text, spend numeric, meta_orders integer)
  where r.day between p_from and p_to;
  get diagnostics v_saved = row_count;

  update public.satoslim_ad_spend_accounts
  set name = coalesce(p_name, name),
      currency = p_currency,
      time_zone = p_time_zone,
      held_from = least(coalesce(held_from, p_from), p_from),
      held_to = greatest(coalesce(held_to, p_to), p_to),
      last_run_at = p_read_at,
      last_read_at = p_read_at,
      last_error = null
  where account_id = p_account_id;

  return v_saved;
end;
$function$;

create or replace function public.phx_satoslim_ad_costs(p_from date, p_to date, p_accounts text[], p_confirmed_from date)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with held as (
    -- The days EVERY account ads run from is held for. An account never read leaves nothing to compare.
    select
      case when count(*) = cardinality(p_accounts) then max(held_from) end as held_from,
      case when count(*) = cardinality(p_accounts) then min(held_to) end as held_to
    from public.satoslim_ad_spend_accounts
    where account_id = any (p_accounts) and held_from is not null
  ),
  period as (
    -- greatest() and least() pass over a null, so days not held are asked for by name: nothing held is no period.
    select
      case when held_from is not null then greatest(p_from, held_from) end as day_from,
      case when held_to is not null then least(p_to, held_to) end as day_to,
      held_from, held_to
    from held
  ),
  campaigns as (
    -- Every campaign ever held, by its newest name.
    select distinct on (campaign_id) campaign_id, account_id, campaign_name, objective
    from public.satoslim_ad_spend_days
    order by campaign_id, day desc
  ),
  last_spent as (
    -- The newest day each campaign spent anything, in or out of the period: whether it is still running.
    select campaign_id, max(day) as last_spent_on from public.satoslim_ad_spend_days where spend > 0 group by campaign_id
  ),
  spend_days as (
    select s.campaign_id, s.day, s.spend, s.meta_orders
    from public.satoslim_ad_spend_days s, period
    where s.day between period.day_from and period.day_to
  ),
  spend as (
    -- A sum of Meta's own count is null when any of its days was saved without one: unread, never too few.
    select campaign_id,
      sum(spend) as spend,
      coalesce(sum(spend) filter (where day >= p_confirmed_from), 0) as spend_asked,
      case when count(meta_orders) = count(*) then sum(meta_orders) end as meta_orders,
      min(day) filter (where spend > 0) as first_day,
      max(day) filter (where spend > 0) as last_day
    from spend_days
    group by campaign_id
    having sum(spend) > 0
  ),
  replaced as (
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
      lower(trim(coalesce(so.status, ''))) as order_status,
      nullif(trim(so.utm_campaign), '') as tag,
      so.traffic_source,
      so.products_value as value,
      exists (select 1 from replaced r where r.buyer_order_id = so.easy_orders_id and r.replacement_number <> so.order_number) as was_replaced,
      -- The buyer got the WhatsApp message that asks them to confirm. A replacement has its buyer's chat.
      exists (
        select 1 from public.satoslim_whatsapp_conversations w
        where w.easy_orders_id = coalesce(buyer.easy_orders_id, so.easy_orders_id)
          and w.template_sent_at is not null and w.status not in ('failed', 'skipped')
      ) as was_reached
    from period
    join public.satoslim_online_orders so
      on so.ordered_at >= (period.day_from::timestamp at time zone 'Africa/Cairo')
      and so.ordered_at < ((period.day_to + 9)::timestamp at time zone 'Africa/Cairo')
    left join replaced rep on rep.replacement_number = so.order_number
    left join public.satoslim_online_orders buyer on buyer.easy_orders_id = rep.buyer_order_id and buyer.order_number <> so.order_number
  ),
  sorted as (
    -- Where each order stands: beside a campaign's spend, or apart from it, and never spread over the campaigns.
    select o.day, o.value,
      case
        when c.campaign_id is null and coalesce(o.traffic_source, '') not in ('Facebook', 'Instagram') then 'other'
        when s.campaign_id is not null then 'campaign'
        when c.campaign_id is not null then 'no_spend'
        when o.tag ~ '^[0-9]{12,}$' then 'unknown'
        else 'no_number'
      end as kind,
      o.tag,
      o.order_status in ('canceled', 'cancelled') as is_canceled,
      o.was_replaced, o.was_reached,
      o.day >= p_confirmed_from as asked,
      o.day >= p_confirmed_from and o.order_status in (
        'confirmed', 'paid', 'processing', 'waiting_for_pickup', 'in_delivery', 'delivered',
        'returning_from_delivery', 'request_refund', 'refund_in_progress', 'refunded') as is_confirmed
    from every_order o
    cross join period
    left join campaigns c on c.campaign_id = o.tag
    left join spend s on s.campaign_id = o.tag
    where o.day between period.day_from and period.day_to
  ),
  counted as (
    -- One row per day, place and link word; every figure below is a sum of these.
    select day, kind, tag,
      count(*) filter (where not is_canceled) as orders,
      count(*) filter (where asked and not is_canceled) as orders_asked,
      count(*) filter (where is_confirmed) as confirmed,
      count(*) filter (where asked and not is_canceled and not is_confirmed and not was_reached) as unreached,
      count(*) filter (where is_canceled and not was_replaced) as canceled,
      coalesce(sum(value) filter (where not is_canceled), 0) as value,
      coalesce(sum(value) filter (where is_confirmed), 0) as confirmed_value
    from sorted
    group by day, kind, tag
  ),
  by_tag as (
    select kind, tag, sum(orders) as orders, sum(orders_asked) as orders_asked, sum(confirmed) as confirmed,
      sum(unreached) as unreached, sum(canceled) as canceled, sum(value) as value, sum(confirmed_value) as confirmed_value
    from counted where kind <> 'other' group by kind, tag
  ),
  per_campaign as (
    select c.campaign_id, c.account_id, c.campaign_name, c.objective, s.first_day, s.last_day, l.last_spent_on,
      s.spend, s.spend_asked, s.meta_orders,
      coalesce(b.orders, 0) as orders, coalesce(b.orders_asked, 0) as orders_asked, coalesce(b.confirmed, 0) as confirmed,
      coalesce(b.unreached, 0) as unreached, coalesce(b.canceled, 0) as canceled,
      coalesce(b.value, 0) as value, coalesce(b.confirmed_value, 0) as confirmed_value
    from spend s
    join campaigns c using (campaign_id)
    join last_spent l using (campaign_id)
    left join by_tag b on b.kind = 'campaign' and b.tag = s.campaign_id
  ),
  per_day as (
    select d.day::date as day,
      coalesce(m.spend, 0) as spend,
      case when m.day is null then 0 else m.meta_orders end as meta_orders,
      coalesce(o.orders, 0) as orders, coalesce(o.orders_asked, 0) as orders_asked, coalesce(o.confirmed, 0) as confirmed,
      coalesce(o.unreached, 0) as unreached, coalesce(o.canceled, 0) as canceled,
      coalesce(o.value, 0) as value, coalesce(o.confirmed_value, 0) as confirmed_value
    from period
    cross join lateral generate_series(period.day_from::timestamp, period.day_to::timestamp, interval '1 day') as d(day)
    left join (
      select day, sum(spend) as spend, case when count(meta_orders) = count(*) then sum(meta_orders) end as meta_orders
      from spend_days group by day
    ) m on m.day = d.day::date
    left join (
      select day, sum(orders) as orders, sum(orders_asked) as orders_asked, sum(confirmed) as confirmed,
        sum(unreached) as unreached, sum(canceled) as canceled, sum(value) as value, sum(confirmed_value) as confirmed_value
      from counted where kind not in ('other', 'unknown') group by day
    ) o on o.day = d.day::date
  )
  select jsonb_build_object(
    'held_from', (select held_from from period),
    'held_to', (select held_to from period),
    'from', (select day_from from period),
    'to', (select day_to from period),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(p) order by p.spend desc, p.campaign_id) from per_campaign p), '[]'::jsonb),
    'apart', coalesce((select jsonb_agg(to_jsonb(b) order by b.orders desc, b.tag) from by_tag b where b.kind <> 'campaign'), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(p) order by p.day) from per_day p), '[]'::jsonb),
    'other_orders', (select coalesce(sum(orders), 0) from counted where kind = 'other')
  );
$function$;

commit;
