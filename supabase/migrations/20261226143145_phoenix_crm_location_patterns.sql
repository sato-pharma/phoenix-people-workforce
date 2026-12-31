-- phoenix_crm_location_patterns
--
-- WHAT THIS CHANGES:
--   1. phoenix_crm_visit_capture_provenance, phoenix_crm_day_starts and phoenix_crm_refused_readings each gain one
--      nullable column, network_address: the internet address a save arrived from, read by the server from the request.
--   2. A new table, phoenix_crm_location_patterns: one row for each person and pattern, read by HR alone.
--   3. A new read-only function, phoenix_crm_find_location_patterns, which finds the patterns for one person or everybody.
--   No existing row, function, policy or grant is changed, and nothing is refused by any of it.
--
-- WHY:
--   Owner, 26 December 2026: "enhance detecting". A fake-location app is refused when its own figures give it away
--   (src/lib/phoenix-crm/fake-location-rules.ts). An app that moves its point a little, or a computer driving the phone,
--   leaves no such figure. Four patterns over several saves do see it, and each was measured on every visit since
--   1 October 2026 before it was written (docs/phoenix-crm-fake-location.md, "The patterns"):
--     home_line            two saves over 1 km apart from one fixed home line within 3 days. One line is in one building.
--                          It finds only people whose positions were already proven false, and nobody else.
--     held_point           one point to its last digit at different customers within 100 minutes, with another error each
--                          time, three times in 14 days. Three people; everybody else at most once.
--     two_number_styles    one phone that writes ordinary numbers and also long ones with whole-number errors.
--     one_phone_two_people a rep's visits saved from another rep's phone.
--   They are evidence for a person to read, never a refusal: a phone of a rare kind may explain one of them.
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz);
--   drop table if exists public.phoenix_crm_location_patterns;
--   alter table public.phoenix_crm_refused_readings drop column network_address;
--   alter table public.phoenix_crm_day_starts drop column network_address;
--   alter table public.phoenix_crm_visit_capture_provenance drop column network_address;
--   Additive in full. Production has NO point-in-time recovery: 7 daily backups are the whole recovery story.
--   This writes no rows and deletes nothing.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_visit_capture_provenance add column if not exists network_address text;
alter table public.phoenix_crm_day_starts add column if not exists network_address text;
alter table public.phoenix_crm_refused_readings add column if not exists network_address text;

comment on column public.phoenix_crm_visit_capture_provenance.network_address is
  'The internet address this save arrived from, read by the server from the request, never from the phone. Null before 26 December 2026.';
comment on column public.phoenix_crm_day_starts.network_address is
  'The internet address "I started working" arrived from, read by the server from the request. Null before 26 December 2026.';
comment on column public.phoenix_crm_refused_readings.network_address is
  'For reason fake_location: the internet address the blocked try arrived from, read by the server from the request.';

create table if not exists public.phoenix_crm_location_patterns (
  id uuid primary key default gen_random_uuid(),
  rep_hr_id text not null,
  pattern text not null,
  -- The other person, on one_phone_two_people alone. Empty on every other pattern, so the key below holds one row each.
  other_hr_id text not null default '',
  saves integer not null,
  days integer not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  detail jsonb not null default '{}'::jsonb,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint phoenix_crm_location_patterns_pattern_check
    check (pattern in ('home_line', 'held_point', 'two_number_styles', 'one_phone_two_people')),
  constraint phoenix_crm_location_patterns_other_check
    check ((pattern = 'one_phone_two_people') = (other_hr_id <> '')),
  constraint phoenix_crm_location_patterns_person_key unique (rep_hr_id, pattern, other_hr_id)
);

comment on table public.phoenix_crm_location_patterns is
  'What several saves of one person say together about where the phone was (owner, 26 December 2026). HR alone reads it, on Suspicious. Evidence for a person to read: it refuses nothing and nobody else is told.';

alter table public.phoenix_crm_location_patterns enable row level security;
create policy phoenix_crm_location_patterns_service_role
  on public.phoenix_crm_location_patterns for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_location_patterns from public, anon, authenticated;
grant all on table public.phoenix_crm_location_patterns to service_role;

