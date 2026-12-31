-- WHAT
--   An account seated in the building that IS that account is validated from the building's door photo, and is
--   never asked for a timetable:
--     * phoenix_crm_insert_place takes `own_building_id`: a place of the account's OWN, copied from the building's
--       row under its lock (the door photo, both readings, the brick), never a seat. It is the same shape the
--       building's approval has written since 23 Dec 2026 (`trusted_basis.kind = 'approved_building'`), so a
--       rejected building retires it and a take-back returns it through the code already there.
--     * phoenix_crm_validate_customer reads that building's state as it reads a seat's: still being checked, the
--       account is saved and waits.
--     * phoenix_crm_validate_building_own_customer validates that waiting account when the building is approved.
--     * phoenix_crm_restore_shared_place: a rejected building taken back brings that account back validated, timetable
--       or not; only a customer SEATED in the building is held by its timetable.
--
-- WHY
--   Owner, 25 Dec 2026 ("Do both"). A timetable lists the people who receive in a building, so a hospital's own
--   name is never on it: 49 accounts were sent back for that and 10 were waiting that morning, however many times
--   their reps photographed the board. The sign over the door is what names a hospital. Whether the sign names the
--   account is asked in the app (`buildingSignNamesCustomer`), by the judge an account's own door already has.
--
-- ROLLBACK
--   Re-run the four definitions of 20261114050048 (insert_place, validate_customer) and 20261223214024
--   (validate_building_own_customer, restore_shared_place). A place already written this way stays valid: it is an ordinary place of the
--   account's own. No table, column or index changes.
--
-- Everything outside the blocks marked 2026-12-25 is byte for byte the function production runs today
-- (md5 of prosrc read on production and staging before this was written: 3e91888e, 840e6dd3, e303d4ca, 52a1a136).

begin;

set local lock_timeout = '5s';

