-- satoslim_tiktok_spend
--
-- WHAT THIS CHANGES: two new tables, three new functions, and one function replaced with the same answer.
--   satoslim_tiktok_spend_days   what one TikTok campaign spent on one day, in Egyptian pounds.
--   satoslim_tiktok_spend_state  ONE row: the days held without a gap, when TikTok last answered, why a newer read failed, and
--                                the last report file loaded by hand.
--   phx_satoslim_tiktok_spend_save  replaces the days of a range in one transaction, and refuses a write that leaves a gap.
--   phx_satoslim_tiktok_costs    TikTok's spend beside the LIVE orders each campaign brought, in the shape of
--                                phx_satoslim_ad_costs, so the app reads both with one reader.
--   phx_satoslim_ad_orders       the store's orders of some days, and what became of each: the one count both use.
--   phx_satoslim_ad_costs        now reads that count instead of carrying its own copy. Its answer does not change.
-- WHY: owner, 23 Dec 2026 ("Build TikTok ad cost"): what TikTok's ads cost for each confirmed Satoslim order, beside Meta's.
--   A TikTok order carries the campaign's NAME, never its number (the link's __CAMPAIGN_NAME__), so spend and orders meet on
--   the name and campaigns sharing one are added together. A day keeps the name it was first saved with: a campaign renamed
--   later must not lose the orders that carry its old name.
-- ROLLBACK: run phx_satoslim_ad_costs of 20261222235401 again, then
--   drop function public.phx_satoslim_tiktok_costs(date, date, date);
--   drop function public.phx_satoslim_tiktok_spend_save(date, date, text, timestamptz, text, text, jsonb);
--   drop function public.phx_satoslim_ad_orders(date, date, date);
--   drop table public.satoslim_tiktok_spend_days, public.satoslim_tiktok_spend_state;   (all new; TikTok still holds the spend)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: new objects, and one function replaced in place with its grants kept.

begin;

create table if not exists public.satoslim_tiktok_spend_days (
  campaign_id   text not null,
  day           date not null,
  campaign_name text not null,
  spend         numeric(14, 2) not null check (spend >= 0),
  source        text not null check (source in ('tiktok', 'report')),
  updated_at    timestamptz not null default now(),
  primary key (campaign_id, day)
);

create index if not exists satoslim_tiktok_spend_days_day_idx on public.satoslim_tiktok_spend_days (day);

create table if not exists public.satoslim_tiktok_spend_state (
  id               smallint primary key default 1 check (id = 1),
  held_from        date,
  held_to          date,
  time_zone        text,
  last_run_at      timestamptz,
  last_read_at     timestamptz,
  last_error       text,
  report_name      text,
  report_loaded_at timestamptz,
  check ((held_from is null) = (held_to is null)),
  check (held_from is null or held_from <= held_to)
);

comment on table public.satoslim_tiktok_spend_days is
  'What each TikTok campaign of Satoslim spent on each day: read from TikTok by the hour and filed by Cairo day (source tiktok), or from a report file exported in TikTok Ads Manager, by the ad account''s own days (source report).';
comment on column public.satoslim_tiktok_spend_days.campaign_id is
  'TikTok''s campaign number, or "name:" and the campaign''s name when a report file does not carry the number.';
comment on table public.satoslim_tiktok_spend_state is
  'One row: the days of TikTok spend held without a gap, when TikTok last answered, why a newer read failed, and the last report file loaded by hand.';

alter table public.satoslim_tiktok_spend_days enable row level security;
alter table public.satoslim_tiktok_spend_state enable row level security;
revoke all on table public.satoslim_tiktok_spend_days from anon, authenticated;
revoke all on table public.satoslim_tiktok_spend_state from anon, authenticated;
grant all on table public.satoslim_tiktok_spend_days to service_role;
grant all on table public.satoslim_tiktok_spend_state to service_role;

create or replace function public.phx_satoslim_tiktok_spend_save(
  p_from date,
  p_to date,
  p_source text,
  p_at timestamptz,
  p_time_zone text,
  p_report_name text,
  p_rows jsonb
)
returns integer
language plpgsql
set search_path to 'public'
as $function$
declare
  v_held_from date;
  v_held_to date;
  v_names jsonb;
  v_saved integer;