-- One person's patterns between two moments, or everybody's when p_hr_id is null. Reads only.
create or replace function public.phoenix_crm_find_location_patterns(
  p_hr_id text default null,
  p_from timestamptz default now() - interval '14 days',
  p_to timestamptz default now()
)
returns table (
  rep_hr_id text,
  pattern text,
  other_hr_id text,
  saves integer,
  days integer,
  first_at timestamptz,
  last_at timestamptz,
  detail jsonb
)
language sql
stable
security definer
set search_path to 'public'
as $$
with v as materialized (
  select x.id, upper(x.entered_by_hr_id) as p, x.customer_id, x.captured_at as t, x.visit_date as d, x.lat, x.lon,
    x.accuracy_meters::numeric as a, c.device_install_id::text as phone, coalesce(c.user_agent, '') as ua,
    c.network_address as ip,
    greatest(length(split_part(x.lat::text, '.', 2)), length(split_part(x.lon::text, '.', 2))) > 8 as long_number
  from public.phoenix_crm_visits x
  left join public.phoenix_crm_visit_capture_provenance c on c.visit_id = x.id
  where not x.is_test
    and x.imported_from_ireports360_at is null
    -- A pharmacy filed with its visit copies the visit's own point: the same reading, never a second one.
    and x.linked_from_visit_id is null
    and x.lat is not null
    and x.captured_at >= p_from and x.captured_at < p_to
    and (p_hr_id is null or x.entered_by_hr_id in (p_hr_id, upper(p_hr_id)))
),
-- ── held_point ────────────────────────────────────────────────────────────────────────────────────────────────────
in_a_row as (
  select v.*, lag(v.lat) over w as before_lat, lag(v.lon) over w as before_lon, lag(v.a) over w as before_a,
    lag(v.t) over w as before_t, lag(v.customer_id) over w as before_customer
  from v where v.a < 50
  window w as (partition by v.p order by v.t, v.id)
),
held as (
  select * from in_a_row
  where t - before_t < interval '100 minutes' and lat = before_lat and lon = before_lon
    and abs(a - before_a) > 0.2 and customer_id is distinct from before_customer
),
-- ── home_line ─────────────────────────────────────────────────────────────────────────────────────────────────────
-- The company's fixed home lines come from these ranges; a phone on mobile data almost never does. An address in them
-- that moves with a phone is told apart by asking for a sign-in from it at night or on a Friday.
sign_in as materialized (
  select upper(s.hr_id) as p, s.created_at as t, trim(split_part(s.ip, ',', 1)) as ip,
    extract(hour from s.created_at at time zone 'Africa/Cairo') as h, extract(isodow from s.created_at at time zone 'Africa/Cairo') as w
  from public.app_sessions s
  where s.hr_id is not null and s.created_at >= p_from - interval '7 days' and s.created_at < p_to + interval '7 days'
    and s.ip ~ '^(156\.(19[2-9]|2[0-9][0-9])|197\.(3[2-9]|4[0-9]|5[0-9]|6[0-3])|41\.(3[2-9]|4[0-9]|23[2-9]))\.'
),
save as materialized (
  select v.id, v.p, v.t, v.lat, v.lon, v.a, v.ip, v.customer_id, 'visit'::text as kind from v where v.a < 100
  union all
  select b.id, upper(b.rep_hr_id), b.started_at, b.lat, b.lon, b.accuracy_meters::numeric, b.network_address, null::uuid, 'day_start'
  from public.phoenix_crm_day_starts b
  where not b.is_test and b.lat is not null and b.accuracy_meters < 100 and b.started_at >= p_from and b.started_at < p_to
    and (p_hr_id is null or b.rep_hr_id in (p_hr_id, upper(p_hr_id)))
),
-- The address the save itself arrived from; before it was recorded, the sign-in of the ten minutes before.
from_line as materialized (
  select distinct on (save.id, save.kind) save.*, coalesce(save.ip, near.ip) as line
  from save left join sign_in near
    on save.ip is null and near.p = save.p and near.t <= save.t and near.t > save.t - interval '10 minutes'
  where coalesce(save.ip, near.ip) is not null
  order by save.id, save.kind, near.t desc nulls last
),
own_line as materialized (
  select f.* from from_line f
  where (select count(distinct s.p) from sign_in s where s.ip = f.line) between 1 and 2
    and exists (
      select 1 from sign_in n
      where n.p = f.p and n.ip = f.line and (n.h >= 22 or n.h < 8 or n.w = 5)
        and abs(extract(epoch from n.t - f.t)) between 3600 and 604800
    )
),
apart as (
  select one.p, one.t as t1, two.t as t2, one.customer_id as c1, two.customer_id as c2, one.kind as k1, two.kind as k2,
    gap.metres, one.lat as lat1, one.lon as lon1, two.lat as lat2, two.lon as lon2
  from own_line one
  join own_line two on two.p = one.p and two.line = one.line and two.t > one.t and two.t - one.t < interval '3 days'
  cross join lateral (
    select 6371000 * 2 * asin(least(1, sqrt(
      power(sin(radians(one.lat - two.lat) / 2), 2)
      + cos(radians(one.lat)) * cos(radians(two.lat)) * power(sin(radians(one.lon - two.lon) / 2), 2)))) as metres
  ) gap
  where gap.metres > 1000 + one.a + two.a
),
-- ── two_number_styles ─────────────────────────────────────────────────────────────────────────────────────────────
-- An iPhone and a Huawei write long numbers honestly, always.
styles as (
  select v.p, v.phone, count(*) filter (where v.long_number) as long_ones, count(*) filter (where not v.long_number) as short_ones,
    count(*) filter (where v.long_number and v.a = trunc(v.a)) as whole_ones,
    count(distinct v.d) filter (where v.long_number) as long_days,
    min(v.t) filter (where v.long_number) as first_long, max(v.t) filter (where v.long_number) as last_long
  from v
  where v.phone is not null and v.a < 100 and v.ua !~* '(iphone|ipad|macintosh|hmscore|huawei)'
  group by 1, 2
),
-- ── one_phone_two_people ──────────────────────────────────────────────────────────────────────────────────────────
-- A rep's own visits only: a manager may log his own visit on the phone of the rep he is out with.
shared_phone as materialized (
  select c.device_install_id::text as phone, upper(x.entered_by_hr_id) as p, count(*) as n, count(distinct x.visit_date) as days,
    min(x.captured_at) as first_at, max(x.captured_at) as last_at
  from public.phoenix_crm_visit_capture_provenance c
  join public.phoenix_crm_visits x on x.id = c.visit_id
  where not x.is_test and x.imported_from_ireports360_at is null and x.linked_from_visit_id is null
    and upper(x.entered_by_hr_id) = upper(x.rep_hr_id)
    and x.captured_at >= p_from and x.captured_at < p_to
    and c.device_install_id is not null
    and (p_hr_id is null or c.device_install_id::text in (select mine.phone from v mine where mine.phone is not null))
  group by 1, 2
),
ranked_phone as (
  select s.*, row_number() over (partition by s.phone order by s.n desc, s.p) as place, first_value(s.p) over (partition by s.phone order by s.n desc, s.p) as owner
  from shared_phone s
)
select h.p, 'held_point', '', count(*)::integer, count(distinct h.d)::integer, min(h.before_t), max(h.t),
  jsonb_build_object('examples', (
    select jsonb_agg(jsonb_build_object('at', e.t, 'minutes', round(extract(epoch from e.t - e.before_t) / 60), 'lat', e.lat, 'lon', e.lon,
      'error', e.a, 'error_before', e.before_a, 'customer_id', e.customer_id, 'customer_before', e.before_customer) order by e.t desc)
    from (select * from held x where x.p = h.p order by x.t desc limit 3) e))