create or replace function public.phoenix_crm_insert_place(p_customer_id uuid, p_seat_id text, p_actor_hr_id text, p_is_test boolean, p_place jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_captured_at timestamptz;
  v_place_id uuid;
  v_source text := coalesce(p_place ->> 'point_source', 'pin');
  v_shared uuid := nullif(p_place ->> 'shared_place_id', '')::uuid;
  -- 2026-12-25: the building that IS this account (never beside a seat).
  v_own uuid := nullif(p_place ->> 'own_building_id', '')::uuid;
  v_photo text := nullif(trim(coalesce(p_place ->> 'photo_path', '')), '');
  v_venue public.phoenix_crm_shared_places%rowtype;
  v_session text := nullif(trim(coalesce(p_place ->> 'session', '')), '');
begin
  if jsonb_typeof(p_place) is distinct from 'object'
    or jsonb_typeof(p_place -> 'timings') is distinct from 'array'
    or (v_photo is null and v_own is null) then
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- 🔴 2026-12-25 (owner, "Do both"): THE BUILDING IS THE ACCOUNT ITSELF. Its door photo is this account's own
  -- photo, so nothing is photographed again and no timetable is asked. A place of its OWN, never a seat: a seat's
  -- photograph is the building's timetable. Every reading is copied from the building's row under its lock, and
  -- nothing about the place is taken from the phone but the hours and the optional name of the room.
  if v_own is not null then
    if v_shared is not null
      or not exists (select 1 from public.phoenix_crm_customers c where c.id = p_customer_id and c.list_type = 'AM') then
      raise exception 'phoenix_crm:bad_input';
    end if;
    select s.* into v_venue
    from public.phoenix_crm_shared_places s
    where s.id = v_own and s.seat_id = p_seat_id and s.is_test = p_is_test
    for update;
    if not found then
      raise exception 'phoenix_crm:shared_place_not_found';
    end if;
    if v_venue.status = 'retired' then
      raise exception 'phoenix_crm:shared_place_retired';
    end if;
    if exists (
      select 1 from public.phoenix_crm_places pl
      where pl.customer_id = p_customer_id and pl.status = 'active'
        -- Its own place here, or a seat it was given before 2026-12-25: one account is in one building once.
        and (pl.photo_path = v_venue.photo_path or pl.shared_place_id = v_own)
    ) then
      raise exception 'phoenix_crm:already_seated';
    end if;
    -- One place of its own per photo (phoenix_crm_places_photo_uidx), said in words rather than as a broken index.
    if exists (
      select 1 from public.phoenix_crm_places pl where pl.photo_path = v_venue.photo_path and pl.shared_place_id is null
    ) then
      raise exception 'phoenix_crm:photo_used';
    end if;

    insert into public.phoenix_crm_places (
      customer_id, seat_id, label, address, zone, brick_id, brick_name, brick_distance_km, brick_lookup,
      area_code, area_name, region_code, region_name, lat, lon, accuracy_meters,
      pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, photo_captured_at,
      point_source, moved_at, moved_by_hr_id, move_reason, photo_path, captured_at, device_skew_minutes,
      signboard_check, timings, created_by_hr_id, is_test, trusted_basis
    )
    values (
      p_customer_id, p_seat_id, nullif(trim(coalesce(p_place ->> 'label', '')), ''), v_venue.address, v_venue.zone,
      v_venue.brick_id, v_venue.brick_name, v_venue.brick_distance_km, v_venue.brick_lookup,
      v_venue.area_code, v_venue.area_name, v_venue.region_code, v_venue.region_name, v_venue.lat, v_venue.lon,
      v_venue.accuracy_meters, v_venue.pin_lat, v_venue.pin_lon, v_venue.pin_accuracy_meters,
      v_venue.photo_lat, v_venue.photo_lon, v_venue.photo_accuracy_meters, v_venue.photo_captured_at,
      v_venue.point_source, v_venue.moved_at, v_venue.moved_by_hr_id, v_venue.move_reason, v_venue.photo_path,
      v_venue.captured_at, v_venue.device_skew_minutes,
      case when jsonb_typeof(p_place -> 'signboard_check') = 'object' then p_place -> 'signboard_check' else v_venue.signboard_check end,
      p_place -> 'timings', upper(trim(p_actor_hr_id)), p_is_test,
      jsonb_build_object(
        'kind', 'approved_building', 'shared_place_id', v_venue.id, 'by', 'building_sign',
        'approved_by_hr_id', v_venue.decided_by_hr_id, 'approved_at', v_venue.decided_at
      )
    )
    returning id into v_place_id;

    return jsonb_build_object('place_id', v_place_id, 'captured_at', v_venue.captured_at);
  end if;
  -- A caller that names no source sent one reading, the pin, in lat/lon — exactly as before today.
  -- 'shared_place' joins the three: the point was copied from a venue this place must name.
  if v_source not in ('photo', 'pin', 'shared_place') then
    v_source := 'pin';
  end if;
  if v_source = 'shared_place' and v_shared is null then
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- A seating is AM or PM (owner, 2026-10-10); a clinic of his own carries none and is read from the
  -- customer's list. A caller that names none (a build from before this) is seated in the customer's
  -- own list, which is what its visits counted in until now, so deploy and apply never have to be
  -- simultaneous.
  if v_shared is not null and v_session is null then
    select c.list_type into v_session from public.phoenix_crm_customers c where c.id = p_customer_id and c.list_type in ('AM', 'PM');
  end if;
  if v_shared is not null and (v_session is null or v_session not in ('AM', 'PM')) then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_shared is null then
    v_session := null;
  end if;

  if v_shared is null then
    v_captured_at := public.phoenix_crm_take_photo(v_photo, p_actor_hr_id, p_seat_id, 'place', p_is_test);
  else
    -- 🔴 THE TIMETABLE IS THE BUILDING'S, PHOTOGRAPHED ONCE (owner, 2026-10-10). The venue's row is
    -- locked for the rest of this transaction, which is what makes the two checks below race-proof:
    -- two reps seating two doctors in the same building at the same second queue here.
    select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = v_shared for update;
    if not found then
      raise exception 'phoenix_crm:shared_place_not_found';
    end if;
    if v_venue.status = 'retired' then
      raise exception 'phoenix_crm:shared_place_retired';
    end if;
    -- A HELD venue is seatable (owner, 2026-10-14: "make him able to choose him even if the system is
    -- still checking"). It used to raise shared_place_held here, and nothing released a held venue by
    -- itself, so a rep who captured a building could never add a customer to it. A REJECTION still
    -- retires every place seated in it (phoenix_crm_decide_shared_place), so nothing is stranded.
    -- 🔴 ONE CUSTOMER SITS IN ONE BUILDING ONCE, and this refusal is what replaces the idempotence the
    -- photo slot used to give a seating: a reused timetable consumes no slot, so a second Save would
    -- otherwise write a second identical row instead of answering photo_used. His hours are windows in
    -- the ONE row (`timings`), so a second row was never how a doctor receives twice in a building.
    if exists (
      select 1
      from public.phoenix_crm_places pl
      where pl.customer_id = p_customer_id
        -- 2026-12-25: nor a seat beside the place of its own the same building already gave this account.
        and (
          pl.shared_place_id = v_shared
          or (pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_shared::text)
        )
        and pl.status = 'active'
    ) then
      raise exception 'phoenix_crm:already_seated';
    end if;

    if v_venue.schedule_photo_path is not null and v_photo = v_venue.schedule_photo_path then
      -- The board is already on file: no camera was opened, so there is no slot to consume and no
      -- phone clock to compare. The seating is dated NOW — when this customer was seated — and never
      -- the day the board was photographed.
      v_captured_at := now();
    else
      v_captured_at := public.phoenix_crm_take_photo(v_photo, p_actor_hr_id, p_seat_id, 'place', p_is_test);
      -- A fresh photograph of the board becomes the venue's timetable, whether it is the first one or
      -- a replacement for a board that changed. The earlier seatings keep the photo they were saved
      -- against, which is the evidence that was true of them.
      update public.phoenix_crm_shared_places
      set schedule_photo_path = v_photo,
          schedule_photo_captured_at = v_captured_at,
          schedule_photo_by_hr_id = upper(trim(p_actor_hr_id)),
          updated_at = now()
      where id = v_shared;
    end if;
  end if;

  -- Every location column here is the SERVER's own resolution of the fixed point (server/list.ts
  -- placePayload), not anything the phone typed. The two raw readings are kept beside it as evidence.
  insert into public.phoenix_crm_places (
    customer_id, seat_id, label, address, brick_id, brick_name, brick_distance_km, brick_lookup,
    area_code, area_name, region_code, region_name, zone, lat, lon, accuracy_meters,
    timings, photo_path, captured_at, device_skew_minutes, created_by_hr_id, is_test,
    pin_lat, pin_lon, pin_accuracy_meters, photo_lat, photo_lon, photo_accuracy_meters, photo_captured_at, point_source,
    shared_place_id, schedule_check, session
  )
  values (
    p_customer_id,
    p_seat_id,
    nullif(trim(coalesce(p_place ->> 'label', '')), ''),
    nullif(trim(coalesce(p_place ->> 'address', '')), ''),
    nullif(trim(coalesce(p_place ->> 'brick_id', '')), ''),
    nullif(trim(coalesce(p_place ->> 'brick_name', '')), ''),
    (p_place ->> 'brick_distance_km')::numeric,
    -- 2026-10-08. 🔴 The fallback is the UNKNOWN value, never 'matched': a caller that sends no key —
    -- an older build, a replayed body — must land on "nobody looked", which is both true of it and the
    -- safe direction. The column's CHECK rejects anything that is not one of the three.
    coalesce(nullif(trim(coalesce(p_place ->> 'brick_lookup', '')), ''), 'could_not_look'),
    nullif(trim(coalesce(p_place ->> 'area_code', '')), ''),
    nullif(trim(coalesce(p_place ->> 'area_name', '')), ''),
    nullif(trim(coalesce(p_place ->> 'region_code', '')), ''),
    nullif(trim(coalesce(p_place ->> 'region_name', '')), ''),
    nullif(trim(coalesce(p_place ->> 'zone', '')), ''),
    (p_place ->> 'lat')::double precision,
    (p_place ->> 'lon')::double precision,
    (p_place ->> 'accuracy_meters')::numeric,
    p_place -> 'timings',
    v_photo,
    v_captured_at,
    (p_place ->> 'device_skew_minutes')::integer,
    upper(trim(p_actor_hr_id)),
    p_is_test,
    -- 2026-11-14 (validation audit): a seating has NO reading of its own. The building's point is already in
    -- lat/lon above; copied into the pin as well, it read as a second reading taken at this customer's own
    -- place. Null, exactly as the Super Admin's move leaves it (phoenix_crm_seat_places_in_venue).
    case when v_source = 'shared_place' then null else coalesce((p_place ->> 'pin_lat')::double precision, (p_place ->> 'lat')::double precision) end,
    case when v_source = 'shared_place' then null else coalesce((p_place ->> 'pin_lon')::double precision, (p_place ->> 'lon')::double precision) end,
    case when v_source = 'shared_place' then null else coalesce((p_place ->> 'pin_accuracy_meters')::numeric, (p_place ->> 'accuracy_meters')::numeric) end,
    (p_place ->> 'photo_lat')::double precision,
    (p_place ->> 'photo_lon')::double precision,
    (p_place ->> 'photo_accuracy_meters')::numeric,
    nullif(p_place ->> 'photo_captured_at', '')::timestamptz,
    v_source,
    v_shared,
    case when jsonb_typeof(p_place -> 'schedule_check') = 'object' then p_place -> 'schedule_check' end,
    v_session
  )
  returning id into v_place_id;

  return jsonb_build_object('place_id', v_place_id, 'captured_at', v_captured_at);
end;
$$;

revoke execute on function public.phoenix_crm_insert_place(uuid, text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_insert_place(uuid, text, text, boolean, jsonb) to service_role;

create or replace function public.phoenix_crm_validate_customer(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_line text := nullif(trim(coalesce(p ->> 'line_code', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_mode text := coalesce(p ->> 'mode', '');
  v_first_stage text := coalesce(nullif(p ->> 'first_stage', ''), 'manager');
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '\s+', '', 'g'), '');
  -- 2026-10-03: the Google check. `hold_review` holds the place for the Super Admin; `google` is the
  -- listing a matched place stood at. Both optional: a caller that sends neither gets the old function.
  v_hold jsonb := case when jsonb_typeof(p -> 'hold_review') = 'object' then p -> 'hold_review' end;
  v_google jsonb := case when jsonb_typeof(p -> 'google') = 'object' then p -> 'google' end;
  v_review_id uuid;
  v_customer public.phoenix_crm_customers%rowtype;
  v_ref record;
  v_name text;
  v_name_key text;
  v_list_type text;
  v_grade text;
  v_place jsonb;
  v_request_id uuid;
  v_request_kind text;
  v_event text := 'customer_validated';
  -- 2026-10-14: a seating in a venue the Super Admin has not decided yet. The customer is SAVED and can be
  -- planned, sent and visited, but he is not validated, so no KPI counts him until the venue is approved.
  v_venue_held boolean := false;
  v_validate_now boolean := true;
  -- 2026-11-07 (owner): a clinic doctor listed with only one or two names is validated with all three. The
  -- app sends the full name, already judged against the signboard, and it is written in this same
  -- transaction, so a refused validation writes no name. Optional: a caller that sends none gets the old
  -- function.
  v_full_name text := nullif(regexp_replace(trim(coalesce(p ->> 'full_name', '')), '\s+', ' ', 'g'), '');
begin
  if v_seat is null or v_line is null or v_actor is null or jsonb_typeof(p -> 'place') is distinct from 'object'
    or v_first_stage not in ('manager', 'sfe') then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then
    raise exception 'phoenix_crm:bad_phone';
  end if;

  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));

  -- 🔴 READ UNDER THE SEAT'S LOCK, which phoenix_crm_decide_shared_place takes too, so an approval cannot
  -- land between this read and the insert below and leave a customer pending in an approved building.
  -- 2026-12-25: and the building that is this account itself is asked the same (`own_building_id`).
  if coalesce(nullif(p -> 'place' ->> 'shared_place_id', ''), nullif(p -> 'place' ->> 'own_building_id', '')) is not null then
    select (s.status = 'held') into v_venue_held
    from public.phoenix_crm_shared_places s
    where s.id = coalesce(nullif(p -> 'place' ->> 'shared_place_id', ''), nullif(p -> 'place' ->> 'own_building_id', ''))::uuid;
    v_venue_held := coalesce(v_venue_held, false);
  end if;
  v_validate_now := v_hold is null and not v_venue_held;

  if v_mode = 'reference' then
    select r.* into v_ref
    from public.phoenix_crm_reference_entry(v_seat, (p ->> 'reference_contact_crm_id')::bigint, v_is_test) r;
    if not found then
      raise exception 'phoenix_crm:not_on_reference_list';
    end if;
    if v_ref.state = 'validated' then
      raise exception 'phoenix_crm:already_validated';
    end if;
    -- A customer in the Archive comes back only through "Ask to bring back" — the district manager,
    -- then SFE (owner, 2026-09-29). Re-validating him was a door around that decision.
    if v_ref.state = 'dropped' then
      raise exception 'phoenix_crm:archived';
    end if;
    -- His location is already with the Super Admin: a second validation would add a second place
    -- beside the one being checked.
    -- 2026-11-14 (validation audit): only while that place is still ACTIVE. A rejected building retires the
    -- place and leaves its review pending, and this door then answered location_in_review to the very
    -- capture it had asked for.
    if v_ref.customer_id is not null and exists (
      select 1 from public.phoenix_crm_validation_reviews r
      where r.customer_id = v_ref.customer_id and r.status = 'pending'
        and exists (select 1 from public.phoenix_crm_places pl where pl.id = r.place_id and pl.status = 'active')
    ) then
      raise exception 'phoenix_crm:location_in_review';
    end if;

    if v_ref.customer_id is not null then
      perform 1 from public.phoenix_crm_customers c where c.id = v_ref.customer_id for update;

      if v_validate_now then
        update public.phoenix_crm_customers c
        set status = 'active',
            validated_at = now(),
            validated_by_hr_id = v_actor,
            -- 2026-11-14 (validation audit): validated, so nothing waits to be captured again. Left standing,
            -- the stamp of an old refusal came back with its age the next time he was sent to To validate.
            reopened_at = null,
            dropped_reason = null,
            dropped_note = null,
            status_changed_at = now(),
            phone = coalesce(v_phone, c.phone),
            updated_at = now()
        where c.id = v_ref.customer_id
        returning c.* into v_customer;
      else
        -- Held: the place is saved, the customer is not validated until the Super Admin decides.
        update public.phoenix_crm_customers c
        set phone = coalesce(v_phone, c.phone),
            updated_at = now()
        where c.id = v_ref.customer_id
        returning c.* into v_customer;
      end if;
    else
      insert into public.phoenix_crm_customers (
        seat_id, line_code, list_type, name, speciality, grade, origin, reference_contact_crm_id,
        status, validated_at, validated_by_hr_id, created_by_hr_id, is_test, phone
      )
      values (
        v_seat, v_line, v_ref.list_type, left(v_ref.name, 200), left(v_ref.speciality, 120), v_ref.grade, 'reference', v_ref.contact_crm_id,
        case when v_validate_now then 'active' else 'pending' end,
        case when v_validate_now then now() end,
        case when v_validate_now then v_actor end,
        v_actor, v_is_test, v_phone
      )
      returning * into v_customer;
    end if;

    if v_validate_now then
      with withdrawn as (
        update public.phoenix_crm_list_requests q
        set status = 'withdrawn',
            stage = null,
            decided_at = now(),
            decided_by_hr_id = v_actor,
            decision_note = 'Validated instead of dropped'
        where q.seat_id = v_seat
          and q.is_test = v_is_test
          and q.kind = 'drop'
          and q.status = 'pending'
          and (
            q.customer_id = v_customer.id
            or (q.customer_id is null and q.reference_contact_crm_id = v_ref.contact_crm_id)
          )
        returning q.id
      )
      insert into public.phoenix_crm_list_events (seat_id, customer_id, request_id, event_type, actor_hr_id, details, is_test)
      select v_seat, v_customer.id, w.id, 'request_withdrawn', v_actor, jsonb_build_object('why', 'validated'), v_is_test
      from withdrawn w;
    end if;

  elsif v_mode = 'listed' then
    -- A customer the SFE loaded from a sheet: already on the list, already graded by him, and carrying
    -- no iReports360 contact at all — so `phoenix_crm_reference_entry` can never find him and the
    -- reference branch above cannot serve him. He is validated at the door like any other.
    select c.* into v_customer
    from public.phoenix_crm_customers c
    where c.id = (p ->> 'customer_id')::uuid
      and c.seat_id = v_seat
      and c.is_test = v_is_test
    for update;
    if not found then
      raise exception 'phoenix_crm:customer_not_found';
    end if;
    if v_customer.status = 'dropped' then
      -- The Archive is frozen. He comes back through "Ask to bring back", never through a validation.
      raise exception 'phoenix_crm:archived';
    end if;
    if v_customer.status <> 'pending' then
      raise exception 'phoenix_crm:already_validated';
    end if;
    -- 2026-11-14 (validation audit): as at the reference door above, a review of a place that is no longer
    -- active holds nobody.
    if exists (
      select 1 from public.phoenix_crm_validation_reviews r
      where r.customer_id = v_customer.id and r.status = 'pending'
        and exists (select 1 from public.phoenix_crm_places pl where pl.id = r.place_id and pl.status = 'active')
    ) then
      raise exception 'phoenix_crm:location_in_review';
    end if;

    if v_validate_now then
      update public.phoenix_crm_customers c
      set status = 'active',
          validated_at = now(),
          validated_by_hr_id = v_actor,
          reopened_at = null,
          status_changed_at = now(),
          phone = coalesce(v_phone, c.phone),
          updated_at = now()
      where c.id = v_customer.id
      returning c.* into v_customer;

      with withdrawn as (
        update public.phoenix_crm_list_requests q
        set status = 'withdrawn',
            stage = null,
            decided_at = now(),
            decided_by_hr_id = v_actor,
            decision_note = 'Validated instead of dropped'
        where q.seat_id = v_seat
          and q.is_test = v_is_test
          and q.kind = 'drop'
          and q.status = 'pending'
          and q.customer_id = v_customer.id
        returning q.id
      )
      insert into public.phoenix_crm_list_events (seat_id, customer_id, request_id, event_type, actor_hr_id, details, is_test)
      select v_seat, v_customer.id, w.id, 'request_withdrawn', v_actor, jsonb_build_object('why', 'validated'), v_is_test
      from withdrawn w;
    else
      update public.phoenix_crm_customers c
      set phone = coalesce(v_phone, c.phone),
          updated_at = now()
      where c.id = v_customer.id
      returning c.* into v_customer;
    end if;

  elsif v_mode in ('new', 'outside') then
    v_name := nullif(regexp_replace(trim(coalesce(p ->> 'name', '')), '\s+', ' ', 'g'), '');
    v_list_type := coalesce(p ->> 'list_type', '');
    v_grade := nullif(p ->> 'proposed_grade', '');
    if v_name is null or v_list_type not in ('AM', 'PM')
      or (v_mode = 'new' and coalesce(v_grade, '') not in ('A', 'B', 'C'))
      or (v_grade is not null and v_grade not in ('A', 'B', 'C')) then
      raise exception 'phoenix_crm:bad_input';
    end if;
    -- 2026-10-12: the DOOR folds the name, exactly as the bulk loader has since 2026-10-05 (owner:
    -- "ONE CUSTOMER, ONE NAME KEY — THE LOADER FOLDS THE NAME, IT DOES NOT lower() IT"). That rule was
    -- written about the loader and the door was simply not in the change, so lower() kept letting a
    -- second row for the same doctor through: 7 live groups and 9 rows in production on 2026-10-12,
    -- every one of them an honorific ("د.محمود سعد" beside "محمود سعد") or an alef/yeh spelling
    -- ("أشرف إدوارد" beside "اشرف ادوارد"). phoenix_crm_fold_name is the one authority on the key.
    --
    -- Three fences, all the owner's: it only ever SKIPS — nothing is merged, nothing is deleted, and
    -- there is NO unique index, because 55 live duplicate groups could not satisfy one; the scope stays
    -- the SEAT and the list (594 of 624 production pairs straddle two lines and are correct); and the
    -- key is never identityNameKey, which collapses محمود onto محمد.
    --
    -- An empty fold is NOT a key. The function returns '' for a name that folds away to nothing, and
    -- comparing '' would collide every such row onto one customer, so an empty key skips the check —
    -- the same reading the loader takes.
    v_name_key := public.phoenix_crm_fold_name(v_name);
    if not coalesce((p ->> 'allow_same_name')::boolean, false) and v_name_key <> '' and exists (
      select 1
      from public.phoenix_crm_customers c
      where c.seat_id = v_seat
        and c.is_test = v_is_test
        and c.status in ('active', 'pending', 'outside')
        and c.list_type = v_list_type
        and public.phoenix_crm_fold_name(c.name) = v_name_key
    ) then
      raise exception 'phoenix_crm:same_name';
    end if;

    insert into public.phoenix_crm_customers (
      seat_id, line_code, list_type, name, speciality, grade, origin, status, validated_at,
      validated_by_hr_id, created_by_hr_id, is_test, phone
    )
    values (
      v_seat, v_line, v_list_type, v_name, nullif(trim(coalesce(p ->> 'speciality', '')), ''), null, 'new', 'outside', null,
      null, v_actor, v_is_test, v_phone
    )
    returning * into v_customer;
    v_event := 'customer_met_outside';

    -- 2026-11-11 (sweep): an OUTSIDE customer with a grade is filed for approval too. The owner's rule is
    -- that a customer met outside the list is approved by the district manager and then SFE, but only
    -- `new` filed the request, so 159 outside customers and their visits waited with nobody asked. The
    -- rep's form now asks the grade on the outside entry as well; without one (an older phone) nothing
    -- changes and the customer waits as before.
    if v_mode = 'new' or v_grade is not null then
      insert into public.phoenix_crm_list_requests (
        seat_id, line_code, kind, customer_id, list_type, customer_name, current_grade, proposed_grade,
        requested_by_hr_id, is_test, stage
      )
      values (v_seat, v_line, 'add', v_customer.id, v_list_type, v_name, null, v_grade, v_actor, v_is_test, v_first_stage)
      returning id into v_request_id;
      v_request_kind := 'add';
    end if;

  -- The `restore` mode was retired on 2026-10-02: it inserted an ACTIVE place onto a customer sitting in
  -- the Archive, with no status check and outside the five-clinic cap. `listed` above is the shape it
  -- should always have had — a customer on the list, by id, `pending` only.
  else
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- 2026-11-07: the three names the rep wrote at the door become the customer's name, through the rep's own
  -- rename (the name key, the contact's name row and the history move exactly as when he saves a name), and a
  -- full name the Super Admin was holding for him is settled by it. Only a listed customer: a new or outside
  -- customer already carries the name he typed.
  if v_full_name is not null and v_mode in ('reference', 'listed')
    and v_full_name is distinct from v_customer.name then
    perform public.phoenix_crm_rename_customer(jsonb_build_object(
      'seat_id', v_seat,
      'actor_hr_id', v_actor,
      'is_test', v_is_test,
      'customer_id', v_customer.id,
      'name', v_full_name,
      'speciality', v_customer.speciality,
      'allow_same_name', true
    ));
  end if;
  if v_full_name is not null and v_mode in ('reference', 'listed') then
    update public.phoenix_crm_customers c
    set full_name_held = null,
        full_name_held_at = null,
        full_name_held_by_hr_id = null,
        full_name_held_score = null,
        full_name_held_board = null,
        updated_at = now()
    where c.id = v_customer.id
      and c.full_name_held is not null;
    select c.* into v_customer from public.phoenix_crm_customers c where c.id = v_customer.id;
  end if;

  -- 2026-10-12: the five-place cap, which this path never had. phoenix_crm_add_place checks it and
  -- then calls phoenix_crm_insert_place; this function called insert_place DIRECTLY, so validating a
  -- listed customer who already holds five clinics added a sixth. Nothing pinned its absence, and the
  -- comment on the retired `restore` mode above has said "outside the five-clinic cap" since
  -- 2026-10-02 about exactly this shape. Production on 2026-10-12 holds no customer at or over the cap
  -- (the most on one is 2), so this is prevention, not a repair. Verbatim from add_place, including the
  -- error name, which src/lib/phoenix-crm/server/db.ts already answers 409 "A customer can have at
  -- most five places." for — a new error code would have reached the rep as an unexplained failure.
  if (select count(*) from public.phoenix_crm_places pl where pl.customer_id = v_customer.id and pl.status = 'active') >= 5 then
    raise exception 'phoenix_crm:too_many_places';
  end if;

  v_place := public.phoenix_crm_insert_place(v_customer.id, v_seat, v_actor, v_is_test, p -> 'place');

  if v_hold is not null and v_event = 'customer_validated' then
    v_event := 'validation_held';
  end if;
  -- A seating in a venue still waiting for the Super Admin leaves the customer pending, and the event says
  -- so — never 'customer_validated' for a customer no KPI counts.
  if v_venue_held and v_hold is null and v_customer.status = 'pending' and v_event = 'customer_validated' then
    v_event := 'customer_pending';
  end if;

  insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
  values (
    v_seat, v_customer.id, (v_place ->> 'place_id')::uuid, v_event, v_actor,
    jsonb_build_object('mode', v_mode, 'reference_contact_crm_id', v_customer.reference_contact_crm_id)
      || case when v_event = 'customer_pending' then jsonb_build_object('why', 'venue_held', 'shared_place_id', coalesce(nullif(p -> 'place' ->> 'shared_place_id', ''), p -> 'place' ->> 'own_building_id')) else '{}'::jsonb end
      || case when v_google is not null then jsonb_build_object('google', v_google) else '{}'::jsonb end,
    v_is_test
  );

  if v_hold is not null then
    insert into public.phoenix_crm_validation_reviews (seat_id, customer_id, place_id, is_test, kind, google, created_by_hr_id)
    values (v_seat, v_customer.id, (v_place ->> 'place_id')::uuid, v_is_test, 'validation', v_hold, v_actor)
    returning id into v_review_id;
    -- An outside customer's own event names his arrival; the hold gets its line beside it.
    if v_event <> 'validation_held' then
      insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
      values (v_seat, v_customer.id, (v_place ->> 'place_id')::uuid, 'validation_held', v_actor, jsonb_build_object('mode', v_mode), v_is_test);
    end if;
  end if;

  if v_request_id is not null then
    insert into public.phoenix_crm_list_events (seat_id, customer_id, request_id, event_type, actor_hr_id, details, is_test)
    values (
      v_seat, v_customer.id, v_request_id, 'request_created', v_actor,
      jsonb_build_object('kind', v_request_kind, 'proposed_grade', v_grade, 'stage', v_first_stage), v_is_test
    );
  end if;

  return jsonb_build_object(
    'customer_id', v_customer.id,
    'customer_name', v_customer.name,
    'list_type', v_customer.list_type,
    'status', v_customer.status,
    'place_id', v_place ->> 'place_id',
    'captured_at', v_place ->> 'captured_at',
    'restored', false,
    'grade_request_id', v_request_id,
    'request_id', v_request_id,
    'request_kind', v_request_kind,
    'phone', v_customer.phone,
    'held', v_hold is not null,
    'review_id', v_review_id
  );
end;
$$;

revoke execute on function public.phoenix_crm_validate_customer(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_validate_customer(jsonb) to service_role;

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
  v_waiting uuid;
begin
  -- The caller holds the seat's lock and the building's row.
  select s.* into v_venue from public.phoenix_crm_shared_places s where s.id = p_shared_place_id;
  if not found or v_venue.status <> 'active' or v_venue.decided_at is null or v_venue.decided_by_hr_id is null
    or v_venue.photo_path is null then
    return null;
  end if;

  -- 2026-12-25: the account a rep already put in this building from its own door photo, while the building was
  -- still being checked, waits for this approval and nothing else. Credited to that rep, dated with the approval.
  select pl.id, pl.customer_id into v_place_id, v_waiting
  from public.phoenix_crm_places pl
  join public.phoenix_crm_customers c on c.id = pl.customer_id
  where pl.trusted_basis ->> 'kind' = 'approved_building' and pl.trusted_basis ->> 'shared_place_id' = v_venue.id::text
    and pl.status = 'active' and pl.is_test = v_venue.is_test and c.status = 'pending'
  order by pl.created_at
  limit 1;
  if v_waiting is not null then
    if exists (
      select 1 from public.phoenix_crm_validation_reviews r
      where r.customer_id = v_waiting and r.status = 'pending'
        and exists (select 1 from public.phoenix_crm_places pl where pl.id = r.place_id and pl.status = 'active')
    ) then
      return null;
    end if;
    update public.phoenix_crm_customers c
    set status = 'active', validated_at = v_venue.decided_at,
        validated_by_hr_id = (select pl.created_by_hr_id from public.phoenix_crm_places pl where pl.id = v_place_id),
        reopened_at = null, status_changed_at = v_venue.decided_at, updated_at = now()
    where c.id = v_waiting and c.status = 'pending'
    returning c.* into v_customer;
    -- The place was written before anybody had approved the building: it says who did now.
    update public.phoenix_crm_places pl
    set trusted_basis = pl.trusted_basis || jsonb_build_object('approved_by_hr_id', v_venue.decided_by_hr_id, 'approved_at', v_venue.decided_at)
    where pl.id = v_place_id;
    insert into public.phoenix_crm_list_events (seat_id, customer_id, place_id, event_type, actor_hr_id, details, is_test)
    values (
      v_venue.seat_id, v_waiting, v_place_id, 'customer_validated', v_venue.decided_by_hr_id,
      jsonb_build_object('why', 'shared_place_approved', 'shared_place_id', v_venue.id, 'shared_place_name', v_venue.name),
      v_venue.is_test
    );
    return jsonb_build_object(
      'customer_id', v_waiting, 'customer_name', v_customer.name, 'place_id', v_place_id, 'own_building', true
    );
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
    select pl.id as place_id, pl.customer_id, pl.label, pl.schedule_check, pl.is_test, pl.shared_place_id as seated_in,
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
          -- 2026-12-25: a timetable holds a SEAT. The account this building is has a place of its own, whose
          -- photograph is the door, so it comes back with the building.
          v_seated.seated_in is not null
          and (v_venue.schedule_photo_path is null or (v_seated.schedule_check ->> 'verdict') in ('other_name', 'no_schedule'))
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
