-- satoslim_ad_spend_splits
--
-- WHAT THIS CHANGES: one new table, four new empty columns and two new functions for "the same money, the same weeks".
--   satoslim_ad_spend_splits    what Satoslim's Meta ads spent and brought each WEEK, split by the place they were shown
--                               (Facebook, Instagram, Audience Network, Threads) and by the buyer's age and gender. Meta's own
--                               figures; its weeks start on Monday, by the ad account's clock.
--   satoslim_ad_spend_accounts  splits_from, splits_to, splits_read_at, splits_error: the weeks held without a gap, when Meta
--                               last answered for them, and why a newer read failed.
--   phx_satoslim_ad_splits_save replaces an account's weeks in one transaction, and refuses a write that leaves a gap.
--   phx_satoslim_ad_compare     every place, age and sales campaign, week by week, for the comparison the app works out.
-- WHY: owner, 23 Dec 2026. Advice taken from one week of figures, and then from a lifetime average, reached the ads team and
--   was wrong: Audience Network read as dear only because most of its money was spent in December, when every ad was dear.
--   A part of the ads is judged by what the same money brought on the rest of the same account IN THE SAME WEEKS.
-- ROLLBACK: drop function public.phx_satoslim_ad_compare(text[]);
--   drop function public.phx_satoslim_ad_splits_save(text, date, date, timestamptz, jsonb);
--   drop table public.satoslim_ad_spend_splits;
--   alter table public.satoslim_ad_spend_accounts drop column splits_from, drop column splits_to, drop column splits_read_at,
--     drop column splits_error;   (all new; Meta still holds the figures)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: new objects and new empty columns only.

begin;

create table if not exists public.satoslim_ad_spend_splits (
  account_id  text not null,
  split       text not null check (split in ('place', 'people')),
  part        text not null check (part <> ''),
  week        date not null check (extract(isodow from week) = 1),
  spend       numeric(14, 2) not null check (spend >= 0),
  meta_orders integer not null check (meta_orders >= 0),
  updated_at  timestamptz not null default now(),
  primary key (account_id, split, part, week)
);

comment on table public.satoslim_ad_spend_splits is
  'What Satoslim''s Meta ads spent and brought each week, by place shown (split = place) and by age and gender (split = people, part = gender|age), read-only from Meta by /api/cron/satoslim-ad-spend. Week = its Monday, by the ad account''s own clock.';
comment on column public.satoslim_ad_spend_splits.meta_orders is
  'Meta''s own count of orders placed within seven days of a click on the ad. The store cannot tell the place or the age.';

alter table public.satoslim_ad_spend_splits enable row level security;
revoke all on table public.satoslim_ad_spend_splits from anon, authenticated;
grant all on table public.satoslim_ad_spend_splits to service_role;

alter table public.satoslim_ad_spend_accounts
  add column if not exists splits_from date,
  add column if not exists splits_to date,
  add column if not exists splits_read_at timestamptz,
  add column if not exists splits_error text;

comment on column public.satoslim_ad_spend_accounts.splits_from is 'The Monday of the first week held in satoslim_ad_spend_splits. No week is missing between it and splits_to.';
comment on column public.satoslim_ad_spend_accounts.splits_to is 'The Monday of the last week held in satoslim_ad_spend_splits.';
comment on column public.satoslim_ad_spend_accounts.splits_error is 'Why the newest read of the weeks was not saved. Null once Meta answers again. The weeks already held stay as they were.';