from held h group by h.p having count(*) >= 3
union all
select a.p, 'home_line', '', count(distinct a.t2)::integer, count(distinct (a.t2 at time zone 'Africa/Cairo')::date)::integer, min(a.t1), max(a.t2),
  jsonb_build_object('farthest_metres', round(max(a.metres)), 'examples', (
    select jsonb_agg(jsonb_build_object('at', e.t2, 'before_at', e.t1, 'metres', round(e.metres), 'kind', e.k2, 'kind_before', e.k1,
      'lat', e.lat2, 'lon', e.lon2, 'lat_before', e.lat1, 'lon_before', e.lon1, 'customer_id', e.c2, 'customer_before', e.c1) order by e.t2 desc)
    from (select * from apart x where x.p = a.p order by x.t2 desc, x.metres desc limit 3) e))
from apart a group by a.p
union all
select s.p, 'two_number_styles', '', sum(s.long_ones)::integer, max(s.long_days)::integer, min(s.first_long), max(s.last_long),
  jsonb_build_object('ordinary', sum(s.short_ones), 'whole_errors', sum(s.whole_ones))
from styles s where s.long_ones >= 5 and s.short_ones >= 1 and s.whole_ones >= 0.7 * s.long_ones group by s.p
union all
select r.p, 'one_phone_two_people', r.owner, sum(r.n)::integer, sum(r.days)::integer, min(r.first_at), max(r.last_at),
  jsonb_build_object('phones', count(*))
from ranked_phone r where r.place > 1 group by r.p, r.owner having sum(r.n) >= 2
$$;

comment on function public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz) is
  'The four patterns of phoenix_crm_location_patterns, found fresh from the saves between two moments. Reads only.';

revoke execute on function public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;
