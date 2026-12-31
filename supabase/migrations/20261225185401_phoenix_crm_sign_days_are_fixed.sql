-- WHAT  A clinic's days and hours can come from the clinic's OWN SIGN, and then nobody's form changes them.
--       · phoenix_crm_places.sign_timings   what the sign gave: {"days":[…],"hours":true|false,…}. Null = the
--                                           days are the rep's own, as before.
--       · phoenix_crm_set_sign_timings(p)   the one door that writes it, with the days it sets (service role).
--       · a trigger on phoenix_crm_places   refuses any other write that would change those days, and gives a
--                                           copied clinic (another line's list) the same mark as its source.
-- WHY   Owner, 25 Dec 2026: "if a doctor signboard is opposite what the rep added by his hand, so trust the
--       signboard … since we can catch it from the signboard, then it is fixed and he can't change it or
--       remove it." The days are read in the app (src/lib/phoenix-crm/sign-timetable.ts) from words already
--       stored with the place; no photo is read again.
--       The refusal is a trigger and not a line in phoenix_crm_update_place, so a door written later cannot
--       forget it. The clinic's name and its Ramadan hours stay the rep's; so do the hours, when the sign
--       gives days and no hours.
--       The event is its own type and never `place_updated`: that one is read as "the newest decision about
--       where this place is" (PLACE_STANDING_EVENTS), so writing it here would lift a Super Admin's lock.
-- UNDO  drop trigger if exists phoenix_crm_places_sign_days on public.phoenix_crm_places;
--       drop function if exists public.phoenix_crm_places_sign_days();
--       drop function if exists public.phoenix_crm_set_sign_timings(jsonb);
--       alter table public.phoenix_crm_places drop column if exists sign_timings;
--       The days a sign replaced are in phoenix_crm_list_events, event_type 'place_days_from_sign', details.before.

begin;

set local lock_timeout = '5s';

alter table public.phoenix_crm_places add column if not exists sign_timings jsonb;

comment on column public.phoenix_crm_places.sign_timings is
  'The days and hours read from this clinic''s own sign. While it holds "days", the normal days in timings are fixed: phoenix_crm_set_sign_timings alone changes them. Null = the rep''s own days.';

create or replace function public.phoenix_crm_places_sign_days()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hours boolean;
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op = 'INSERT' then
    -- The same clinic on another line's list keeps the sign's days as its source holds them.
    if new.sign_timings is null and new.point_source = 'line_twin' and (new.trusted_basis ->> 'source_place_id') is not null then
      select pl.sign_timings into new.sign_timings
      from public.phoenix_crm_places pl
      where pl.id = (new.trusted_basis ->> 'source_place_id')::uuid;
    end if;
    return new;
  end if;

  -- The sign's own door writes the days and the mark together; it is the only one that touches the mark.
  if new.timings is not distinct from old.timings
    or new.sign_timings is distinct from old.sign_timings
    or jsonb_typeof(old.sign_timings -> 'days') is distinct from 'array' then
    return new;
  end if;

  v_hours := coalesce((old.sign_timings ->> 'hours')::boolean, false);
  select jsonb_agg(distinct w.item order by w.item) into v_before
  from (
    select case when v_hours
        then jsonb_build_array(t -> 'weekday', t -> 'startMinute', coalesce(t -> 'endMinute', 'null'::jsonb))
        else jsonb_build_array(t -> 'weekday') end as item
    from jsonb_array_elements(old.timings) as t
    where coalesce(t ->> 'season', 'normal') = 'normal'
  ) w;
  select jsonb_agg(distinct w.item order by w.item) into v_after
  from (
    select case when v_hours
        then jsonb_build_array(t -> 'weekday', t -> 'startMinute', coalesce(t -> 'endMinute', 'null'::jsonb))
        else jsonb_build_array(t -> 'weekday') end as item
    from jsonb_array_elements(new.timings) as t
    where coalesce(t ->> 'season', 'normal') = 'normal'
  ) w;
  if v_after is distinct from v_before then
    raise exception 'phoenix_crm:sign_days_fixed';
  end if;
  return new;
end;
$$;

revoke execute on function public.phoenix_crm_places_sign_days() from public, anon, authenticated;
grant execute on function public.phoenix_crm_places_sign_days() to service_role;

create or replace trigger phoenix_crm_places_sign_days
  before insert or update of timings on public.phoenix_crm_places
  for each row execute function public.phoenix_crm_places_sign_days();

create or replace function public.phoenix_crm_set_sign_timings(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_timings jsonb := p -> 'timings';
  v_sign jsonb := p -> 'sign_timings';
  v_seat text;
  v_place public.phoenix_crm_places%rowtype;
begin
  if v_actor is null or nullif(p ->> 'place_id', '') is null
    or jsonb_typeof(v_timings) is distinct from 'array' or jsonb_array_length(v_timings) = 0
    or jsonb_typeof(v_sign) is distinct from 'object' then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select pl.seat_id into v_seat from public.phoenix_crm_places pl where pl.id = (p ->> 'place_id')::uuid;
  if v_seat is null then
    raise exception 'phoenix_crm:place_not_found';
  end if;
  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));

  select pl.* into v_place
  from public.phoenix_crm_places pl
  where pl.id = (p ->> 'place_id')::uuid
  for update;
  if v_place.status <> 'active' then
    return jsonb_build_object('place_id', v_place.id, 'skipped', 'not_active');
  end if;
  -- The days were worked out from the row as the caller read it; a rep who saved since then is read again.
  if p ? 'expected_timings' and (p -> 'expected_timings') is distinct from v_place.timings then
    return jsonb_build_object('place_id', v_place.id, 'skipped', 'changed_since');
  end if;

  update public.phoenix_crm_places pl
  set timings = v_timings,
      sign_timings = v_sign,
      updated_at = now()
  where pl.id = v_place.id;

  insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
  values (
    v_place.seat_id, v_place.customer_id, v_place.id, 'place_days_from_sign', v_actor,
    jsonb_build_object(
      'before', jsonb_build_object('timings', v_place.timings, 'sign_timings', v_place.sign_timings),
      'after', jsonb_build_object('timings', v_timings, 'sign_timings', v_sign)
    ),
    v_place.is_test
  );
  return jsonb_build_object('place_id', v_place.id, 'customer_id', v_place.customer_id, 'set', true);
end;
$$;

revoke execute on function public.phoenix_crm_set_sign_timings(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_set_sign_timings(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
