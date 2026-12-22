-- satoslim_ad_spend
--
-- WHAT THIS CHANGES: three new tables and two new functions for "what each Satoslim order costs in Meta ads".
--   satoslim_ad_spend_days      what one Meta campaign spent on one CAIRO day, in the ad account's own currency.
--   satoslim_ad_spend_accounts  one row per ad account: the Cairo days held without a gap (held_from to held_to), when
--                               Meta last answered, and why a newer read failed.
--   satoslim_ad_spend_alerts    the last day the Super Admin was told that a campaign spends with no confirmed order.
--   phx_satoslim_ad_spend_save  replaces an account's days in one transaction, and refuses a write that leaves a gap.
--   phx_satoslim_ad_costs       the spend beside the LIVE orders each campaign brought, for a range of Cairo days.
--   Nothing existing is touched. No buyer's name, phone or address and no Meta token is stored here.
-- WHY: owner, 22 Dec 2026 ("built it"): the cost of each confirmed Satoslim order, campaign by campaign. An order
--   carries Meta's own campaign number in utm_campaign, so spend and orders meet on that number.
--   Orders are counted exactly as phx_satoslim_orders_summary (20261210212024) counts them: a canceled order is left
--   out, and an order Phoenix made in place of a buyer's order counts on the buyer's own day.
-- ROLLBACK: drop function public.phx_satoslim_ad_costs(date, date, text[], date);
--   drop function public.phx_satoslim_ad_spend_save(text, text, text, text, date, date, timestamptz, jsonb);
--   drop table public.satoslim_ad_spend_days, public.satoslim_ad_spend_accounts, public.satoslim_ad_spend_alerts;
--   (all new; Meta still holds the spend, by the hour, for about the last 13 months)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: new objects only.

begin;

create table if not exists public.satoslim_ad_spend_days (
  account_id    text not null,
  campaign_id   text not null,
  day           date not null,
  campaign_name text not null,
  objective     text,
  spend         numeric(14, 2) not null check (spend >= 0),
  updated_at    timestamptz not null default now(),
  primary key (account_id, campaign_id, day)
);

create index if not exists satoslim_ad_spend_days_day_idx on public.satoslim_ad_spend_days (day);

create table if not exists public.satoslim_ad_spend_accounts (
  account_id   text primary key,
  name         text,
  currency     text,
  time_zone    text,
  held_from    date,
  held_to      date,
  last_run_at  timestamptz,
  last_read_at timestamptz,
  last_error   text,
  check ((held_from is null) = (held_to is null)),
  check (held_from is null or held_from <= held_to)
);

create table if not exists public.satoslim_ad_spend_alerts (
  campaign_id text primary key,
  alerted_on  date not null,
  alerted_at  timestamptz not null default now()
);

comment on table public.satoslim_ad_spend_days is
  'What each Meta campaign of Satoslim spent on each Cairo day, read-only from Meta by /api/cron/satoslim-ad-spend. Meta reports by the ad account''s own hours; Phoenix files each hour under its Cairo day.';
comment on table public.satoslim_ad_spend_accounts is
  'One row per Satoslim ad account: the Cairo days of spend held without a gap, when Meta last answered, and why a newer read failed.';
comment on column public.satoslim_ad_spend_accounts.last_error is
  'Why the newest read was not saved. Null once Meta answers again. The days already held stay as they were.';
comment on table public.satoslim_ad_spend_alerts is
  'The last day the Super Admin was told, by Telegram, that a campaign spends with no confirmed order behind it.';

alter table public.satoslim_ad_spend_days enable row level security;
alter table public.satoslim_ad_spend_accounts enable row level security;
alter table public.satoslim_ad_spend_alerts enable row level security;

