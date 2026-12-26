-- phoenix_crm_long_points
--
-- WHAT THIS CHANGES:
--   1. Three small helpers, phoenix_crm_is_long_point, phoenix_crm_is_fine_error and phoenix_crm_is_android_chrome: a place with
--      more than seven decimals, an error with more than three, and Chrome on an Android phone.
--   2. phoenix_crm_long_point_facts, read-only: how many ordinary positions one phone has saved, and how many other people's
--      phones sent a long one in the last three days. The door asks it only when a long position arrives.
--   3. phoenix_crm_find_location_patterns learns two patterns, long_points and still_readings. The four it had are unchanged.
--   4. The CHECK on phoenix_crm_location_patterns allows the two new names.
--   No row, policy or grant of anything else is changed.
--
-- WHY (owner, 26 December 2026: "find any other app we didn't yet try ... until all your gaps regarding this matter is closed"):
--   An app that shakes its point writes figures like a phone's, and nothing refused it. What it cannot copy is the length of
--   the number: Android's own location service gives Chrome seven decimals, and a made-up position nearly always arrives with
--   fourteen or more. Of 22,568 visits logged from Chrome on Android since 12 October, by 75 people, 1,205 carry a long number, and all of
--   them are from nine people already caught. A phone whose own location service is missing can write long numbers honestly, so
--   the door refuses only a phone that has itself saved ordinary ones before; the rest is told to HR as a pattern.
--   The error says the same: Android gives it three decimals. Of 401 such visits that carry what the phone said, 396 keep to it and
--   five do not, all five made up, three of them with a place that was searched for and so has only seven decimals.
--
-- ROLLBACK:
--   run the function in 20261226144639_phoenix_crm_location_patterns_held_saves.sql again;
--   delete from public.phoenix_crm_location_patterns where pattern in ('long_points', 'still_readings');
--   alter table public.phoenix_crm_location_patterns drop constraint phoenix_crm_location_patterns_pattern_check;
--   then add it back with the four names, and drop the four new functions.
--   Production has NO point-in-time recovery: 7 daily backups are the whole recovery story. This writes no rows.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_location_patterns drop constraint if exists phoenix_crm_location_patterns_pattern_check;
alter table public.phoenix_crm_location_patterns add constraint phoenix_crm_location_patterns_pattern_check
  check (pattern in ('home_line', 'held_point', 'two_number_styles', 'one_phone_two_people', 'long_points', 'still_readings'));

-- A position is seven decimals multiplied out, so one can carry a stray digit in its fifteenth place (14 honest visits do). The
-- margin is a hundred thousand times wider than that digit and a hundred times narrower than an eighth decimal.
create or replace function public.phoenix_crm_is_long_point(p_lat double precision, p_lon double precision)
returns boolean
language sql
immutable
security definer
set search_path to 'public'
as $$
  select coalesce(greatest(abs(p_lat - round(p_lat::numeric, 7)::double precision), abs(p_lon - round(p_lon::numeric, 7)::double precision)) > 1e-10, false)
$$;

-- 13.038 m is kept by the phone as a 32-bit figure and handed over as 13.038000106811523, so the margin is twice that slip.
create or replace function public.phoenix_crm_is_fine_error(p_error double precision)
returns boolean
language sql
immutable
security definer
set search_path to 'public'
as $$
  select coalesce(abs(p_error - round(p_error::numeric, 3)::double precision) > p_error * 1.2e-7, false)
$$;

-- "X11; Linux" is a phone asking for the desktop page. Huawei's phones have no Google service and write long numbers honestly.
create or replace function public.phoenix_crm_is_android_chrome(p_user_agent text)
returns boolean
language sql
immutable
security definer
set search_path to 'public'
as $$
  select coalesce(p_user_agent ~ '(Android|X11; Linux)' and p_user_agent ~ 'Chrome/' and p_user_agent !~* '(HMSCore|Huawei|Harmony)', false)
$$;

