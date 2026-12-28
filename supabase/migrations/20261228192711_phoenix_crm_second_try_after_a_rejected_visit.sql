-- WHAT: a visit rejected as too far away no longer uses up that customer for the day, so the rep can log him
--       again the same day from the right place (owner, 28 Dec 2026: "Allow second try").
--       phoenix_crm_visits.far_refused marks a rejected visit; "one visit a customer a day" holds among the
--       visits that are not rejected; the rejected one stays on record beside the real one.
-- WHY:  a rejected visit was a row like any other, so the save answered already_visited and the form closed the
--       customer, even for a rep standing at the clinic's own door an hour later.
-- NOTE: the functions below are the live bodies with only the lines about far_refused changed. The history
--       import has one line to change and no caller since 7 Nov 2026, so its live body is patched in place.
-- ROLLBACK: re-create the five functions from the files they came from, drop trigger
--       phoenix_crm_far_hold_marks_visit, put the unique constraint phoenix_crm_visits_one_a_day back (only while
--       no customer has two rows on one day), then drop the column.

alter table public.phoenix_crm_visits add column if not exists far_refused boolean not null default false;
comment on column public.phoenix_crm_visits.far_refused is
  'The visit was rejected as submitted away from the customer''s place (its phoenix_crm_far_visit_holds row is not approved). It counts in nothing and does not use up the day.';

update public.phoenix_crm_visits v
set far_refused = true
from public.phoenix_crm_far_visit_holds h
where h.visit_id = v.id and h.status <> 'approved' and not v.far_refused;

create unique index phoenix_crm_visits_one_a_day_kept
  on public.phoenix_crm_visits (seat_id, customer_id, visit_date, is_test) where not far_refused;
alter table public.phoenix_crm_visits drop constraint phoenix_crm_visits_one_a_day;
alter index public.phoenix_crm_visits_one_a_day_kept rename to phoenix_crm_visits_one_a_day;

-- A visit already saved can be held later (a visit logged before the customer had a place), so the mark follows the hold.
create or replace function public.phoenix_crm_far_hold_marks_visit()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'DELETE' then
    update public.phoenix_crm_visits v set far_refused = false where v.id = old.visit_id and v.far_refused;
    return old;
  end if;
  update public.phoenix_crm_visits v
  set far_refused = (new.status <> 'approved')
  where v.id = new.visit_id and v.far_refused is distinct from (new.status <> 'approved');
  return new;
end;
$function$;
revoke execute on function public.phoenix_crm_far_hold_marks_visit() from public, anon, authenticated;
grant execute on function public.phoenix_crm_far_hold_marks_visit() to service_role;

drop trigger if exists phoenix_crm_far_hold_marks_visit on public.phoenix_crm_far_visit_holds;
create trigger phoenix_crm_far_hold_marks_visit
  after insert or delete or update of status on public.phoenix_crm_far_visit_holds
  for each row execute function public.phoenix_crm_far_hold_marks_visit();