revoke all on table public.satoslim_ad_spend_days from anon, authenticated;
revoke all on table public.satoslim_ad_spend_accounts from anon, authenticated;
revoke all on table public.satoslim_ad_spend_alerts from anon, authenticated;
grant all on table public.satoslim_ad_spend_days to service_role;
grant all on table public.satoslim_ad_spend_accounts to service_role;
grant all on table public.satoslim_ad_spend_alerts to service_role;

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

  insert into public.satoslim_ad_spend_days (account_id, campaign_id, day, campaign_name, objective, spend, updated_at)
  select p_account_id, r.campaign_id, r.day, r.campaign_name, r.objective, r.spend, p_read_at
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb))
    as r(campaign_id text, day date, campaign_name text, objective text, spend numeric)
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
  spend as (
    select s.campaign_id,
      sum(s.spend) as spend,
      coalesce(sum(s.spend) filter (where s.day >= p_confirmed_from), 0) as spend_asked,
      min(s.day) as first_day,
      max(s.day) as last_day
    from public.satoslim_ad_spend_days s, period
    where s.day between period.day_from and period.day_to and s.spend > 0
    group by s.campaign_id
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
      so.traffic_source
    from period
    join public.satoslim_online_orders so
      on so.ordered_at >= (period.day_from::timestamp at time zone 'Africa/Cairo')
      and so.ordered_at < ((period.day_to + 9)::timestamp at time zone 'Africa/Cairo')
    left join replaced rep on rep.replacement_number = so.order_number
    left join public.satoslim_online_orders buyer on buyer.easy_orders_id = rep.buyer_order_id and buyer.order_number <> so.order_number
  ),
  live as (
    select o.*,
      c.campaign_id,
      o.day >= p_confirmed_from as asked,
      o.day >= p_confirmed_from and o.order_status in (
        'confirmed', 'paid', 'processing', 'waiting_for_pickup', 'in_delivery', 'delivered',
        'returning_from_delivery', 'request_refund', 'refund_in_progress', 'refunded') as is_confirmed
    from every_order o
    cross join period
    left join campaigns c on c.campaign_id = o.tag
    where o.day between period.day_from and period.day_to
      and o.order_status not in ('canceled', 'cancelled')
  ),
  brought as (
    select campaign_id, count(*) as orders, count(*) filter (where asked) as orders_asked, count(*) filter (where is_confirmed) as confirmed
    from live where campaign_id is not null group by campaign_id
  ),
  per_campaign as (
    select c.campaign_id, c.account_id, c.campaign_name, c.objective, s.first_day, s.last_day, s.spend, s.spend_asked,
      coalesce(b.orders, 0) as orders, coalesce(b.orders_asked, 0) as orders_asked, coalesce(b.confirmed, 0) as confirmed
    from spend s
    join campaigns c using (campaign_id)
    left join brought b using (campaign_id)
  ),
  -- Orders Meta brought that no spend of these days stands beside. Shown apart: never spread over the campaigns.
  apart as (
    select
      case when l.campaign_id is not null or l.tag ~ '^[0-9]{12,}$' then 'no_spend' else 'no_number' end as kind,
      l.asked, l.is_confirmed
    from live l
    where (l.campaign_id is not null or l.traffic_source in ('Facebook', 'Instagram'))
      and not exists (select 1 from spend s where s.campaign_id = l.campaign_id)
  )
  select jsonb_build_object(
    'held_from', (select held_from from period),
    'held_to', (select held_to from period),
    'from', (select day_from from period),
    'to', (select day_to from period),
    'campaigns', coalesce((select jsonb_agg(to_jsonb(p) order by p.spend desc, p.campaign_id) from per_campaign p), '[]'::jsonb),
    'no_spend', (select jsonb_build_object('orders', count(*), 'orders_asked', count(*) filter (where asked), 'confirmed', count(*) filter (where is_confirmed)) from apart where kind = 'no_spend'),
    'no_number', (select jsonb_build_object('orders', count(*), 'orders_asked', count(*) filter (where asked), 'confirmed', count(*) filter (where is_confirmed)) from apart where kind = 'no_number'),
    'other_orders', (select count(*) from live) - (select coalesce(sum(orders), 0) from per_campaign) - (select count(*) from apart)
  );
$function$;

revoke execute on function public.phx_satoslim_ad_spend_save(text, text, text, text, date, date, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.phx_satoslim_ad_spend_save(text, text, text, text, date, date, timestamptz, jsonb) to service_role;
revoke execute on function public.phx_satoslim_ad_costs(date, date, text[], date) from public, anon, authenticated;
grant execute on function public.phx_satoslim_ad_costs(date, date, text[], date) to service_role;

commit;