create or replace function public.phoenix_crm_long_point_facts(p_install text, p_hr_id text, p_at timestamptz default now())
returns table (ordinary_saves integer, other_people integer)
language sql
stable
security definer
set search_path to 'public'
as $$
with other_saves as (
  select upper(x.entered_by_hr_id) as p
  from public.phoenix_crm_visits x
  join public.phoenix_crm_visit_capture_provenance c on c.visit_id = x.id
  where x.visit_date >= ((p_at - interval '3 days') at time zone 'Africa/Cairo')::date
    and x.captured_at >= p_at - interval '3 days' and x.captured_at < p_at
    and not x.is_test and x.imported_from_ireports360_at is null and x.linked_from_visit_id is null
    and x.accuracy_meters < 1000
    and (public.phoenix_crm_is_long_point(x.lat, x.lon) or public.phoenix_crm_is_fine_error((c.reading_marks->>'accuracy')::double precision))
    and public.phoenix_crm_is_android_chrome(c.user_agent)
    and not exists (select 1 from public.phoenix_crm_visits_left_out l where l.visit_id = x.id)
  union
  -- Refused for this and for nothing else. One an app's own figures gave away says nothing about anybody's phone.
  select upper(r.rep_hr_id)
  from public.phoenix_crm_refused_readings r
  where r.reason = 'fake_location' and not r.is_test and r.fake_signs = array['long_android_point']
    and r.refused_at >= p_at - interval '3 days' and r.refused_at < p_at
)
select
  (select count(*)::integer
   from public.phoenix_crm_visit_capture_provenance c
   join public.phoenix_crm_visits x on x.id = c.visit_id
   where c.device_install_id = p_install and not c.is_test and x.lat is not null and x.accuracy_meters < 1000
     and x.imported_from_ireports360_at is null and x.linked_from_visit_id is null
     and public.phoenix_crm_is_android_chrome(c.user_agent) and not public.phoenix_crm_is_long_point(x.lat, x.lon)
     and not public.phoenix_crm_is_fine_error((c.reading_marks->>'accuracy')::double precision)),
  (select count(*)::integer from other_saves o where o.p <> upper(p_hr_id))
$$;

comment on function public.phoenix_crm_long_point_facts(text, text, timestamptz) is
  'How many ordinary positions this phone has saved, and how many other people sent one written more finely than Android does, from Chrome on Android, in the last three days. Reads only.';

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
    -- Kept on the phone without signal, or read a while before the press: it arrives from wherever the phone is by then.
    coalesce(c.queued_seconds, 0) > 120 or coalesce(c.fix_age_seconds, 0) > 120 as read_earlier,
    greatest(length(split_part(x.lat::text, '.', 2)), length(split_part(x.lon::text, '.', 2))) > 8 as long_number,
    public.phoenix_crm_is_long_point(x.lat, x.lon) or public.phoenix_crm_is_fine_error((c.reading_marks->>'accuracy')::double precision) as finer, c.reading_marks as marks,
    exists (select 1 from public.phoenix_crm_visits_left_out l where l.visit_id = x.id) as left_out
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
  select v.id, v.p, v.t, v.lat, v.lon, v.a, v.ip, v.customer_id, 'visit'::text as kind from v where v.a < 100 and not v.read_earlier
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
-- ── long_points ──────────────────────────────────────────────────────────────────────────────────────────────────
-- What the door cannot refuse: a phone with no ordinary save of its own to be compared with. When many people's phones write
-- so at once, a browser or Google changed something, and it is nobody's news.
long_points as (
  select v.p, count(*) as n, count(distinct v.d) as days, min(v.t) as first_at, max(v.t) as last_at, count(distinct v.phone) as phones
  from v
  where v.finer and v.a < 1000 and not v.left_out and public.phoenix_crm_is_android_chrome(v.ua)
  group by v.p having count(*) >= 3
),
-- ── still_readings ───────────────────────────────────────────────────────────────────────────────────────────────
-- Ten readings or more in one press, and every one the same point. The lowest of 379 honest presses gave three.
still_readings as (
  select v.p, count(*) as n, count(distinct v.d) as days, min(v.t) as first_at, max(v.t) as last_at, max((v.marks->>'readings')::numeric) as readings
  from v
  where v.a < 50 and not v.left_out and (v.marks->>'points')::numeric = 1 and (v.marks->>'readings')::numeric >= 10
  group by v.p having count(*) >= 2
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
select l.p, 'long_points', '', l.n::integer, l.days::integer, l.first_at, l.last_at, jsonb_build_object('phones', l.phones)
from long_points l where (select f.other_people from public.phoenix_crm_long_point_facts(null, l.p, p_to) f) < 8
union all
select r.p, 'still_readings', '', r.n::integer, r.days::integer, r.first_at, r.last_at, jsonb_build_object('readings', r.readings)
from still_readings r
union all
select r.p, 'one_phone_two_people', r.owner, sum(r.n)::integer, sum(r.days)::integer, min(r.first_at), max(r.last_at),
  jsonb_build_object('phones', count(*))
from ranked_phone r where r.place > 1 group by r.p, r.owner having sum(r.n) >= 2
$$;

revoke execute on function public.phoenix_crm_is_long_point(double precision, double precision) from public, anon, authenticated;
grant execute on function public.phoenix_crm_is_long_point(double precision, double precision) to service_role;
revoke execute on function public.phoenix_crm_is_fine_error(double precision) from public, anon, authenticated;
grant execute on function public.phoenix_crm_is_fine_error(double precision) to service_role;
revoke execute on function public.phoenix_crm_is_android_chrome(text) from public, anon, authenticated;
grant execute on function public.phoenix_crm_is_android_chrome(text) to service_role;
revoke execute on function public.phoenix_crm_long_point_facts(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.phoenix_crm_long_point_facts(text, text, timestamptz) to service_role;
revoke execute on function public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.phoenix_crm_find_location_patterns(text, timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;
