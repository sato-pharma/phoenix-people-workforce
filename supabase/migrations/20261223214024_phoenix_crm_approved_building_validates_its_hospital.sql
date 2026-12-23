-- phoenix_crm_approved_building_validates_its_hospital
--
-- WHAT THIS CHANGES: one new function, one new index and two replaced functions. No table, column, constraint or row.
--   1. public.phoenix_crm_validate_building_own_customer(uuid) — NEW. For a building a person has approved, the AM
--      customer of the same name (phoenix_crm_fold_name) still waiting on the same rep's list gets a place of its own
--      from the building's door photograph, an approved review and validated_at = the building's decided_at.
--   2. public.phoenix_crm_decide_shared_place(jsonb) — the body 20261123153104 wrote (md5 f76e8701… on production,
--      read from pg_proc on 23 Dec 2026). APPROVE calls 1 and adds the hospital to 'validated'; REJECT also retires
--      the place 1 wrote, so the hospital goes back to To validate with the building's other customers.
--   3. public.phoenix_crm_restore_shared_place(jsonb) — the body 20261123153104 wrote (md5 f0c7e868… on production).
--      Taking the rejection back also brings that place back.
--   4. phoenix_crm_places_approved_building_idx — finds the place 1 wrote by its building.
-- WHY: owner, 23 Dec 2026, "Make it automatic". مستشفى نقاده العام was photographed as a building on 25 Nov 2026 and
--   approved on 29 Nov, and its own row on the rep's list stayed "To validate" until he saw it on 23 Dec.
-- WHAT IT LEAVES ALONE: a building nobody approved, a name two rows share, a hospital with a place in use, one whose
--   own capture is waiting or was rejected, one with a drop request open, and every PM customer.
-- ROLLBACK: re-run both function blocks of 20261123153104_phoenix_crm_building_reject_closes_its_reviews.sql, then
--   drop function public.phoenix_crm_validate_building_own_customer(uuid) and the index. Hospitals already validated
--   stay validated.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: no row is written when it is applied.

begin;

set local lock_timeout = '5s';

create index if not exists phoenix_crm_places_approved_building_idx
  on public.phoenix_crm_places ((trusted_basis ->> 'shared_place_id'))
  where trusted_basis ->> 'kind' = 'approved_building';