-- ── The rep's save ──
create or replace function public.phoenix_crm_save_visit(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_line text := nullif(trim(coalesce(p ->> 'line_code', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_customer_id uuid := nullif(p ->> 'customer_id', '')::uuid;
  v_kind text := coalesce(p ->> 'kind', '');
  v_rep text := upper(nullif(trim(coalesce(p ->> 'rep_hr_id', '')), ''));
  v_manager text := upper(nullif(trim(coalesce(p ->> 'manager_hr_id', '')), ''));
  v_senior text := upper(nullif(trim(coalesce(p ->> 'senior_hr_id', '')), ''));
  -- The line's product manager who came along (owner, 2026-10-02). WHETHER he is one of the line's is
  -- settled by the caller before it gets here: he holds no seat in the organogram, so there is nothing
  -- in this database to check him against (src/lib/phoenix-crm/server/visits.ts loadLineProductManagers).
  v_product_manager text := upper(nullif(trim(coalesce(p ->> 'product_manager_hr_id', '')), ''));
  -- Optional since 2026-09-29: the one-tap Log visit sends none, and the server's clock dates it.
  v_photo text := nullif(trim(coalesce(p ->> 'photo_path', '')), '');
  v_reuse boolean := coalesce((p ->> 'reuse_place_photo')::boolean, false);
  v_place_id uuid := nullif(p ->> 'place_id', '')::uuid;
  v_list_type text;
  v_flag text := coalesce(p ->> 'location_flag', '');
  v_comment text := nullif(trim(coalesce(p ->> 'comment', '')), '');
  v_pharmacy text := nullif(trim(coalesce(p ->> 'pharmacy_name', '')), '');
  v_availability jsonb := coalesce(p -> 'product_availability', '{}'::jsonb);
  -- E2: what he handed over. Narrowed to the line's own products by the caller, exactly as
  -- product_availability is; here it only has to be a bag and not too big a one.
  v_samples jsonb := coalesce(p -> 'samples_given', '{}'::jsonb);
  -- D3: digits only, so a phone sending "abc" lands as null rather than raising. `::integer` on a
  -- free-text value would abort the whole save, and no rep loses a visit over a stopwatch.
  v_form_open integer := least(
    coalesce(nullif(regexp_replace(coalesce(p ->> 'form_open_seconds', ''), '[^0-9]', '', 'g'), '')::bigint, 0),
    7200
  )::integer;
  v_dwell integer;
  v_voice text := nullif(trim(coalesce(p ->> 'voice_note_path', '')), '');
  v_voice_seconds integer := nullif(p ->> 'voice_note_seconds', '')::integer;
  v_voice_bytes integer := nullif(p ->> 'voice_note_bytes', '')::integer;
  -- The rep's "why I went", and where his approval starts when he went off plan.
  v_clarification text := nullif(regexp_replace(trim(coalesce(p ->> 'unplanned_reason', '')), '\s+', ' ', 'g'), '');
  -- E3: the outcome. Read here and validated below rather than trusted, because the ONLY thing the
  -- caller is allowed to do with a value it does not recognise is drop it.
  v_next_step text := nullif(btrim(p ->> 'next_step'), '');
  v_next_step_on date := nullif(p ->> 'next_step_on', '')::date;
  v_objection text := nullif(btrim(p ->> 'objection'), '');
  v_objection_note text := nullif(regexp_replace(trim(coalesce(p ->> 'objection_note', '')), '\s+', ' ', 'g'), '');
  v_first_stage text := coalesce(p ->> 'unplanned_first_status', 'manager_pending');
  v_reviewer text := upper(nullif(trim(coalesce(p ->> 'reviewer_hr_id', '')), ''));
  v_on_sent_plan boolean;
  v_unplanned_kind text;
  v_products text[];
  v_existing public.phoenix_crm_visits%rowtype;
  v_customer public.phoenix_crm_customers%rowtype;
  v_captured_at timestamptz;
  v_date date;
  -- A1: the offline path. `offline_captured_at` is derived IN TYPESCRIPT by
  -- src/lib/phoenix-crm/offline-clock.ts from a server-minted anchor plus elapsed MONOTONIC time,
  -- and passed in by saveVisit. 🔴 It is NEVER copied from the request body — the phone sends a
  -- duration and an anchor id, never a timestamp. The two bounds below are a second fence here.
  v_offline_at timestamptz := nullif(p ->> 'offline_captured_at', '')::timestamptz;
  v_anchor_id uuid := nullif(p ->> 'time_anchor_id', '')::uuid;
  v_offline_seconds integer;
  v_source text := 'server';
  -- The pharmacies NAMED on this visit are visits to those pharmacies too (owner, 2026-10-03). WHICH
  -- pharmacy on his list each name is was decided by the caller (pharmacy-call-rules.ts
  -- splitNamedPharmacies, then linkNamedPharmacy for each name, where both are tested); here each is
  -- only checked to be his, and filed. ONE BOX CAN NAME TWO PHARMACIES ("صيدليه التهامي، صيدليه الرحمه",
  -- 2026-10-03): the caller sends one entry per name in `linked_pharmacies`. A caller from before this
  -- sends one match as linked_pharmacy_id / linked_pharmacy_new — read below as a list of one, named
  -- with the whole box, exactly as 20261003175653 filed it.
  v_links jsonb;
  v_entry jsonb;
  v_entry_name text;
  v_entry_id uuid;
  v_entry_new boolean;
  v_link public.phoenix_crm_customers%rowtype;
  v_link_visit uuid;
  v_link_created boolean;
  v_filed jsonb := '[]'::jsonb;
  v_is_pharmacy boolean;
begin
  if v_id is null or v_seat is null or v_line is null or v_actor is null or v_customer_id is null
    or v_kind not in ('single', 'double', 'product_manager', 'chain')
    or v_flag not in ('ok', 'far', 'weak_gps', 'no_place')
    or v_first_stage not in ('manager_pending', 'sfe_pending')
    or (v_pharmacy is not null and char_length(v_pharmacy) > 120)
    or (v_reuse and v_photo is null) then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if jsonb_typeof(v_availability) <> 'object' then
    v_availability := '{}'::jsonb;
  end if;
  -- E2: dropped, never raised. A bag of junk keys costs the rep nothing; the column's own CHECK
  -- would otherwise refuse the whole visit over a field that is not the visit.
  if jsonb_typeof(v_samples) <> 'object' or (select count(*) from jsonb_object_keys(v_samples)) > 20 then
    v_samples := '{}'::jsonb;
  end if;

  -- E3: an unknown value is DROPPED, never raised. The dependants go with their parent, so the row
  -- can never say "by 30 Sept" under "Nothing to follow".
  if v_next_step is not null and v_next_step not in ('follow_up', 'send_data', 'arrange_double', 'invite_event', 'pharmacy_stock', 'none') then
    v_next_step := null;
  end if;
  if v_next_step is null or v_next_step = 'none' then
    v_next_step_on := null;
  end if;
  if v_objection is not null and v_objection not in ('price', 'efficacy', 'safety', 'competitor', 'formulary', 'no_time', 'none') then
    v_objection := null;
  end if;
  if v_objection is null or v_objection = 'none' then
    v_objection_note := null;
  else
    v_objection_note := left(v_objection_note, 300);
  end if;
  -- A product manager rides in his OWN slot and in no other: never as the manager, which is the
  -- district manager and is what every board counts `double_visits` from, and never on a kind that did
  -- not ask for him. 2026-10-27 (owner: "Everything is applicable"): a CHAIN is the rep, a manager and
  -- AT LEAST one more — the manager above him, a product-side person, or both. Everyone past the three
  -- fixed places is in phoenix_crm_visit_companions, written right after the visit below.
  if not (
    (v_kind = 'single' and v_senior is null and ((v_rep is null) <> (v_manager is null)))
    or (v_kind = 'double' and v_rep is not null and v_manager is not null and v_senior is null)
    or (v_kind = 'chain' and v_rep is not null and v_manager is not null and (v_senior is not null or v_product_manager is not null))
    or (v_kind = 'product_manager' and v_rep is not null and v_manager is null and v_senior is null and v_product_manager is not null)
  ) or (v_kind not in ('product_manager', 'chain') and v_product_manager is not null)
    or (v_product_manager is not null and v_product_manager = coalesce(v_rep, '')) then
    raise exception 'phoenix_crm:bad_participants';
  end if;

  select array_agg(trim(e.value) order by e.ordinality)
  into v_products
  from jsonb_array_elements_text(coalesce(p -> 'products', '[]'::jsonb)) with ordinality as e (value, ordinality)
  where nullif(trim(e.value), '') is not null;
  if v_products is null or cardinality(v_products) > 12 then
    raise exception 'phoenix_crm:bad_input';
  end if;

  select v.* into v_existing from public.phoenix_crm_visits v where v.id = v_id;
  if not found then
    perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));
    -- A retry racing its own first attempt waits on the lock, then finds it here.
    select v.* into v_existing from public.phoenix_crm_visits v where v.id = v_id;
  end if;
  if found then
    if v_existing.seat_id <> v_seat or v_existing.entered_by_hr_id <> v_actor then
      raise exception 'phoenix_crm:id_conflict';
    end if;
    return jsonb_build_object(
      'id', v_existing.id,
      'visit_date', v_existing.visit_date,
      'captured_at', v_existing.captured_at,
      'customer_id', v_existing.customer_id,
      'is_unplanned', v_existing.is_unplanned,
      'unplanned_kind', v_existing.unplanned_kind,
      'duplicate', true
    );
  end if;

  select c.* into v_customer
  from public.phoenix_crm_customers c
  where c.id = v_customer_id
    and c.seat_id = v_seat
    and c.is_test = v_is_test;
  if not found then
    raise exception 'phoenix_crm:customer_not_found';
  end if;
  -- A pending customer (carried over, not validated yet) and one met outside the list (validated at
  -- the door, waiting to be admitted) are both real, visitable customers. Only a customer in the
  -- Archive is refused here — "This customer has left the list."
  if v_customer.status not in ('active', 'pending', 'outside') then
    raise exception 'phoenix_crm:customer_dropped';
  end if;
  v_is_pharmacy := v_customer.list_type = 'Pharmacy';
  -- A pharmacy's own visit is named after the pharmacy (owner, 2026-10-03), so the day's Pharmacies
  -- figure — distinct pharmacy names — counts it, and counts it ONCE beside a doctor's visit that named
  -- the same pharmacy. A name the phone sent for it is not used: the pharmacy is the customer.
  if v_is_pharmacy then
    v_pharmacy := left(v_customer.name, 120);
  end if;
  if v_place_id is not null and not exists (
    select 1 from public.phoenix_crm_places pl where pl.id = v_place_id and pl.customer_id = v_customer.id
  ) then
    raise exception 'phoenix_crm:place_changed';
  end if;

  -- WHICH LIST THE VISIT COUNTS IN (owner, 2026-10-10). A visit at a place seated in a polyclinic or
  -- centre counts in that SEATING's session, AM or PM; every other visit counts in the customer's list.
  -- The visit's list_type is what every board reads, so AM and PM KPIs follow the session he planned.
  v_list_type := coalesce(
    (select pl.session from public.phoenix_crm_places pl where pl.id = v_place_id and pl.customer_id = v_customer.id),
    v_customer.list_type
  );

  if v_photo is null then
    -- THE ONE-TAP VISIT (owner, 2026-09-29): no photo, and the server's own clock dates it at the
    -- moment it arrives. The phone never states a time.
    v_captured_at := now();
    v_source := 'server';
  elsif v_reuse then
    select pl.captured_at into v_captured_at
    from public.phoenix_crm_places pl
    where pl.photo_path = v_photo
      and pl.customer_id = v_customer.id
      and pl.created_by_hr_id = v_actor
      and pl.is_test = v_is_test
      and pl.created_at > now() - interval '30 minutes';
    if not found then
      raise exception 'phoenix_crm:photo_not_issued';
    end if;
    if exists (select 1 from public.phoenix_crm_visits v where v.photo_path = v_photo) then
      raise exception 'phoenix_crm:photo_used';
    end if;
    v_source := 'slot';
  else
    v_captured_at := public.phoenix_crm_take_photo(v_photo, v_actor, v_seat, 'visit', v_is_test);
    v_source := 'slot';
  end if;

  -- 🔴 A PHOTO SLOT CANNOT REACH BACK PAST 02:00 INTO YESTERDAY'S VISIT DAY (2026-10-02).
  --
  -- A visit slot lives two hours (phoenix_crm_take_photo) and a reused place photo adds its own
  -- thirty-minute window on top of that, so a save arriving at 02:30 can carry an issue time of
  -- 01:00 — and THE VISIT DAY ENDS AT 02:00 (owner, 2026-09-29), so the row would be filed, counted
  -- and read as YESTERDAY's: a day whose plan is closed and whose figures have been read. A slot
  -- proves WHEN THE PHOTO WAS TAKEN. It was never evidence of which day the work belongs to, and the
  -- one-a-day key, the planned-or-not verdict and every report follow visit_date.
  --
  -- The offline anchor is the ONE path allowed to reach back, and it earns it twice over: the server
  -- brackets the claim at BOTH ends with its own two readings, and only the app can make the claim at
  -- all (src/lib/phoenix-crm/server/capture-client.ts).
  --
  -- Silently, never as a refusal (Golden Rule #1): the visit is real, so it is dated at arrival. The
  -- row then reads capture_source 'server' beside a photo_path, which is how the board can see that
  -- the slot's own time was not used — and dwell_seconds stays null rather than a made-up zero.
  if v_source = 'slot'
     and ((v_captured_at - interval '2 hours') at time zone 'Africa/Cairo')::date
       < ((now() - interval '2 hours') at time zone 'Africa/Cairo')::date then
    v_captured_at := now();
    v_source := 'server';
  end if;

  -- A1 · THE OFFLINE CAPTURE TIME. Two fences, both one-sided in the safe direction: never later than
  -- now(), never older than a day. Outside them the value is DROPPED and the visit is dated at arrival
  -- — never refused, and never explained to the rep.
  if v_offline_at is not null
     and v_offline_at <= now()
     and v_offline_at > now() - interval '1 day' then
    v_offline_seconds := greatest(floor(extract(epoch from (now() - v_offline_at)))::bigint, 0)::integer;
    v_captured_at := v_offline_at;
    v_source := 'offline_anchor';
  end if;

  -- THE VISIT DAY ENDS AT 02:00 (owner, 2026-09-29): "the visits of today are entered today, maximum
  -- 2 AM". A visit logged at 01:30 on Tuesday is Monday's; one at 02:00 is Tuesday's. The same
  -- arithmetic is src/lib/phoenix-crm/calendar.ts cairoBusinessDay, pinned by a test on both sides.
  v_date := ((v_captured_at - interval '2 hours') at time zone 'Africa/Cairo')::date;

  -- D3: how long the door photo has been in hand. Meaningful only when a photo slot dated the visit
  -- and the save followed the shutter by seconds — so NULL for the one-tap visit and for an offline
  -- one, never a number made up for them.
  v_dwell := case
    when v_source <> 'slot' then null
    else least(greatest(floor(extract(epoch from (now() - v_captured_at)))::bigint, 0), 7200)::integer
  end;

  if exists (
    select 1
    from public.phoenix_crm_visits v
    where v.seat_id = v_seat
      and v.customer_id = v_customer.id
      and v.visit_date = v_date
      and v.is_test = v_is_test
      -- A visit rejected as too far away is no visit, so it never uses up the day (owner, 28 Dec 2026).
      and not v.far_refused
  ) then
    raise exception 'phoenix_crm:already_visited';
  end if;

  -- WAS HE PLANNED? The plan's status AS OF this visit's server-issued captured_at — the latest event
  -- wins, the shape phoenix_crm_report_plan_vs_actual's own sent_days uses. A draft or returned plan
  -- is the rep's to edit and is never authority. A manager's own single visit (no rep on it) was never
  -- on anybody's plan and belongs to nobody's call rate, so it is never raised for approval.
  --
  -- STILL PLANNED (owner, 2026-10-02). A week a reviewer returned for ONE day is still authority on
  -- every OTHER day: only the returned day waits for the rep to send the week again. That return is the
  -- latest event — to 'returned', with `returned_day` in its details (phoenix_crm_plan_transition) — and
  -- it counts for the days it left as sent until an edit request is acknowledged AFTER it: that
  -- acknowledgement opens the whole week to the rep (plan-rules.ts `standingReturnedDay`), and a day he
  -- can change is never authority. A week returned whole carries no day, and stays no authority at all.
  -- plan-rules.ts `planDayStatus` is this rule for every screen that asks.
  v_on_sent_plan := v_is_pharmacy or v_rep is null or exists (
    select 1
    from public.phoenix_crm_plans pl
    join public.phoenix_crm_plan_items i on i.plan_id = pl.id
    where pl.seat_id = v_seat
      and pl.is_test = v_is_test
      and i.plan_date = v_date
      and i.customer_id = v_customer.id
      and (
        select e.to_status
        from public.phoenix_crm_plan_events e
        where e.plan_id = pl.id
          and e.to_status is not null
          and e.created_at <= v_captured_at
        order by e.created_at desc, e.id desc
        limit 1
      ) in ('submitted', 'approved')
  ) or exists (
    select 1
    from public.phoenix_crm_plans pl
    join public.phoenix_crm_plan_items i on i.plan_id = pl.id
    where pl.seat_id = v_seat
      and pl.is_test = v_is_test
      and i.plan_date = v_date
      and i.customer_id = v_customer.id
      and v_date <> (
        select case
          when e.to_status = 'returned'
            and not exists (
              select 1
              from public.phoenix_crm_plan_edit_requests r
              where r.plan_id = pl.id
                and r.hr_acknowledged_at > e.created_at
                and r.hr_acknowledged_at <= v_captured_at
            )
          then nullif(e.details ->> 'returned_day', '')::date
        end
        from public.phoenix_crm_plan_events e
        where e.plan_id = pl.id
          and e.to_status is not null
          and e.created_at <= v_captured_at
        order by e.created_at desc, e.id desc
        limit 1
      )
  );

  -- Out of list: a customer the rep met and validated at the door. The district manager and SFE
  -- approve the CUSTOMER, not this visit, so no reason is asked and no approval row is raised; the
  -- visit counts once he is admitted, because every report joins his validated_at.
  --
  -- 🔴 A PHARMACY IS NEVER OUT OF PLAN, NEVER OUT OF LIST AND NEVER APPROVED (owner, 2026-10-02: "no
  -- approval for an unplanned pharmacy visit"; 2026-10-03: "Pharmacy don't need a validation. It is
  -- visit is logged normally."). Until 2026-10-03 this block filed EVERY pharmacy visit out_of_plan —
  -- a reason, then the manager and SFE — because a pharmacy is never on a plan; not one rep ever saved
  -- one. It is filed as planned whatever its status, and counts the moment it is saved.
  if v_is_pharmacy then
    v_on_sent_plan := true;
    v_unplanned_kind := null;
  elsif v_customer.status = 'outside' then
    v_on_sent_plan := false;
    v_unplanned_kind := 'out_of_list';
  elsif not v_on_sent_plan then
    v_unplanned_kind := 'out_of_plan';
    -- OPTIONAL (owner, 2026-10-29): a blank reason is null and the visit is still raised below for its
    -- approval; only a reason over the ceiling is refused.
    if v_clarification is not null and char_length(v_clarification) > 500 then
      raise exception 'phoenix_crm:clarification_required';
    end if;
  end if;

  -- The voice note, when there is one. It happens AFTER v_date is settled, so nothing it does can
  -- reach the date; phoenix_crm_take_voice returns VOID, so there is no value here to date it with.
  if v_voice is not null then
    perform public.phoenix_crm_take_voice(v_voice, v_actor, v_seat, v_is_test);
  end if;

  insert into public.phoenix_crm_visits (
    id, seat_id, line_code, customer_id, list_type, visit_date, captured_at, kind, rep_hr_id, manager_hr_id,
    senior_hr_id, product_manager_hr_id, entered_by_hr_id, products, comment, pharmacy_name, product_availability, photo_path, lat, lon,
    accuracy_meters, place_id, distance_meters, location_flag, device_skew_minutes, is_test,
    voice_note_path, voice_note_seconds, voice_note_bytes, is_unplanned, unplanned_kind,
    next_step, next_step_on, objection, objection_note,
    samples_given,
    dwell_seconds, form_open_seconds,
    capture_source, time_anchor_id, offline_seconds, synced_at,
    photo_lat, photo_lon, photo_accuracy_meters, photo_captured_at,
    far_refused
  )
  values (
    v_id, v_seat, v_line, v_customer.id, v_list_type, v_date, v_captured_at, v_kind, v_rep, v_manager,
    v_senior, v_product_manager, v_actor, v_products, v_comment, v_pharmacy, v_availability, v_photo,
    (p ->> 'lat')::double precision,
    (p ->> 'lon')::double precision,
    (p ->> 'accuracy_meters')::numeric,
    v_place_id,
    (p ->> 'distance_meters')::integer,
    v_flag,
    (p ->> 'device_skew_minutes')::integer,
    v_is_test,
    v_voice, v_voice_seconds, v_voice_bytes, not v_on_sent_plan, v_unplanned_kind,
    v_next_step, v_next_step_on, v_objection, v_objection_note,
    v_samples,
    -- A zero form_open is "the page said nothing", not "he was there no time": stored as null.
    v_dwell, nullif(v_form_open, 0),
    -- synced_at is the server's own receipt and is stamped for EVERY visit.
    v_source, case when v_source = 'offline_anchor' then v_anchor_id else null end, v_offline_seconds, now(),
    -- The photo's own reading, when a photo was taken. NULL is NOT MEASURED, never "same place".
    (p ->> 'photo_lat')::double precision,
    (p ->> 'photo_lon')::double precision,
    (p ->> 'photo_accuracy_meters')::numeric,
    nullif(p ->> 'photo_captured_at', '')::timestamptz,
    -- Its hold is written before the save (far-visit-safeguards.ts), so a rejected visit is born marked.
    exists (select 1 from public.phoenix_crm_far_visit_holds h where h.visit_id = v_id and h.status <> 'approved')
  );

  -- Everyone who came, BEFORE the off-plan row below: its reviewer trigger reads this list.
  perform public.phoenix_crm_set_visit_companions(v_id, p -> 'companions');

  if v_unplanned_kind = 'out_of_plan' then
    insert into public.phoenix_crm_unplanned_visits (
      visit_id, seat_id, line_code, rep_hr_id, entered_by_hr_id, customer_id, visit_date,
      clarification, status, manager_hr_id, is_test
    )
    values (
      v_id, v_seat, v_line, coalesce(v_rep, v_actor), v_actor, v_customer.id, v_date,
      v_clarification, v_first_stage, v_reviewer, v_is_test
    );
    insert into public.phoenix_crm_unplanned_visit_events (visit_id, event_type, actor_hr_id, to_status, version, note)
    values (v_id, 'raised', v_actor, v_first_stage, 1, v_clarification);
  end if;

  -- 🔴 A PHARMACY NAMED ON A DOCTOR'S VISIT IS A VISIT TO THAT PHARMACY (owner, 2026-10-03: "consider
  -- this as a pharmacy visit and make it count everywhere"). He checks the pharmacy's stock beside the
  -- doctor and types its name on the doctor's visit; that pharmacy now gets its own visit, filed beside
  -- this one — same day, same time, same products.
  --   · it is a SINGLE visit by whoever's visit this is — the rep, or the manager on a visit of his own.
  --     A double, chain or product-manager visit is the doctor's: copying its people here would credit
  --     the manager with a second double visit for one stop (phoenix_crm_report_manager_visits counts
  --     every double and chain row);
  --   · it carries NO stock answers: they stay on the doctor's visit, where every stock reader has
  --     always found them by the pharmacy's name — a copy here would report each missing product twice;
  --   · the pharmacy must be HIS: this seat, this world, a pharmacy, not in the Archive. Anything else
  --     the caller sent is IGNORED, never raised: the doctor's visit is saved whatever becomes of it;
  --   · nothing on his list matched → it is added to his list (new, pending — a pharmacy needs no
  --     validation), and visited;
  --   · one a day, like every customer: a pharmacy already visited today keeps the visit it has;
  --   · ONE BOX, TWO PHARMACIES — "صيدليه التهامي، صيدليه الرحمه": each name is its own pharmacy and
  --     gets its own visit, named as he spelled it. Five at most; a name the caller could not place is
  --     skipped, never raised.
  -- It has no photo and no place reading of its own — nobody stood at the pharmacy with a phone for it
  -- — so the location report and the behaviour sweep leave it out by linked_from_visit_id.
  if not v_is_pharmacy and v_pharmacy is not null then
    v_links := case
      when jsonb_typeof(p -> 'linked_pharmacies') = 'array' then p -> 'linked_pharmacies'
      else jsonb_build_array(jsonb_build_object(
        'name', v_pharmacy,
        'id', nullif(p ->> 'linked_pharmacy_id', ''),
        'new', coalesce((p ->> 'linked_pharmacy_new')::boolean, false)
      ))
    end;

    for v_entry in
      select e.value from jsonb_array_elements(v_links) with ordinality as e(value, n) order by e.n limit 5
    loop
      v_entry_name := nullif(trim(coalesce(v_entry ->> 'name', '')), '');
      v_entry_id := case
        when (v_entry ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (v_entry ->> 'id')::uuid
      end;
      v_entry_new := coalesce((v_entry ->> 'new') = 'true', false);
      v_link := null;
      v_link_visit := null;
      v_link_created := false;
      continue when v_entry_name is null or char_length(v_entry_name) > 120;

      if v_entry_id is not null then
        select c.* into v_link
        from public.phoenix_crm_customers c
        where c.id = v_entry_id
          and c.seat_id = v_seat
          and c.is_test = v_is_test
          and c.list_type = 'Pharmacy'
          and c.status in ('active', 'pending', 'outside');
      elsif v_entry_new then
        -- The caller decided "new" from a read taken before this call, so the name is checked again
        -- here, under the SAME lock phoenix_crm_add_pharmacy takes: two saves naming one new pharmacy,
        -- or a save racing Add a pharmacy, file one pharmacy, never two rows for it.
        perform pg_advisory_xact_lock(hashtext('phoenix_crm_add_pharmacy|' || v_seat || '|' || v_is_test::text));
        select c.* into v_link
        from public.phoenix_crm_customers c
        where c.seat_id = v_seat
          and c.is_test = v_is_test
          and c.list_type = 'Pharmacy'
          and c.status in ('active', 'pending', 'outside')
          and lower(btrim(regexp_replace(c.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(v_entry_name, '\s+', ' ', 'g')))
        order by (c.status = 'active') desc, c.id
        limit 1;
        if v_link.id is null then
          insert into public.phoenix_crm_customers (
            seat_id, line_code, list_type, name, origin, status, created_by_hr_id, is_test, intake_note
          )
          values (
            v_seat, v_customer.line_code, 'Pharmacy', v_entry_name, 'new', 'pending', v_actor, v_is_test,
            left('Added when the visit to ' || v_customer.name || ' named it.', 300)
          )
          returning * into v_link;
          v_link_created := true;
        end if;
      end if;

      if v_link.id is not null then
        insert into public.phoenix_crm_visits (
          id, seat_id, line_code, customer_id, list_type, visit_date, captured_at, kind, rep_hr_id, manager_hr_id,
          senior_hr_id, product_manager_hr_id, entered_by_hr_id, products, comment, pharmacy_name, product_availability,
          lat, lon, accuracy_meters, place_id, distance_meters, location_flag, is_test,
          is_unplanned, unplanned_kind, samples_given,
          capture_source, time_anchor_id, offline_seconds, synced_at,
          linked_from_visit_id
        )
        values (
          gen_random_uuid(), v_seat, v_line, v_link.id, 'Pharmacy', v_date, v_captured_at, 'single', v_rep,
          case when v_rep is null then v_manager end,
          null, null, v_actor, v_products, null, v_entry_name, '{}'::jsonb,
          (p ->> 'lat')::double precision,
          (p ->> 'lon')::double precision,
          (p ->> 'accuracy_meters')::numeric,
          null, null, 'no_place', v_is_test,
          false, null, '{}'::jsonb,
          v_source, case when v_source = 'offline_anchor' then v_anchor_id else null end, v_offline_seconds, now(),
          v_id
        )
        on conflict (seat_id, customer_id, visit_date, is_test) where not far_refused do nothing
        returning id into v_link_visit;
        v_filed := v_filed || jsonb_build_array(jsonb_build_object(
          'customer_id', v_link.id, 'name', v_link.name, 'visit_id', v_link_visit, 'created', v_link_created
        ));
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'id', v_id,
    'visit_date', v_date,
    'captured_at', v_captured_at,
    'customer_id', v_customer.id,
    'customer_name', v_customer.name,
    'list_type', v_list_type,
    'is_unplanned', not v_on_sent_plan,
    'unplanned_kind', v_unplanned_kind,
    'capture_source', v_source,
    -- The first one filed, as before, for a caller that reads one; every one of them beside it.
    'linked_pharmacy', v_filed -> 0,
    'linked_pharmacies', v_filed,
    'duplicate', false
  );
end;
$$;
revoke execute on function public.phoenix_crm_save_visit(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_save_visit(jsonb) to service_role;

-- ── The Super Admin's missed visit ──
create or replace function public.phoenix_crm_admin_enter_visit(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_line text := nullif(trim(coalesce(p ->> 'line_code', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_rep text := upper(nullif(trim(coalesce(p ->> 'rep_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_customer_id uuid := nullif(p ->> 'customer_id', '')::uuid;
  v_date date := nullif(p ->> 'visit_date', '')::date;
  -- Minutes past midnight, Cairo, on the chosen day; null = he gave no time, and noon stands in.
  v_minute integer := nullif(p ->> 'visit_minute', '')::integer;
  -- HIS choice, never inferred from the plan ("I choose planned or unplanned").
  v_planned boolean := (p ->> 'planned')::boolean;
  -- Single, double or chain — HIS choice too (owner, 2026-10-24). An older caller sends none: single.
  v_kind text := coalesce(nullif(trim(coalesce(p ->> 'kind', '')), ''), 'single');
  v_manager text := upper(nullif(trim(coalesce(p ->> 'manager_hr_id', '')), ''));
  v_senior text := upper(nullif(trim(coalesce(p ->> 'senior_hr_id', '')), ''));
  -- The first product-side person who came (2026-10-27); everyone past the fixed places is in
  -- phoenix_crm_visit_companions, written right after the visit.
  v_product_manager text := upper(nullif(trim(coalesce(p ->> 'product_manager_hr_id', '')), ''));
  v_comment text := nullif(trim(coalesce(p ->> 'comment', '')), '');
  v_clarification text := nullif(regexp_replace(trim(coalesce(p ->> 'unplanned_reason', '')), '\s+', ' ', 'g'), '');
  v_first_stage text := coalesce(p ->> 'unplanned_first_status', 'manager_pending');
  v_reviewer text := upper(nullif(trim(coalesce(p ->> 'reviewer_hr_id', '')), ''));
  v_products text[];
  v_existing public.phoenix_crm_visits%rowtype;
  v_customer public.phoenix_crm_customers%rowtype;
  -- The visit day running now ends at 02:00 Cairo, exactly as phoenix_crm_save_visit dates a visit.
  v_running_day date := ((now() - interval '2 hours') at time zone 'Africa/Cairo')::date;
  v_captured_at timestamptz;
begin
  if v_id is null or v_seat is null or v_line is null or v_actor is null or v_rep is null
    or v_customer_id is null or v_date is null or v_planned is null
    or v_first_stage not in ('manager_pending', 'sfe_pending')
    or (v_minute is not null and (v_minute < 0 or v_minute > 1439))
    or (v_comment is not null and char_length(v_comment) > 1000)
    -- The four a rep logs himself (2026-10-27: the product side too — "Everything is applicable").
    or v_kind not in ('single', 'double', 'product_manager', 'chain')
    or (v_kind = 'single' and (v_manager is not null or v_senior is not null or v_product_manager is not null))
    or (v_kind = 'double' and (v_manager is null or v_senior is not null or v_product_manager is not null))
    or (v_kind = 'product_manager' and (v_manager is not null or v_senior is not null or v_product_manager is null))
    or (v_kind = 'chain' and (v_manager is null or (v_senior is null and v_product_manager is null)))
    or v_product_manager = v_rep then
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- Anytime that has HAPPENED: a day that has not begun yet holds no visit to have missed.
  if v_date > v_running_day then
    raise exception 'phoenix_crm:future_day';
  end if;

  -- None is allowed on his entry (owner, 2026-10-24); twelve stays the most, as everywhere.
  select coalesce(array_agg(trim(e.value) order by e.ordinality), '{}'::text[])
  into v_products
  from jsonb_array_elements_text(coalesce(p -> 'products', '[]'::jsonb)) with ordinality as e (value, ordinality)
  where nullif(trim(e.value), '') is not null;
  if cardinality(v_products) > 12 then
    raise exception 'phoenix_crm:bad_input';
  end if;

  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));

  select v.* into v_existing from public.phoenix_crm_visits v where v.id = v_id;
  if found then
    -- The same entry sent twice (a dropped connection, a second press): the visit already saved answers,
    -- exactly as phoenix_crm_save_visit answers a rep's retry. Anything else under that id is refused.
    if v_existing.capture_source = 'admin'
       and v_existing.entered_by_hr_id = v_actor
       and v_existing.seat_id = v_seat
       and v_existing.customer_id = v_customer_id
       and v_existing.visit_date = v_date
       and v_existing.is_test = v_is_test then
      return jsonb_build_object(
        'id', v_existing.id,
        'visit_date', v_existing.visit_date,
        'captured_at', v_existing.captured_at,
        'customer_id', v_existing.customer_id,
        'customer_name', (select c.name from public.phoenix_crm_customers c where c.id = v_existing.customer_id),
        'list_type', v_existing.list_type,
        'kind', v_existing.kind,
        'is_unplanned', v_existing.is_unplanned,
        'unplanned_kind', v_existing.unplanned_kind,
        'capture_source', 'admin',
        'duplicate', true
      );
    end if;
    raise exception 'phoenix_crm:id_conflict';
  end if;

  select c.* into v_customer
  from public.phoenix_crm_customers c
  where c.id = v_customer_id
    and c.seat_id = v_seat
    and c.is_test = v_is_test;
  if not found then
    raise exception 'phoenix_crm:customer_not_found';
  end if;
  -- His list: a validated customer, or one carried over and not validated yet. One met outside the list
  -- is still waiting to be admitted — his visit was saved at the door when he was validated — and one
  -- in the Archive has left the list.
  if v_customer.status = 'outside' then
    raise exception 'phoenix_crm:not_on_list';
  end if;
  if v_customer.status not in ('active', 'pending') then
    raise exception 'phoenix_crm:customer_dropped';
  end if;

  if exists (
    select 1
    from public.phoenix_crm_visits v
    where v.seat_id = v_seat
      and v.customer_id = v_customer.id
      and v.visit_date = v_date
      and v.is_test = v_is_test
      -- A visit rejected as too far away is no visit, so it never uses up the day (owner, 28 Dec 2026).
      and not v.far_refused
  ) then
    raise exception 'phoenix_crm:already_visited';
  end if;

  if not v_planned and (v_clarification is null or char_length(v_clarification) < 10 or char_length(v_clarification) > 500) then
    raise exception 'phoenix_crm:clarification_required';
  end if;

  -- The time he gives, on the day he chose, in Cairo — noon when he gives none. A time before 02:00 is
  -- the small hours AFTER that day, which still belong to it: the visit day ends at 02:00.
  v_captured_at := (
    (v_date + case when coalesce(v_minute, 720) < 120 then 1 else 0 end)::timestamp
    + make_interval(mins => coalesce(v_minute, 720))
  ) at time zone 'Africa/Cairo';
  -- Never later than the moment it is entered: a time still ahead on today's day is today, now.
  if v_captured_at > now() then
    v_captured_at := now();
  end if;

  insert into public.phoenix_crm_visits (
    id, seat_id, line_code, customer_id, list_type, visit_date, captured_at, kind, rep_hr_id, manager_hr_id,
    senior_hr_id, product_manager_hr_id, entered_by_hr_id, products, comment, product_availability, samples_given, photo_path,
    lat, lon, accuracy_meters, place_id, distance_meters, location_flag, is_test,
    is_unplanned, unplanned_kind, capture_source, synced_at
  )
  values (
    v_id, v_seat, v_line, v_customer.id, v_customer.list_type, v_date, v_captured_at, v_kind, v_rep, v_manager,
    v_senior, v_product_manager, v_actor, v_products, v_comment, '{}'::jsonb, '{}'::jsonb, null,
    -- No reading: he was not at the door. 'no_place' says there is nothing to measure against.
    null, null, null, null, null, 'no_place', v_is_test,
    not v_planned, case when v_planned then null else 'out_of_plan' end, 'admin', now()
  );

  -- Everyone who came, BEFORE the off-plan row below: its reviewer trigger reads this list.
  perform public.phoenix_crm_set_visit_companions(v_id, p -> 'companions');

  if not v_planned then
    insert into public.phoenix_crm_unplanned_visits (
      visit_id, seat_id, line_code, rep_hr_id, entered_by_hr_id, customer_id, visit_date,
      clarification, status, manager_hr_id, is_test
    )
    values (
      v_id, v_seat, v_line, v_rep, v_actor, v_customer.id, v_date,
      v_clarification, v_first_stage, v_reviewer, v_is_test
    );
    insert into public.phoenix_crm_unplanned_visit_events (visit_id, event_type, actor_hr_id, to_status, version, note)
    values (v_id, 'raised', v_actor, v_first_stage, 1, v_clarification);
  end if;

  return jsonb_build_object(
    'id', v_id,
    'visit_date', v_date,
    'captured_at', v_captured_at,
    'customer_id', v_customer.id,
    'customer_name', v_customer.name,
    'list_type', v_customer.list_type,
    'kind', v_kind,
    'is_unplanned', not v_planned,
    'unplanned_kind', case when v_planned then null else 'out_of_plan' end,
    'capture_source', 'admin',
    'duplicate', false
  );
end;
$$;
revoke execute on function public.phoenix_crm_admin_enter_visit(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_admin_enter_visit(jsonb) to service_role;

-- ── The rep's write-up, which files the pharmacy it names ──
create or replace function public.phoenix_crm_edit_visit_detail(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid := nullif(p ->> 'visit_id', '')::uuid;
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  -- The long account written afterwards. Empty clears it; the before-image keeps what it said.
  v_detail text := nullif(trim(coalesce(p ->> 'detail_comment', '')), '');
  -- The outcome. Read here and validated below rather than trusted: the only thing the caller may do
  -- with a value it does not recognise is drop it (visit-outcome.ts), and the same holds here.
  v_next_step text := nullif(btrim(p ->> 'next_step'), '');
  v_next_step_on date := nullif(p ->> 'next_step_on', '')::date;
  v_objection text := nullif(btrim(p ->> 'objection'), '');
  v_objection_note text := nullif(regexp_replace(trim(coalesce(p ->> 'objection_note', '')), '\s+', ' ', 'g'), '');
  v_samples jsonb := p -> 'samples_given';
  v_availability jsonb := p -> 'product_availability';
  -- ADD-ONLY (owner, 2026-10-15). Null on the wire whenever he is not adding one.
  v_pharmacy text := nullif(trim(coalesce(p ->> 'pharmacy_name', '')), '');
  v_new_pharmacy text;
  v_visit public.phoenix_crm_visits%rowtype;
  v_customer public.phoenix_crm_customers%rowtype;
  v_is_pharmacy boolean;
  -- The pharmacies a NEWLY added name points at, filed as visits of their own, exactly as
  -- phoenix_crm_save_visit files them on the day the rep logs the visit.
  v_links jsonb;
  v_entry jsonb;
  v_entry_name text;
  v_entry_id uuid;
  v_entry_new boolean;
  v_link public.phoenix_crm_customers%rowtype;
  v_link_visit uuid;
  v_link_created boolean;
  v_filed jsonb := '[]'::jsonb;
begin
  if v_id is null or v_seat is null or v_actor is null
    or (v_detail is not null and char_length(v_detail) > 2000)
    or (v_pharmacy is not null and char_length(v_pharmacy) > 120) then
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- The same per-territory lock the rep's own save takes, so a save and an edit cannot interleave.
  perform pg_advisory_xact_lock(hashtext('phoenix_crm:seat:' || v_seat));

  select v.* into v_visit
  from public.phoenix_crm_visits v
  where v.id = v_id
    and v.seat_id = v_seat
    and v.is_test = v_is_test
  for update;
  if not found then
    raise exception 'phoenix_crm:visit_not_found';
  end if;

  -- HIS OWN VISIT, AND ONLY HIS. A visit a manager entered for himself carries no rep at all; one the
  -- Super Admin entered for a visit the rep missed logging carries the REP, so it is the rep's to
  -- complete — he made the visit, the Super Admin only recorded it.
  if v_visit.rep_hr_id is null or v_visit.rep_hr_id <> v_actor then
    raise exception 'phoenix_crm:visit_not_yours';
  end if;

  -- The pharmacy visit a doctor's visit filed is part of that submission, never a second piece of
  -- work, so its detail belongs to the visit it came from.
  if v_visit.linked_from_visit_id is not null then
    raise exception 'phoenix_crm:visit_is_linked';
  end if;

  -- A visit copied from the old system is history (20261029212200). A pharmacy named on it would file a
  -- linked visit dated before his start and carrying no import mark, which every reader counts as real.
  if v_visit.imported_from_ireports360_at is not null then
    raise exception 'phoenix_crm:visit_is_history';
  end if;

  select c.* into v_customer
  from public.phoenix_crm_customers c
  where c.id = v_visit.customer_id;
  if not found then
    raise exception 'phoenix_crm:customer_not_found';
  end if;
  v_is_pharmacy := v_customer.list_type = 'Pharmacy';

  -- ADD-ONLY. At a pharmacy the pharmacy IS the customer and the column is its name, so there is
  -- nothing to add; on a visit that already names one, changing it would delete the visit that name
  -- filed.
  if v_pharmacy is not null and (v_is_pharmacy or v_visit.pharmacy_name is not null) then
    raise exception 'phoenix_crm:pharmacy_name_fixed';
  end if;
  v_new_pharmacy := coalesce(v_visit.pharmacy_name, v_pharmacy);

  -- An unknown value is DROPPED, never raised — a phone one release behind must not cost a rep the
  -- detail he just typed. The dependants go with their parent, so the row can never say "by 30 Sept"
  -- under "Nothing to follow", or carry a note under "No objection".
  if v_next_step is not null and v_next_step not in ('follow_up', 'send_data', 'arrange_double', 'invite_event', 'pharmacy_stock', 'none') then
    v_next_step := null;
  end if;
  if v_next_step is null or v_next_step = 'none' then
    v_next_step_on := null;
  end if;
  if v_objection is not null and v_objection not in ('price', 'efficacy', 'safety', 'competitor', 'formulary', 'no_time', 'none') then
    v_objection := null;
  end if;
  if v_objection is null or v_objection = 'none' then
    v_objection_note := null;
  else
    v_objection_note := left(v_objection_note, 300);
  end if;

  -- A bag that is not a bag LEAVES WHAT THE VISIT HAS — deliberately NOT save_visit's '{}', which is
  -- that function's default for a brand-new row. Here an empty object is a real instruction ("I left
  -- nothing after all"), so a malformed one must not be read as that instruction and wipe his answers.
  if v_samples is null or jsonb_typeof(v_samples) <> 'object' or (select count(*) from jsonb_object_keys(v_samples)) > 20 then
    v_samples := v_visit.samples_given;
  end if;
  if v_availability is null or jsonb_typeof(v_availability) <> 'object' then
    v_availability := v_visit.product_availability;
  end if;

  -- Nothing different: no copy, no write, and the caller is told so.
  if v_detail is not distinct from v_visit.detail_comment
    and v_next_step is not distinct from v_visit.next_step
    and v_next_step_on is not distinct from v_visit.next_step_on
    and v_objection is not distinct from v_visit.objection
    and v_objection_note is not distinct from v_visit.objection_note
    and v_samples is not distinct from v_visit.samples_given
    and v_availability is not distinct from v_visit.product_availability
    and v_new_pharmacy is not distinct from v_visit.pharmacy_name then
    return jsonb_build_object('visit_id', v_id, 'changed', false, 'linked_pharmacies', '[]'::jsonb);
  end if;

  -- The copy first, so nothing is overwritten that is not already kept.
  insert into public.phoenix_crm_visit_edits (
    visit_id, seat_id, customer_id, visit_date, edited_by_hr_id, is_test, before_edit, after_edit
  )
  values (
    v_visit.id, v_visit.seat_id, v_visit.customer_id, v_visit.visit_date, v_actor, v_visit.is_test,
    jsonb_build_object(
      'detail_comment', v_visit.detail_comment,
      'next_step', v_visit.next_step,
      'next_step_on', v_visit.next_step_on,
      'objection', v_visit.objection,
      'objection_note', v_visit.objection_note,
      'samples_given', v_visit.samples_given,
      'product_availability', v_visit.product_availability,
      'pharmacy_name', v_visit.pharmacy_name
    ),
    jsonb_build_object(
      'detail_comment', v_detail,
      'next_step', v_next_step,
      'next_step_on', v_next_step_on,
      'objection', v_objection,
      'objection_note', v_objection_note,
      'samples_given', v_samples,
      'product_availability', v_availability,
      'pharmacy_name', v_new_pharmacy,
      -- Which door wrote it. The Super Admin's correction writes no such key, so a reader can tell
      -- the two apart without reading the shape of the blob.
      'edited_by', 'rep_detail'
    )
  );

  update public.phoenix_crm_visits
  set detail_comment = v_detail,
      next_step = v_next_step,
      next_step_on = v_next_step_on,
      objection = v_objection,
      objection_note = v_objection_note,
      samples_given = v_samples,
      product_availability = v_availability,
      pharmacy_name = v_new_pharmacy,
      detail_edited_at = now(),
      detail_edited_by_hr_id = v_actor
  where id = v_id;

  -- THE PHARMACY HE JUST NAMED IS A VISIT TO THAT PHARMACY TOO (owner, 2026-10-03), filed exactly as
  -- phoenix_crm_save_visit files it: on the PARENT's day and at the parent's reading, no photo and no
  -- place of its own, one box able to name several, five at most, a name the caller could not place
  -- skipped and never raised, and a pharmacy already visited that day keeping the visit it has.
  if not v_is_pharmacy and v_visit.pharmacy_name is null and v_pharmacy is not null then
    v_links := case
      when jsonb_typeof(p -> 'linked_pharmacies') = 'array' then p -> 'linked_pharmacies'
      else '[]'::jsonb
    end;

    for v_entry in
      select e.value from jsonb_array_elements(v_links) with ordinality as e(value, n) order by e.n limit 5
    loop
      v_entry_name := nullif(trim(coalesce(v_entry ->> 'name', '')), '');
      v_entry_id := case
        when (v_entry ->> 'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (v_entry ->> 'id')::uuid
      end;
      v_entry_new := coalesce((v_entry ->> 'new') = 'true', false);
      v_link := null;
      v_link_visit := null;
      v_link_created := false;
      continue when v_entry_name is null or char_length(v_entry_name) > 120;

      if v_entry_id is not null then
        select c.* into v_link
        from public.phoenix_crm_customers c
        where c.id = v_entry_id
          and c.seat_id = v_seat
          and c.is_test = v_is_test
          and c.list_type = 'Pharmacy'
          and c.status in ('active', 'pending', 'outside');
      elsif v_entry_new then
        -- The caller decided "new" from a read taken before this call, so the name is checked again
        -- here, under the SAME lock phoenix_crm_add_pharmacy takes: two edits naming one new pharmacy,
        -- or an edit racing Add a pharmacy, file one pharmacy, never two rows for it.
        perform pg_advisory_xact_lock(hashtext('phoenix_crm_add_pharmacy|' || v_seat || '|' || v_is_test::text));
        select c.* into v_link
        from public.phoenix_crm_customers c
        where c.seat_id = v_seat
          and c.is_test = v_is_test
          and c.list_type = 'Pharmacy'
          and c.status in ('active', 'pending', 'outside')
          and lower(btrim(regexp_replace(c.name, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(v_entry_name, '\s+', ' ', 'g')))
        order by (c.status = 'active') desc, c.id
        limit 1;
        if v_link.id is null then
          insert into public.phoenix_crm_customers (
            seat_id, line_code, list_type, name, origin, status, created_by_hr_id, is_test, intake_note
          )
          values (
            v_seat, v_customer.line_code, 'Pharmacy', v_entry_name, 'new', 'pending', v_actor, v_is_test,
            left('Added when the visit to ' || v_customer.name || ' named it.', 300)
          )
          returning * into v_link;
          v_link_created := true;
        end if;
      end if;

      if v_link.id is not null then
        insert into public.phoenix_crm_visits (
          id, seat_id, line_code, customer_id, list_type, visit_date, captured_at, kind, rep_hr_id, manager_hr_id,
          senior_hr_id, product_manager_hr_id, entered_by_hr_id, products, comment, pharmacy_name, product_availability,
          lat, lon, accuracy_meters, place_id, distance_meters, location_flag, is_test,
          is_unplanned, unplanned_kind, samples_given,
          capture_source, time_anchor_id, offline_seconds, synced_at,
          linked_from_visit_id
        )
        values (
          gen_random_uuid(), v_seat, v_visit.line_code, v_link.id, 'Pharmacy', v_visit.visit_date, v_visit.captured_at,
          'single', v_visit.rep_hr_id,
          case when v_visit.rep_hr_id is null then v_visit.manager_hr_id end,
          null, null, v_actor, v_visit.products, null, v_entry_name, '{}'::jsonb,
          v_visit.lat, v_visit.lon, v_visit.accuracy_meters,
          null, null, 'no_place', v_is_test,
          false, null, '{}'::jsonb,
          v_visit.capture_source, null, null, now(),
          v_id
        )
        on conflict (seat_id, customer_id, visit_date, is_test) where not far_refused do nothing
        returning id into v_link_visit;
        v_filed := v_filed || jsonb_build_array(jsonb_build_object(
          'customer_id', v_link.id, 'name', v_link.name, 'visit_id', v_link_visit, 'created', v_link_created
        ));
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'visit_id', v_id,
    'changed', true,
    'detail_edited_at', now(),
    'linked_pharmacies', v_filed
  );
end;
$function$;
revoke execute on function public.phoenix_crm_edit_visit_detail(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_edit_visit_detail(jsonb) to service_role;

-- ── A building's visits a day ──
create or replace function public.phoenix_crm_shared_place_day_cap()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_shared uuid;
  v_cap integer;
  v_own integer;
  v_placed integer;
begin
  if new.place_id is null then
    return new;
  end if;
  select pl.shared_place_id into v_shared from public.phoenix_crm_places pl where pl.id = new.place_id;
  if v_shared is null then
    return new;
  end if;

  -- An out-of-plan visit under a named exception is not held to the venue's daily number.
  if new.unplanned_kind = 'out_of_plan'
     and public.phoenix_crm_offplan_exempt(new.seat_id, new.customer_id, new.place_id) then
    return new;
  end if;

  -- A venue the owner lifted outright (2026-10-31): no daily number there, planned or not.
  if exists (select 1 from public.phoenix_crm_venue_cap_lifted(new.seat_id) l where l.shared_place_id = v_shared) then
    return new;
  end if;

  select s.shared_place_daily_cap into v_cap from public.phoenix_crm_settings s where s.id = 1;
  -- A venue the owner raised (2026-11-02) holds its own number for its own seat, and never less than the company's.
  select sp.daily_cap into v_own from public.phoenix_crm_shared_places sp where sp.id = v_shared and sp.seat_id = new.seat_id;
  v_cap := greatest(coalesce(v_cap, 3), coalesce(v_own, 0));

  select count(*) into v_placed
  from public.phoenix_crm_visits v
  join public.phoenix_crm_places pl on pl.id = v.place_id
  where pl.shared_place_id = v_shared
    and v.visit_date = new.visit_date
    and v.is_test = new.is_test
    and not v.offplan_exempt
    -- A rejected visit is no visit, so the second try is not refused for the room the first one took.
    and not v.far_refused;

  if v_placed >= v_cap then
    raise exception 'phoenix_crm:shared_place_day_full';
  end if;
  return new;
end;
$$;
revoke execute on function public.phoenix_crm_shared_place_day_cap() from public, anon, authenticated;
grant execute on function public.phoenix_crm_shared_place_day_cap() to service_role;

-- ── Plan against actual ──
create or replace function public.phoenix_crm_report_plan_vs_actual(p_seat_ids text[], p_from date, p_to date, p_include_test boolean DEFAULT false) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  with plan_days as (
    select distinct pl.id as plan_id, i.plan_date
    from public.phoenix_crm_plans pl
    join public.phoenix_crm_plan_items i on i.plan_id = pl.id
    where pl.seat_id = any (p_seat_ids)
      and pl.week_start between p_from - 6 and p_to
      and i.plan_date between p_from and p_to
      and (p_include_test or not pl.is_test)
  ),
  -- WAS THIS DAY ON A SENT PLAN? The plan's latest event by the end of that Cairo day — the same
  -- "before the next Cairo midnight" boundary as before, and the same test phoenix_crm_save_visit
  -- applies at the door (v_on_sent_plan) and plan-rules.ts applies on every screen (isPlanDaySent).
  --
  -- A draft is the rep's own to edit, so it is never authority; a week returned WHOLE is back with
  -- him too, so it is not authority either — which is what the old `in (..., 'returned')` got wrong.
  -- The one exception is a ONE-DAY return (owner, 2026-10-02, "Still planned"): that week still
  -- stands on every OTHER day exactly as it stood when the day was returned, until an acknowledged
  -- edit request opens the whole week to him, because a day he can change is never authority.
  --
  -- `cross join lateral … limit 1` rather than a scalar subquery because the branch needs THREE
  -- fields of that one latest event — its status, its details and its own time — and asking for them
  -- in three subqueries would let the three read different events on a tie.
  sent_days as (
    select d.plan_id, d.plan_date
    from plan_days d
    cross join lateral (
      select e.to_status, e.details, e.created_at
      from public.phoenix_crm_plan_events e
      where e.plan_id = d.plan_id
        and e.to_status is not null
        and e.created_at < ((d.plan_date + 1)::timestamp at time zone 'Africa/Cairo')
      order by e.created_at desc, e.id desc
      limit 1
    ) latest
    where latest.to_status in ('submitted', 'approved')
       or (
         latest.to_status = 'returned'
         and nullif(latest.details ->> 'returned_day', '') is not null
         and nullif(latest.details ->> 'returned_day', '')::date <> d.plan_date
         and not exists (
           select 1
           from public.phoenix_crm_plan_edit_requests r
           where r.plan_id = d.plan_id
             and r.hr_acknowledged_at > latest.created_at
             and r.hr_acknowledged_at < ((d.plan_date + 1)::timestamp at time zone 'Africa/Cairo')
         )
       )
  ),
  planned as (
    select pl.seat_id, pl.is_test, i.plan_date, i.customer_id, i.list_type
    from sent_days s
    join public.phoenix_crm_plans pl on pl.id = s.plan_id
    join public.phoenix_crm_plan_items i on i.plan_id = s.plan_id and i.plan_date = s.plan_date
    -- The DENOMINATOR: planning a customer who is not validated yet is never held against the rep.
    join public.phoenix_crm_customers c on c.id = i.customer_id and c.validated_at is not null
    -- 🔴 WHICH SEAT HELD HIM AT THE END OF THAT CAIRO DAY. The newest move at or before the day
    -- decides, so a customer who moved away and later moved back is counted on each seat exactly for
    -- the days he was there — a `max(moved_at)` would have excluded the days after his return. No move
    -- row at all means he never left, which is every customer until one is moved.
    left join lateral (
      select m.to_seat_id
      from public.phoenix_crm_customer_moves m
      where m.customer_id = i.customer_id
        and (m.moved_at at time zone 'Africa/Cairo')::date <= i.plan_date
      order by m.moved_at desc, m.id desc
      limit 1
    ) held_by on true
    -- 🔴 AND NEITHER IS A CUSTOMER WHO HAS LEFT THE LIST. phoenix_crm_save_visit raises
    -- `phoenix_crm:customer_dropped` for him, so a day planned after the drop is a visit the rep is
    -- REFUSED and was then counted as having missed. The day of the drop itself stays in — he was on
    -- the list for part of it — and the Cairo day is read from the instant, because
    -- `status_changed_at::date` would be the UTC one and would move every drop made in the first two
    -- or three hours of a Cairo day into the day before.
    where (
      c.status <> 'dropped'
      or i.plan_date <= ((c.status_changed_at at time zone 'Africa/Cairo')::date)
    )
      -- A day after he was handed to another rep is the same refusal in the other shape: this rep
      -- cannot visit him, so the day is out of HIS denominator and sits in the new rep's.
      and (held_by.to_seat_id is null or held_by.to_seat_id = pl.seat_id)
  ),
  -- The base table on purpose, not the countable view: this report's job is to SHOW the manager the
  -- off-plan work, and a visit that has vanished from it cannot be approved by anyone. What the
  -- decision changes is the two columns beside it.
  visited as (
    select v.seat_id, v.is_test, v.visit_date, v.customer_id, v.list_type, v.is_unplanned, u.status as unplanned_status,
      r.review_status as recording_status
    from public.phoenix_crm_visits v
    -- The NUMERATOR: the same filter, so both sides move together.
    join public.phoenix_crm_customers c on c.id = v.customer_id and c.validated_at is not null
    left join public.phoenix_crm_unplanned_visits u on u.visit_id = v.id
    -- A recorded visit waits for the Administrator (owner, 2026-10-16).
    left join public.phoenix_crm_visit_recordings r on r.visit_id = v.id
    where v.seat_id = any (p_seat_ids)
      and v.visit_date between p_from and p_to
      and (p_include_test or not v.is_test)
      -- A visit the owner ruled out keeps no plan (26 Dec 2026): the planned day reads as not visited.
      and not exists (select 1 from public.phoenix_crm_visits_left_out lo where lo.visit_id = v.id)
      -- 🔴 ONE CUSTOMER, ONE ROW A DAY. A rejected visit followed by the real one that day is two rows, and the
      -- join below would count the planned customer twice, so the rejected one steps aside for the real one.
      and not (v.far_refused and exists (
        select 1 from public.phoenix_crm_visits kept
        where kept.seat_id = v.seat_id
          and kept.customer_id = v.customer_id
          and kept.visit_date = v.visit_date
          and kept.is_test = v.is_test
          and not kept.far_refused
      ))
  ),
  joined as (
    select
      coalesce(pd.seat_id, vd.seat_id) as seat_id,
      coalesce(pd.plan_date, vd.visit_date) as day,
      coalesce(pd.list_type, vd.list_type) as list_type,
      pd.customer_id is not null as is_planned,
      vd.customer_id is not null as is_visited,
      coalesce(vd.is_unplanned, false) as is_unplanned,
      vd.unplanned_status,
      vd.recording_status
    from planned pd
    full join visited vd
      on vd.seat_id = pd.seat_id
     and vd.is_test = pd.is_test
     and vd.visit_date = pd.plan_date
     and vd.customer_id = pd.customer_id
  )
  select coalesce(jsonb_agg(to_jsonb(t) order by t.seat_id, t.day, t.list_type), '[]'::jsonb)
  from (
    select
      j.seat_id,
      j.day,
      j.list_type,
      (count(*) filter (where j.is_planned))::integer as planned,
      -- A visit the rep did not plan is not a plan he kept, however the plan was edited afterwards.
      (count(*) filter (where j.is_planned and j.is_visited and not j.is_unplanned and coalesce(j.recording_status, 'approved') = 'approved'))::integer as visited_planned,
      -- Beside it, never silently a miss: he was there, and it is waiting on somebody.
      (count(*) filter (where j.is_planned and j.is_visited and (
        (j.is_unplanned and j.unplanned_status in ('admin_pending', 'manager_pending', 'sfe_pending'))
        or (not j.is_unplanned and j.recording_status = 'pending')
      )))::integer as planned_waiting,
      (count(*) filter (where j.is_planned and not j.is_visited))::integer as missed,
      (count(*) filter (where j.is_visited and not j.is_planned))::integer as unplanned,
      (count(*) filter (where j.is_visited and not j.is_planned and (
        j.unplanned_status in ('admin_pending', 'manager_pending', 'sfe_pending')
        or (j.unplanned_status is null and j.recording_status = 'pending')
      )))::integer as unplanned_waiting,
      (count(*) filter (where j.is_visited and not j.is_planned and (j.unplanned_status = 'refused' or j.recording_status = 'refused')))::integer as unplanned_refused
    from joined j
    group by j.seat_id, j.day, j.list_type
  ) t;
$$;
revoke execute on function public.phoenix_crm_report_plan_vs_actual(text[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.phoenix_crm_report_plan_vs_actual(text[], date, date, boolean) to service_role;

-- ── The history import: one line of its live body ──
do $patch$
declare
  v_old text := 'on conflict (seat_id, customer_id, visit_date, is_test) do nothing';
  v_new text := 'on conflict (seat_id, customer_id, visit_date, is_test) where not far_refused do nothing';
  v_def text := pg_get_functiondef('public.phoenix_crm_import_ireports360_history(text, boolean, boolean, boolean)'::regprocedure);
begin
  if position(v_new in v_def) > 0 then
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'the history import is not the body this migration was written for';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$patch$;