create or replace function public.phx_satoslim_ad_splits_save(
  p_account_id text,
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
  v_from date;
  v_to date;
  v_saved integer;
begin
  if p_from is null or p_to is null or p_from > p_to or extract(isodow from p_from) <> 1 or extract(isodow from p_to) <> 1 then
    raise exception 'The weeks to save are not a range of Mondays: % to %', p_from, p_to;
  end if;

  insert into public.satoslim_ad_spend_accounts (account_id) values (p_account_id) on conflict (account_id) do nothing;
  select splits_from, splits_to into v_from, v_to
  from public.satoslim_ad_spend_accounts where account_id = p_account_id for update;

  -- A week nobody read must never look like a week with no spend.
  if v_from is not null and (p_from > v_to + 7 or p_to < v_from - 7) then
    raise exception 'Saving the weeks % to % would leave a gap beside the weeks held (% to %)', p_from, p_to, v_from, v_to;
  end if;

  delete from public.satoslim_ad_spend_splits where account_id = p_account_id and week between p_from and p_to;

  insert into public.satoslim_ad_spend_splits (account_id, split, part, week, spend, meta_orders, updated_at)
  select p_account_id, r.split, r.part, r.week, r.spend, r.meta_orders, p_read_at
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(split text, part text, week date, spend numeric, meta_orders integer)
  where r.week between p_from and p_to;
  get diagnostics v_saved = row_count;

  update public.satoslim_ad_spend_accounts
  set splits_from = least(coalesce(splits_from, p_from), p_from),
      splits_to = greatest(coalesce(splits_to, p_to), p_to),
      splits_read_at = p_read_at,
      splits_error = null
  where account_id = p_account_id;

  return v_saved;
end;
$function$;

create or replace function public.phx_satoslim_ad_compare(p_accounts text[])
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  with weeks as (
    -- The weeks EVERY account is held for: a week with one account missing is no whole to compare with.
    select
      case when count(*) = cardinality(p_accounts) then max(splits_from) end as week_from,
      case when count(*) = cardinality(p_accounts) then min(splits_to) end as week_to
    from public.satoslim_ad_spend_accounts
    where account_id = any (p_accounts) and splits_from is not null
  ),
  held as (
    select
      case when count(*) = cardinality(p_accounts) then max(held_from) end as day_from,
      case when count(*) = cardinality(p_accounts) then min(held_to) end as day_to
    from public.satoslim_ad_spend_accounts
    where account_id = any (p_accounts) and held_from is not null
  ),
  parts as (
    -- Each account apart: one account can be dearer than the other, and that is no place's or age's doing.
    select s.account_id, s.split, s.part, s.week, s.spend, s.meta_orders as orders
    from public.satoslim_ad_spend_splits s, weeks
    where s.account_id = any (p_accounts) and s.week between weeks.week_from and weeks.week_to
  ),
  names as (
    select distinct on (campaign_id) campaign_id, account_id, campaign_name, objective
    from public.satoslim_ad_spend_days
    where account_id = any (p_accounts)
    order by campaign_id, day desc
  ),
  last_spent as (
    select campaign_id, max(day) as day from public.satoslim_ad_spend_days where account_id = any (p_accounts) and spend > 0 group by campaign_id
  ),
  campaigns as (
    -- A week with a day whose orders were never read has no count: null, never too few.
    select d.campaign_id, date_trunc('week', d.day)::date as week, sum(d.spend) as spend,
      case when count(d.meta_orders) = count(*) then sum(d.meta_orders) end as orders
    from public.satoslim_ad_spend_days d, held
    where d.account_id = any (p_accounts) and d.day between held.day_from and held.day_to
    group by d.campaign_id, date_trunc('week', d.day)
  )
  select jsonb_build_object(
    'week_from', (select week_from from weeks),
    'week_to', (select week_to from weeks),
    'days_from', (select day_from from held),
    'days_to', (select day_to from held),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object('account_id', a.account_id, 'read_at', a.splits_read_at, 'error', a.splits_error) order by a.account_id)
      from public.satoslim_ad_spend_accounts a where a.account_id = any (p_accounts)), '[]'::jsonb),
    'parts', coalesce((select jsonb_agg(to_jsonb(p) order by p.split, p.part, p.account_id, p.week) from parts p), '[]'::jsonb),
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object('campaign_id', c.campaign_id, 'account_id', n.account_id, 'name', n.campaign_name,
        'objective', n.objective, 'last_spent_on', l.day, 'week', c.week, 'spend', c.spend, 'orders', c.orders) order by c.campaign_id, c.week)
      from campaigns c join names n using (campaign_id) join last_spent l using (campaign_id)), '[]'::jsonb)
  );
$function$;

revoke execute on function public.phx_satoslim_ad_splits_save(text, date, date, timestamptz, jsonb) from public, anon, authenticated;
revoke execute on function public.phx_satoslim_ad_compare(text[]) from public, anon, authenticated;
grant execute on function public.phx_satoslim_ad_splits_save(text, date, date, timestamptz, jsonb) to service_role;
grant execute on function public.phx_satoslim_ad_compare(text[]) to service_role;

commit;
