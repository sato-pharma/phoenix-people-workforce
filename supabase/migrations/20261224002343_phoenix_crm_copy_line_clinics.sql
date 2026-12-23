-- phoenix_crm_copy_line_clinics
--
-- WHAT THIS CHANGES:
--   One NEW SECURITY DEFINER function, public.phoenix_crm_copy_line_clinics(p jsonb), service_role only. It copies
--   another line's clinics onto a customer who is ALREADY validated and stands on one of that line's doors: each copy is
--   a 'line_twin' place exactly as phoenix_crm_share_line_validation writes one (no photo, trusted_basis naming the
--   source), with one 'place_added' event. No table, column, grant or existing function changes, and no row is written.
--
-- WHY (owner, Super Admin, 2026-12-24, "Fix it"): phoenix_crm_share_line_validation copies places only to a customer
--   still waiting. A second clinic added on one line afterwards never reached the same doctor on the other two, so a rep
--   standing at that door was refused as far: one rep, 9 times on 6 Dec 2026, at one doctor's second clinic.
--   Seven such rows were filled by hand on his "Copy all 7". Account: docs/phoenix-crm-line-twins.md.
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_copy_line_clinics(jsonb);
--   A copy it wrote is an ordinary line_twin place and may stay; its source's move and removal carry it.

begin;
set local lock_timeout = '5s';

create or replace function public.phoenix_crm_copy_line_clinics(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_ids jsonb := p -> 'source_place_ids';
  v_customer public.phoenix_crm_customers%rowtype;
  v_source record;
  v_place_id uuid;
  v_place_ids uuid[] := '{}';
  v_why text;
  v_skipped jsonb := '{}'::jsonb;
begin
  if v_seat is null or v_actor is null or nullif(p ->> 'customer_id', '') is null
    or jsonb_typeof(v_ids) is distinct from 'array'
    or jsonb_array_length(v_ids) not between 1 and 5 then
    raise exception 'phoenix_crm:bad_input';
  end if;

  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));

  select c.* into v_customer
  from public.phoenix_crm_customers c
  where c.id = (p ->> 'customer_id')::uuid
    and c.seat_id = v_seat
    and c.is_test = v_is_test
  for update;
  if not found then
    raise exception 'phoenix_crm:customer_not_found';
  end if;
  if v_customer.list_type not in ('AM', 'PM') then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_customer.status <> 'active' or v_customer.validated_at is null then
    return jsonb_build_object('skipped', 'not_validated', 'customer_id', v_customer.id);
  end if;

  for v_source in
    select e.id as asked_id, e.ord, pl.*, sc.line_code as source_line, sc.status as source_status, sc.list_type as source_list,
      sc.validated_at as source_validated_at, sc.validated_by_hr_id as source_validated_by
    from jsonb_array_elements_text(v_ids) with ordinality as e(id, ord)
    left join public.phoenix_crm_places pl on pl.id = e.id::uuid
    left join public.phoenix_crm_customers sc on sc.id = pl.customer_id
    order by e.ord
  loop
    v_why := case
      -- Still an own place of a Phoenix validation of the same list, on another seat and line.
      when v_source.status is distinct from 'active' or v_source.point_source = 'line_twin' or v_source.is_test is distinct from v_is_test
        or v_source.seat_id = v_seat or v_source.source_status is distinct from 'active' or v_source.source_validated_at is null
        or v_source.source_list is distinct from v_customer.list_type or v_source.source_line is not distinct from v_customer.line_code
        then 'source_gone'
      -- A clinic still waiting for the Super Admin is nobody's yet.
      when exists (select 1 from public.phoenix_crm_validation_reviews r where r.place_id = v_source.id and r.status = 'pending')
        then 'source_in_review'
      -- The two rows are one doctor only when they already stand on one door.
      when not exists (
        select 1
        from public.phoenix_crm_places mine
        join public.phoenix_crm_places theirs on theirs.customer_id = v_source.customer_id and theirs.status = 'active' and theirs.point_source <> 'line_twin'
        where mine.customer_id = v_customer.id and mine.status = 'active'
          and 111195 * sqrt(power(mine.lat - theirs.lat, 2) + power((mine.lon - theirs.lon) * cos(radians(theirs.lat)), 2)) <= 150
      ) then 'no_shared_door'
      when exists (
        select 1 from public.phoenix_crm_places mine
        where mine.customer_id = v_customer.id and mine.status = 'active'
          and 111195 * sqrt(power(mine.lat - v_source.lat, 2) + power((mine.lon - v_source.lon) * cos(radians(v_source.lat)), 2)) <= 150
      ) then 'has_clinic'
      -- A person took this clinic off this list: the system never puts it back.
      when exists (
        select 1 from public.phoenix_crm_places gone
        where gone.customer_id = v_customer.id and gone.status = 'retired' and upper(coalesce(gone.retired_by_hr_id, '')) <> 'SYSTEM'
          and 111195 * sqrt(power(gone.lat - v_source.lat, 2) + power((gone.lon - v_source.lon) * cos(radians(v_source.lat)), 2)) <= 150
      ) then 'taken_off'
      when (select count(*) from public.phoenix_crm_places mine where mine.customer_id = v_customer.id and mine.status = 'active') >= 5
        then 'too_many_places'
    end;
    if v_why is not null then
      v_skipped := v_skipped || jsonb_build_object(v_source.asked_id, v_why);
      continue;
    end if;

    insert into public.phoenix_crm_places (
      customer_id, seat_id, label, address, brick_id, brick_name, zone, lat, lon, accuracy_meters, timings,
      photo_path, captured_at, created_by_hr_id, is_test, brick_distance_km, area_code, area_name, region_code,
      region_name, pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters,
      photo_captured_at, point_source, brick_lookup, session, trusted_basis
    )
    values (
      v_customer.id, v_seat, v_source.label, v_source.address, v_source.brick_id, v_source.brick_name, v_source.zone,
      v_source.lat, v_source.lon, v_source.accuracy_meters, v_source.timings,
      null, v_source.captured_at, v_actor, v_is_test, v_source.brick_distance_km, v_source.area_code, v_source.area_name,
      v_source.region_code, v_source.region_name,
      case when v_source.point_source in ('photo', 'pin') then v_source.pin_lat end,
      case when v_source.point_source in ('photo', 'pin') then v_source.pin_lon end,
      case when v_source.point_source in ('photo', 'pin') then v_source.pin_accuracy_meters end,
      v_source.photo_lat, v_source.photo_lon, v_source.photo_accuracy_meters, v_source.photo_captured_at,
      'line_twin', v_source.brick_lookup, v_source.session,
      jsonb_build_object(
        'kind', 'line_twin',
        'source_place_id', v_source.id,
        'source_customer_id', v_source.customer_id,
        'source_seat_id', v_source.seat_id,
        'source_line', v_source.source_line,
        'source_point_source', v_source.point_source,
        'source_validated_at', v_source.source_validated_at,
        'source_validated_by_hr_id', v_source.source_validated_by
      )
    )
    returning id into v_place_id;
    v_place_ids := v_place_ids || v_place_id;

    insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
    values (v_seat, v_customer.id, v_place_id, 'place_added', v_actor,
      jsonb_build_object('mode', 'line_twin', 'source_place_id', v_source.id, 'source_customer_id', v_source.customer_id), v_is_test);
  end loop;

  return jsonb_build_object('customer_id', v_customer.id, 'place_ids', to_jsonb(v_place_ids), 'skipped_places', v_skipped);
end;
$$;

revoke execute on function public.phoenix_crm_copy_line_clinics(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_copy_line_clinics(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