create or replace function public.phoenix_crm_validate_building_own_customer(p_shared_place_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_venue public.phoenix_crm_shared_places%rowtype;
  v_customer public.phoenix_crm_customers%rowtype;
  v_key text;
  v_matches integer;
  v_place_id uuid;
  v_review_id uuid;
begin
  -- The caller holds the seat's lock and the building's row.
  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = p_shared_place_id;
  if not found or v_venue.status <> 'active' or v_venue.decided_at is null or v_venue.decided_by_hr_id is null
    or v_venue.photo_path is null then
    return null;
  end if;
  v_key := public.phoenix_crm_fold_name(v_venue.name);
  if coalesce(v_key, '') = '' then
    return null;
  end if;

  -- The AM row of the same name on the same rep's list. Two of them: nobody guesses which.
  select count(*) into v_matches
  from public.phoenix_crm_customers c
  where c.seat_id = v_venue.seat_id and c.is_test = v_venue.is_test and c.list_type = 'AM'
    and c.status in ('active', 'pending') and public.phoenix_crm_fold_name(c.name) = v_key;
  if v_matches <> 1 then
    return null;
  end if;
  select c.* into v_customer
  from public.phoenix_crm_customers c
  where c.seat_id = v_venue.seat_id and c.is_test = v_venue.is_test and c.list_type = 'AM'
    and c.status = 'pending' and public.phoenix_crm_fold_name(c.name) = v_key
  for update;
  if not found then
    return null;
  end if;

  -- What another line's validation is refused for (phoenix_crm_share_line_validation) is refused here too: a
  -- place already in use, a capture of its own waiting or REJECTED, a drop request still open.
  if exists (select 1 from public.phoenix_crm_places pl where pl.customer_id = v_customer.id and pl.status = 'active')
    or exists (
      select 1 from public.phoenix_crm_validation_reviews r
      where r.customer_id = v_customer.id and r.status in ('pending', 'rejected')
    )
    or exists (
      select 1 from public.phoenix_crm_list_requests q
      where q.seat_id = v_venue.seat_id and q.is_test = v_venue.is_test and q.kind = 'drop' and q.status = 'pending'
        and (
          q.customer_id = v_customer.id
          or (q.customer_id is null and v_customer.reference_contact_crm_id is not null and q.reference_contact_crm_id = v_customer.reference_contact_crm_id)
        )
    )
    -- One place of its own per photo (phoenix_crm_places_photo_uidx): a second would refuse the approval itself.
    or exists (select 1 from public.phoenix_crm_places pl where pl.photo_path = v_venue.photo_path and pl.shared_place_id is null) then
    return null;
  end if;

  -- A place of its OWN, never a seat: a seat's photograph is the building's timetable, and this one is its door.
  -- The hours stay empty, because nobody has said them.
  insert into public.phoenix_crm_places (
    customer_id, seat_id, address, zone, brick_id, brick_name, brick_distance_km, brick_lookup,
    area_code, area_name, region_code, region_name, lat, lon, accuracy_meters,
    pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, photo_captured_at,
    point_source, moved_at, moved_by_hr_id, move_reason, photo_path, captured_at, device_skew_minutes,
    signboard_check, timings, created_by_hr_id, is_test, trusted_basis
  )
  values (
    v_customer.id, v_venue.seat_id, v_venue.address, v_venue.zone, v_venue.brick_id, v_venue.brick_name,
    v_venue.brick_distance_km, v_venue.brick_lookup, v_venue.area_code, v_venue.area_name, v_venue.region_code,
    v_venue.region_name, v_venue.lat, v_venue.lon, v_venue.accuracy_meters,
    v_venue.pin_lat, v_venue.pin_lon, v_venue.pin_accuracy_meters, v_venue.photo_lat, v_venue.photo_lon,
    v_venue.photo_accuracy_meters, v_venue.photo_captured_at,
    v_venue.point_source, v_venue.moved_at, v_venue.moved_by_hr_id, v_venue.move_reason, v_venue.photo_path,
    v_venue.captured_at, v_venue.device_skew_minutes, v_venue.signboard_check, '[]'::jsonb,
    v_venue.created_by_hr_id, v_venue.is_test,
    jsonb_build_object(
      'kind', 'approved_building', 'shared_place_id', v_venue.id,
      'approved_by_hr_id', v_venue.decided_by_hr_id, 'approved_at', v_venue.decided_at
    )
  )
  returning id into v_place_id;

  -- The building's approval is this place's approval: same person, same moment. Without its row Place checks would
  -- ask for the same photograph a second time.
  insert into public.phoenix_crm_validation_reviews (
    seat_id, customer_id, place_id, is_test, kind, status, google, created_by_hr_id, decided_by_hr_id, decided_at,
    system_advice_at_decision, system_advice_code_at_decision
  )
  values (
    v_venue.seat_id, v_customer.id, v_place_id, v_venue.is_test, 'validation', 'approved',
    jsonb_build_object('reason', 'confirmed_by_admin', 'confirmed_by_hr_id', v_venue.decided_by_hr_id, 'shared_place_id', v_venue.id),
    v_venue.created_by_hr_id, v_venue.decided_by_hr_id, v_venue.decided_at,
    v_venue.system_advice_at_decision, v_venue.system_advice_code_at_decision
  )
  returning id into v_review_id;

  -- 🔴 DATED WITH THE APPROVAL, never with the day the row is written (owner, 23 Dec 2026: "Show with the date it was
  -- validated and approved in it"). Validated by the rep who took the photograph, as an approved place of its own is.
  update public.phoenix_crm_customers c
  set status = 'active', validated_at = v_venue.decided_at, validated_by_hr_id = v_venue.created_by_hr_id,
      reopened_at = null, status_changed_at = v_venue.decided_at, updated_at = now()
  where c.id = v_customer.id;

  insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
  values (
    v_venue.seat_id, v_customer.id, v_place_id, 'validation_review_approved', v_venue.decided_by_hr_id,
    jsonb_build_object(
      'review_id', v_review_id, 'validated', true, 'why', 'shared_place_approved',
      'shared_place_id', v_venue.id, 'shared_place_name', v_venue.name
    ),
    v_venue.is_test
  );

  return jsonb_build_object(
    'customer_id', v_customer.id, 'customer_name', v_customer.name, 'place_id', v_place_id, 'own_building', true
  );
end;
$$;

revoke execute on function public.phoenix_crm_validate_building_own_customer(uuid) from public, anon, authenticated;
grant execute on function public.phoenix_crm_validate_building_own_customer(uuid) to service_role;

create or replace function public.phoenix_crm_decide_shared_place(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := nullif(p ->> 'shared_place_id', '')::uuid;
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_decision text := coalesce(p ->> 'decision', '');
  v_note text := nullif(regexp_replace(trim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_reason text := nullif(trim(coalesce(p ->> 'refusal_reason', '')), '');
  v_venue public.phoenix_crm_shared_places%rowtype;
  v_seated record;
  v_reopened jsonb := '[]'::jsonb;
  v_places integer := 0;
  v_validated jsonb := '[]'::jsonb;
  v_keeps_decision boolean := false;
  -- 2026-11-23: the review a rejection closes, and how many it closed.
  v_review_id uuid;
  v_reviews_closed integer := 0;
  -- 2026-12-23: the hospital this building IS, when the approval validated it.
  v_own jsonb;
begin
  if v_id is null or v_actor is null or v_decision not in ('approve', 'reject')
    or (v_note is not null and char_length(v_note) > 500) then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = v_id;
  if not found then
    raise exception 'phoenix_crm:shared_place_not_found';
  end if;
  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_venue.seat_id));
  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = v_id for update;
  if v_venue.status = 'retired' then
    raise exception 'phoenix_crm:shared_place_retired';
  end if;

  -- 🔴 A BUILDING THE SUPER ADMIN APPROVED IS REJECTED BY THE SUPER ADMIN ALONE (owner, 2026-11-16, the same
  -- ruling as phoenix_crm_decide_validation_review).
  if v_decision = 'reject' and v_venue.status = 'active'
    and public.phoenix_crm_is_super_admin(v_venue.decided_by_hr_id)
    and not public.phoenix_crm_is_super_admin(v_actor) then
    raise exception 'phoenix_crm:approved_by_super_admin';
  end if;

  -- 🔴 ...AND NOT THROUGH THE BUILDING EITHER: rejecting it retires every seat in it, so it is refused for anyone but a
  -- Super Admin while a validated customer seated in it stands on his approval (a review he approved, or a place he
  -- created). Pending seats count for nothing yet, so a held building is still the SFE's to reject.
  if v_decision = 'reject' and not public.phoenix_crm_is_super_admin(v_actor) and exists (
    select 1
    from public.phoenix_crm_places pl
    join public.phoenix_crm_customers c on c.id = pl.customer_id
    where (pl.shared_place_id = v_id or (pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_id::text)) and pl.status = 'active' and c.status = 'active'
      and (
        public.phoenix_crm_is_super_admin(pl.created_by_hr_id)
        or exists (
          select 1 from public.phoenix_crm_validation_reviews r
          where r.place_id = pl.id and r.status = 'approved' and public.phoenix_crm_is_super_admin(r.decided_by_hr_id)
        )
      )
  ) then
    raise exception 'phoenix_crm:approved_by_super_admin';
  end if;

  if v_decision = 'approve' then
    -- 🔴 KEEP IT / A BULK APPROVE OF A BUILDING A SUPER ADMIN ALREADY APPROVED LEAVES HIS NAME ON IT: the reject
    -- lock above reads decided_by_hr_id, so re-stamping it with the SFE Manager would dissolve the lock.
    -- His name, his time and his note stay together: a Keep it by anyone else changes none of the three.
    v_keeps_decision := coalesce(
      v_venue.status = 'active'
        and public.phoenix_crm_is_super_admin(v_venue.decided_by_hr_id)
        and not public.phoenix_crm_is_super_admin(v_actor),
      false
    );
    update public.phoenix_crm_shared_places
    set status = 'active',
        decided_at = case when v_keeps_decision then v_venue.decided_at else now() end,
        decided_by_hr_id = case when v_keeps_decision then v_venue.decided_by_hr_id else v_actor end,
        decision_note = case when v_keeps_decision then v_venue.decision_note else v_note end,
        refusal_reason = null, updated_at = now()
    where id = v_id;

    -- 🔴 APPROVING THE BUILDING CONFIRMS THE DOCTORS WAITING IN IT (owner, 2026-10-14: a visit to a doctor in
    -- a building the system was still checking counts in no KPI "until the admin confirm the polyclinic and
    -- the doctors in it"). A seating in a held venue left each customer pending
    -- (phoenix_crm_validate_customer); this is the one place that releases them. It is NOT a blanket
    -- validation: a building with no timetable on file, a timetable read as another name or as no
    -- schedule, and a customer whose own location is waiting on a validation review all STAY pending — the
    -- same three holds phoenix_crm_settle_venue_timetable keeps. `unjudged` and an unread board never hold
    -- (owner, 2026-10-08), so they are confirmed here.
    for v_seated in
      select pl.id as place_id, pl.customer_id, pl.schedule_check, pl.is_test, c.name as customer_name
      from public.phoenix_crm_places pl
      join public.phoenix_crm_customers c on c.id = pl.customer_id
      where pl.shared_place_id = v_id and pl.status = 'active' and c.status = 'pending'
      order by pl.created_at
    loop
      -- 2026-11-14 (left items), two changes to the three holds above and nothing else:
      --   * a review still waiting holds him only while the place it is about is ACTIVE. A place retired with
      --     its building leaves its review pending, and that review is nobody's to decide.
      --   * the first two holds (no timetable on file; a timetable read as another name or as no schedule) do
      --     not hold a seat A PERSON ALREADY APPROVED. Those are the very customers a review is held for, and
      --     phoenix_crm_decide_validation_review now leaves them waiting for this building: without this they
      --     would stay pending with nothing left to decide.
      if exists (
          select 1 from public.phoenix_crm_validation_reviews r
          where r.customer_id = v_seated.customer_id and r.status = 'pending'
            and exists (select 1 from public.phoenix_crm_places pl where pl.id = r.place_id and pl.status = 'active')
        )
        or (
          (v_venue.schedule_photo_path is null or (v_seated.schedule_check ->> 'verdict') in ('other_name', 'no_schedule'))
          and not exists (
            select 1 from public.phoenix_crm_validation_reviews r
            where r.place_id = v_seated.place_id and r.status = 'approved'
          )
        ) then
        continue;
      end if;

      update public.phoenix_crm_customers c
      -- 2026-11-14 (left items): validated, so nothing waits to be captured again.
      set status = 'active', validated_at = now(), validated_by_hr_id = v_actor, reopened_at = null,
          status_changed_at = now(), updated_at = now()
      where c.id = v_seated.customer_id and c.status = 'pending';
      if found then
        insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
        values (
          v_venue.seat_id, v_seated.customer_id, v_seated.place_id, 'customer_validated', v_actor,
          jsonb_build_object('why', 'shared_place_approved', 'shared_place_id', v_id, 'shared_place_name', v_venue.name),
          v_seated.is_test
        );
        v_validated := v_validated || jsonb_build_array(jsonb_build_object(
          'customer_id', v_seated.customer_id, 'customer_name', v_seated.customer_name, 'place_id', v_seated.place_id
        ));
      end if;
    end loop;

    -- 🔴 2026-12-23 (owner: "Make it automatic"): THE HOSPITAL THIS BUILDING IS, is validated with it. A rep can
    -- photograph a hospital as a building; approving it left the hospital's own row on her list under To validate.
    v_own := public.phoenix_crm_validate_building_own_customer(v_id);
    if v_own is not null then
      v_validated := v_validated || jsonb_build_array(v_own);
    end if;
  else
    update public.phoenix_crm_shared_places
    set status = 'retired', decided_at = now(), decided_by_hr_id = v_actor, decision_note = v_note,
        refusal_reason = v_reason, retired_at = now(), retired_by_hr_id = v_actor, updated_at = now()
    where id = v_id;

    -- Every customer seated in a rejected venue goes back to To validate, exactly as a rejected place
    -- of his own would send him — place retired, customer pending when he has no other active place,
    -- `reopened_at` stamped so he is first in the rep's To validate order.
    for v_seated in
      select pl.id as place_id, pl.customer_id, pl.label, pl.lat, pl.lon, pl.is_test, pl.created_by_hr_id, c.name as customer_name
      from public.phoenix_crm_places pl
      join public.phoenix_crm_customers c on c.id = pl.customer_id
      -- 2026-12-23: and the hospital this building is, validated by the building's own approval.
      where (pl.shared_place_id = v_id or (pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_id::text)) and pl.status = 'active'
      order by pl.created_at
      -- NO `for update` row lock on the cursor, by choice: each row is locked by the `update` that
      -- retires it two lines below, the whole function runs in one transaction behind an advisory
      -- `lock_timeout`, and a venue is decided by one administrator at a time. (It also keeps the
      -- migration-hygiene sweep honest — it reads `for update of pl, c` and `for update\nloop` as
      -- writes to tables called `of` and `loop`.)
    loop
      update public.phoenix_crm_places pl
      set status = 'retired', retired_at = now(), retired_by_hr_id = v_actor, updated_at = now()
      where pl.id = v_seated.place_id;
      v_places := v_places + 1;

      insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
      values (
        v_venue.seat_id, v_seated.customer_id, v_seated.place_id, 'place_retired', v_actor,
        jsonb_build_object(
          'reason', coalesce(v_note, 'This place could not be confirmed.'),
          'label', v_seated.label, 'lat', v_seated.lat, 'lon', v_seated.lon,
          'why', 'shared_place_rejected', 'shared_place_id', v_id
        ),
        v_seated.is_test
      );

      -- 🔴 2026-11-23 (Place checks, the pass to 9.5): A REVIEW STILL WAITING ON A PLACE THIS REJECTION RETIRES IS
      -- CLOSED WITH IT, in this transaction, as the building's own decision — the same decider, the same moment
      -- (now() is the building's retired_at, which phoenix_crm_restore_shared_place reads to reopen it), the same
      -- note and refusal reason. Until now it stayed 'pending' on a retired place: on Place checks with nothing
      -- left to decide, and counted in "N have waited over 72 hours" (19 Nov and 22 Nov 2026, two real reviews).
      -- Only a review of a place retired HERE is touched — the cursor is this building's active seats — and the
      -- rep is told nothing more: the building's rejection already told him, through `reopened` below.
      v_review_id := null;
      update public.phoenix_crm_validation_reviews r
      set status = 'rejected', decided_by_hr_id = v_actor, decided_at = now(), decision_note = v_note,
          refusal_reason = v_reason
      where r.place_id = v_seated.place_id and r.status = 'pending'
      returning r.id into v_review_id;
      if v_review_id is not null then
        v_reviews_closed := v_reviews_closed + 1;
        insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
        values (
          v_venue.seat_id, v_seated.customer_id, v_seated.place_id, 'validation_review_rejected', v_actor,
          jsonb_build_object(
            'review_id', v_review_id, 'note', v_note, 'refusal_reason', v_reason,
            'why', 'shared_place_rejected', 'shared_place_id', v_id
          ),
          v_seated.is_test
        );
      end if;

      if not exists (
        select 1 from public.phoenix_crm_places pl where pl.customer_id = v_seated.customer_id and pl.status = 'active'
      ) then
        update public.phoenix_crm_customers c
        set status = 'pending', validated_at = null, validated_by_hr_id = null, status_changed_at = now(), updated_at = now()
        where c.id = v_seated.customer_id and c.status = 'active';
        insert into public.phoenix_crm_list_events (seat_id, customer_id, event_type, actor_hr_id, details, is_test)
        values (
          v_venue.seat_id, v_seated.customer_id, 'customer_pending', v_actor,
          jsonb_build_object('why', 'shared_place_rejected', 'shared_place_id', v_id), v_seated.is_test
        );
      end if;

      -- 🔴 Read from the TABLE, deliberately, so it sees the reopen above — and it fires for a
      -- customer who was already pending, which the branch above never does.
      update public.phoenix_crm_customers c
      set reopened_at = now(), updated_at = now()
      where c.id = v_seated.customer_id and c.status = 'pending';

      -- Who the service tells, and about whom. The rep is the one who captured the TIMETABLE, never
      -- the person deciding: it is his photo.
      if exists (select 1 from public.phoenix_crm_customers c where c.id = v_seated.customer_id and c.status = 'pending') then
        v_reopened := v_reopened || jsonb_build_array(jsonb_build_object(
          'customer_id', v_seated.customer_id,
          'customer_name', v_seated.customer_name,
          'rep_hr_id', v_seated.created_by_hr_id,
          'is_test', v_seated.is_test
        ));
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'shared_place_id', v_id,
    'status', case when v_decision = 'approve' then 'active' else 'retired' end,
    'seat_id', v_venue.seat_id,
    'is_test', v_venue.is_test,
    'name', v_venue.name,
    'places_retired', v_places,
    'reviews_closed', v_reviews_closed,
    'validated', v_validated,
    'reopened', v_reopened,
    'refusal_reason', case when v_decision = 'reject' then v_reason else null end
  );
end;
$$;

revoke execute on function public.phoenix_crm_decide_shared_place(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_decide_shared_place(jsonb) to service_role;

create or replace function public.phoenix_crm_restore_shared_place(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := nullif(p ->> 'shared_place_id', '')::uuid;
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  -- Optional, as every admin note on this page is since 2026-10-15 ("admin comment is optional").
  v_note text := nullif(regexp_replace(trim(coalesce(p ->> 'note', '')), '\s+', ' ', 'g'), '');
  v_venue public.phoenix_crm_shared_places%rowtype;
  v_retired_at timestamptz;
  v_seated record;
  v_places integer := 0;
  v_validated jsonb := '[]'::jsonb;
  v_still_waiting jsonb := '[]'::jsonb;
  -- 2026-11-23: the reviews the rejection closed, waiting again.
  v_reviews_reopened integer := 0;
begin
  if v_id is null or v_actor is null or (v_note is not null and char_length(v_note) > 500) then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = v_id;
  if not found then
    raise exception 'phoenix_crm:shared_place_not_found';
  end if;
  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_venue.seat_id));
  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = v_id for update;

  -- Only a REJECTED venue can be taken back, and only while it is still in the state the rejection
  -- left it in — the same pair of tests `phoenix_crm_restore_validation` makes about a place.
  if v_venue.status <> 'retired' or v_venue.retired_at is null then
    raise exception 'phoenix_crm:shared_place_not_retired';
  end if;
  v_retired_at := v_venue.retired_at;

  update public.phoenix_crm_shared_places
  set status = 'active',
      decided_at = now(),
      decided_by_hr_id = v_actor,
      decision_note = v_note,
      refusal_reason = null,
      retired_at = null,
      retired_by_hr_id = null,
      updated_at = now()
  where id = v_id;

  insert into public.phoenix_crm_list_events (seat_id, event_type, actor_hr_id, details, is_test)
  values (
    v_venue.seat_id, 'shared_place_restored', v_actor,
    jsonb_build_object(
      'shared_place_id', v_id, 'shared_place_name', v_venue.name, 'note', v_note,
      'rejected_by_hr_id', v_venue.retired_by_hr_id, 'rejected_at', v_retired_at,
      'rejection_note', v_venue.decision_note, 'refusal_reason', v_venue.refusal_reason
    ),
    v_venue.is_test
  );

  -- Exactly the places that rejection retired — see the header on why this is `retired_at`.
  for v_seated in
    select pl.id as place_id, pl.customer_id, pl.label, pl.schedule_check, pl.is_test,
           c.name as customer_name, c.status as customer_status
    from public.phoenix_crm_places pl
    join public.phoenix_crm_customers c on c.id = pl.customer_id
    -- 2026-12-23: and the hospital this building is, retired with it by the same rejection.
    where (pl.shared_place_id = v_id or (pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_id::text))
      and pl.status = 'retired'
      and pl.retired_at = v_retired_at
    order by pl.created_at
  loop
    update public.phoenix_crm_places pl
    set status = 'active', retired_at = null, retired_by_hr_id = null, updated_at = now()
    where pl.id = v_seated.place_id;
    v_places := v_places + 1;

    insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
    values (
      v_venue.seat_id, v_seated.customer_id, v_seated.place_id, 'place_restored', v_actor,
      jsonb_build_object(
        'reason', v_note, 'label', v_seated.label, 'why', 'shared_place_restored',
        'shared_place_id', v_id, 'rejected_at', v_retired_at
      ),
      v_seated.is_test
    );

    -- 🔴 2026-11-23: THE REVIEW THE BUILDING'S REJECTION CLOSED WAITS AGAIN. phoenix_crm_decide_shared_place now
    -- closes a review still waiting on each seat it retires, stamped with the building's own retired_at and
    -- decider; taking the rejection back puts exactly those back to 'pending' — never a review rejected on its
    -- own, which carries its own moment — so the hold below still sees it and the customer is not validated
    -- on a photo nobody decided. The page shows it again, waiting from when it was first sent.
    update public.phoenix_crm_validation_reviews r
    set status = 'pending', decided_by_hr_id = null, decided_at = null, decision_note = null, refusal_reason = null
    where r.place_id = v_seated.place_id
      and r.status = 'rejected'
      and r.decided_at = v_retired_at
      and r.decided_by_hr_id is not distinct from v_venue.retired_by_hr_id
      and r.system_advice_at_decision is null;
    if found then
      v_reviews_reopened := v_reviews_reopened + 1;
    end if;

    -- 🔴 THE SAME THREE HOLDS APPROVING A HELD VENUE KEEPS (owner, 2026-10-14): a building with no
    -- timetable on file, a timetable read as another name or as no schedule, and a customer whose own
    -- location is waiting on a validation review all STAY pending. That rule is lifted verbatim from
    -- the approve branch, never widened — bringing the building back must not confirm a doctor the
    -- building itself cannot answer for.
    if v_seated.customer_status = 'pending' then
      -- 2026-11-14 (left items): the same two changes as the approve branch of phoenix_crm_decide_shared_place,
      -- which this rule is lifted from — a waiting review holds only while its place is active, and a seat a
      -- person already approved is not held by the timetable.
      if exists (
          select 1 from public.phoenix_crm_validation_reviews r
          where r.customer_id = v_seated.customer_id and r.status = 'pending'
            and exists (select 1 from public.phoenix_crm_places pl where pl.id = r.place_id and pl.status = 'active')
        )
        or (
          (v_venue.schedule_photo_path is null or (v_seated.schedule_check ->> 'verdict') in ('other_name', 'no_schedule'))
          and not exists (
            select 1 from public.phoenix_crm_validation_reviews r
            where r.place_id = v_seated.place_id and r.status = 'approved'
          )
        ) then
        v_still_waiting := v_still_waiting || jsonb_build_array(jsonb_build_object(
          'customer_id', v_seated.customer_id, 'customer_name', v_seated.customer_name
        ));
        continue;
      end if;

      update public.phoenix_crm_customers c
      set status = 'active', validated_at = now(), validated_by_hr_id = v_actor,
          status_changed_at = now(), updated_at = now()
      where c.id = v_seated.customer_id and c.status = 'pending';
      if found then
        insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
        values (
          v_venue.seat_id, v_seated.customer_id, v_seated.place_id, 'customer_validated', v_actor,
          jsonb_build_object('why', 'shared_place_restored', 'shared_place_id', v_id, 'shared_place_name', v_venue.name),
          v_seated.is_test
        );
        v_validated := v_validated || jsonb_build_array(jsonb_build_object(
          'customer_id', v_seated.customer_id, 'customer_name', v_seated.customer_name, 'place_id', v_seated.place_id
        ));
      end if;
    end if;
  end loop;

  -- 🔴 THE WAIT IS CLEARED FOR WHOEVER IS BACK IN USE, AND KEPT FOR WHOEVER IS NOT. `reopened_at` is
  -- what puts a customer first in his rep's To validate order; a customer this restore confirmed has
  -- nothing left to capture, so leaving the stamp on would hold him at the top of a list he is no
  -- longer on. A customer still pending keeps it, because he really is still waiting.
  update public.phoenix_crm_customers c
  set reopened_at = null, updated_at = now()
  where c.status = 'active'
    and c.reopened_at is not null
    and exists (
      select 1 from public.phoenix_crm_places pl
      where pl.customer_id = c.id and (pl.shared_place_id = v_id or (pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_id::text)) and pl.status = 'active'
    );

  return jsonb_build_object(
    'shared_place_id', v_id,
    'name', v_venue.name,
    'seat_id', v_venue.seat_id,
    'is_test', v_venue.is_test,
    'status', 'active',
    'places_restored', v_places,
    'reviews_reopened', v_reviews_reopened,
    'validated', v_validated,
    'still_waiting', v_still_waiting
  );
end;
$$;

revoke execute on function public.phoenix_crm_restore_shared_place(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_restore_shared_place(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;