begin
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'The days to save are not a range: % to %', p_from, p_to;
  end if;

  insert into public.satoslim_tiktok_spend_state (id) values (1) on conflict (id) do nothing;
  select held_from, held_to into v_held_from, v_held_to from public.satoslim_tiktok_spend_state where id = 1 for update;

  -- The held days have no hole in them: a day nobody read must never look like a day with no spend.
  if v_held_from is not null and (p_from > v_held_to + 1 or p_to < v_held_from - 1) then
    raise exception 'Saving % to % would leave a gap beside the days held (% to %)', p_from, p_to, v_held_from, v_held_to;
  end if;

  -- TikTok answers with today's name for every day: a day keeps the name its orders carry.
  select jsonb_object_agg(campaign_id || '|' || day, campaign_name) into v_names
  from public.satoslim_tiktok_spend_days where day between p_from and p_to;

  delete from public.satoslim_tiktok_spend_days where day between p_from and p_to;

  insert into public.satoslim_tiktok_spend_days (campaign_id, day, campaign_name, spend, source, updated_at)
  select r.campaign_id, r.day, coalesce(v_names ->> (r.campaign_id || '|' || r.day), r.campaign_name), r.spend, p_source, p_at
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(campaign_id text, day date, campaign_name text, spend numeric)
  where r.day between p_from and p_to;
  get diagnostics v_saved = row_count;

  update public.satoslim_tiktok_spend_state
  set held_from = least(coalesce(held_from, p_from), p_from),
      held_to = greatest(coalesce(held_to, p_to), p_to),
      time_zone = coalesce(p_time_zone, time_zone),
      last_run_at = case when p_source = 'tiktok' then p_at else last_run_at end,
      last_read_at = case when p_source = 'tiktok' then p_at else last_read_at end,
      last_error = case when p_source = 'tiktok' then null else last_error end,
      report_name = case when p_source = 'report' then p_report_name else report_name end,
      report_loaded_at = case when p_source = 'report' then p_at else report_loaded_at end
  where id = 1;

  return v_saved;
end;
$function$;

create or replace function public.phx_satoslim_ad_orders(p_from date, p_to date, p_confirmed_from date)
returns table (
  day date, tag text, traffic_source text, value numeric,
  is_canceled boolean, was_replaced boolean, was_reached boolean, asked boolean, is_confirmed boolean
)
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
      coalesce((buyer.ordered_at at time zone 'Africa/Cairo')::date, (so.ordered_at at time zone 'Africa/Cairo')::date) as order_day,
      lower(trim(coalesce(so.status, ''))) as order_status,
      nullif(trim(so.utm_campaign), '') as order_tag,
      so.traffic_source as order_source,
      so.products_value as order_value,
      exists (select 1 from replaced r where r.buyer_order_id = so.easy_orders_id and r.replacement_number <> so.order_number) as replaced_by_phoenix,
      -- The buyer got the WhatsApp message that asks them to confirm. A replacement has its buyer's chat.
      exists (
        select 1 from public.satoslim_whatsapp_conversations w
        where w.easy_orders_id = coalesce(buyer.easy_orders_id, so.easy_orders_id)
          and w.template_sent_at is not null and w.status not in ('failed', 'skipped')
      ) as reached
    from public.satoslim_online_orders so
    left join replaced rep on rep.replacement_number = so.order_number
    left join public.satoslim_online_orders buyer on buyer.easy_orders_id = rep.buyer_order_id and buyer.order_number <> so.order_number
    -- A replacement is made up to days after its buyer's order and counts on the buyer's own day.
    where so.ordered_at >= (p_from::timestamp at time zone 'Africa/Cairo')
      and so.ordered_at < ((p_to + 9)::timestamp at time zone 'Africa/Cairo')
  )
  select o.order_day, o.order_tag, o.order_source, o.order_value,
    o.order_status in ('canceled', 'cancelled'),
    o.replaced_by_phoenix,
    o.reached,
    o.order_day >= p_confirmed_from,
    o.order_day >= p_confirmed_from and o.order_status in (
      'confirmed', 'paid', 'processing', 'waiting_for_pickup', 'in_delivery', 'delivered',
      'returning_from_delivery', 'request_refund', 'refund_in_progress', 'refunded')
  from every_order o
  where o.order_day between p_from and p_to;
$function$;

comment on function public.phx_satoslim_ad_orders(date, date, date) is
  'The store''s orders of some Cairo days and what became of each: the one count that "what the ads cost" uses for Meta and for TikTok, so confirmed means the same on both.';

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
      o.tag, o.is_canceled, o.was_replaced, o.was_reached, o.asked, o.is_confirmed
    from period
    cross join lateral public.phx_satoslim_ad_orders(period.day_from, period.day_to, p_confirmed_from) o
    left join campaigns c on c.campaign_id = o.tag
    left join spend s on s.campaign_id = o.tag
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

create or replace function public.phx_satoslim_tiktok_costs(p_from date, p_to date, p_confirmed_from date)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with period as (
    -- greatest() and least() pass over a null, so days not held are asked for by name: nothing held is no period.
    select
      case when held_from is not null then greatest(p_from, held_from) end as day_from,
      case when held_to is not null then least(p_to, held_to) end as day_to,
      held_from, held_to
    from public.satoslim_tiktok_spend_state where id = 1
  ),
  named as (
    -- Spend and orders meet on the campaign's NAME, whatever its spaces and capitals: the only thing a TikTok order carries.
    select campaign_id, day, spend, campaign_name, lower(btrim(regexp_replace(campaign_name, '\s+', ' ', 'g'))) as name_key
    from public.satoslim_tiktok_spend_days
  ),
  campaigns as (
    -- Every name ever held, as TikTok last wrote it, and the newest day it spent anything.
    select distinct on (name_key) name_key, campaign_name,
      max(day) filter (where spend > 0) over (partition by name_key) as last_spent_on
    from named
    order by name_key, day desc, campaign_id
  ),
  spend as (
    select n.name_key,
      sum(n.spend) as spend,
      coalesce(sum(n.spend) filter (where n.day >= p_confirmed_from), 0) as spend_asked,
      min(n.day) filter (where n.spend > 0) as first_day,
      max(n.day) filter (where n.spend > 0) as last_day,
      -- A day from a report file has no number: it is one of the numbered campaigns, never another.
      greatest(1, count(distinct n.campaign_id) filter (where n.spend > 0 and n.campaign_id not like 'name:%')) as campaigns_of_name
    from named n, period
    where n.day between period.day_from and period.day_to
    group by n.name_key
    having sum(n.spend) > 0
  ),
  sorted as (
    -- Where each order stands: beside a campaign's spend, or apart from it, and never spread over the campaigns.
    select o.day, o.value,
      case
        when o.traffic_source is distinct from 'TikTok' then 'other'
        when o.tag is null then 'no_number'
        when s.name_key is not null then 'campaign'
        when c.name_key is not null then 'no_spend'
        else 'unknown'
      end as kind,
      case when s.name_key is not null then s.name_key else o.tag end as tag,
      o.is_canceled, o.was_replaced, o.was_reached, o.asked, o.is_confirmed
    from period
    cross join lateral public.phx_satoslim_ad_orders(period.day_from, period.day_to, p_confirmed_from) o
    left join campaigns c on c.name_key = lower(btrim(regexp_replace(o.tag, '\s+', ' ', 'g')))
    left join spend s on s.name_key = c.name_key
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
    select s.name_key as campaign_id, c.campaign_name, s.first_day, s.last_day, c.last_spent_on, s.campaigns_of_name,
      s.spend, s.spend_asked,
      coalesce(b.orders, 0) as orders, coalesce(b.orders_asked, 0) as orders_asked, coalesce(b.confirmed, 0) as confirmed,
      coalesce(b.unreached, 0) as unreached, coalesce(b.canceled, 0) as canceled,
      coalesce(b.value, 0) as value, coalesce(b.confirmed_value, 0) as confirmed_value
    from spend s
    join campaigns c using (name_key)
    left join by_tag b on b.kind = 'campaign' and b.tag = s.name_key
  ),
  per_day as (
    select d.day::date as day, coalesce(m.spend, 0) as spend,
      coalesce(o.orders, 0) as orders, coalesce(o.orders_asked, 0) as orders_asked, coalesce(o.confirmed, 0) as confirmed,
      coalesce(o.unreached, 0) as unreached, coalesce(o.canceled, 0) as canceled,
      coalesce(o.value, 0) as value, coalesce(o.confirmed_value, 0) as confirmed_value
    from period
    cross join lateral generate_series(period.day_from::timestamp, period.day_to::timestamp, interval '1 day') as d(day)
    left join (select day, sum(spend) as spend from named group by day) m on m.day = d.day::date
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

revoke execute on function public.phx_satoslim_ad_orders(date, date, date) from public, anon, authenticated;
revoke execute on function public.phx_satoslim_tiktok_spend_save(date, date, text, timestamptz, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.phx_satoslim_tiktok_costs(date, date, date) from public, anon, authenticated;
grant execute on function public.phx_satoslim_ad_orders(date, date, date) to service_role;
grant execute on function public.phx_satoslim_tiktok_spend_save(date, date, text, timestamptz, text, text, jsonb) to service_role;
grant execute on function public.phx_satoslim_tiktok_costs(date, date, date) to service_role;

commit;
