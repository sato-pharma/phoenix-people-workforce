-- phoenix_crm_day_activity_one_per_person_a_day
--
-- WHAT
--   1. phoenix_crm_day_activities holds one row per PERSON per seat per day, not one per seat per day: the
--      unique constraint (seat_id, activity_date, is_test) gives way to a unique index that adds the person.
--   2. phoenix_crm_save_day_activity upserts and clears by that person.
--
-- WHY
--   Two reps can hold one territory (a handover). Their days shared one row, so the second record saved for
--   a day replaced the first one's (owner, 23 Dec 2026: "Fix the missed day").
--
-- SAFE BEFORE THE APP THAT READS IT
--   No row is changed. The version already serving always names the person when it saves, and names nobody
--   when it clears: that clear still removes the seat's one row, and is refused only where there are two.
--
-- ROLLBACK
--   Re-apply the function from 20261029195520_phoenix_crm_interviews_day_activity.sql, then
--   alter table public.phoenix_crm_day_activities add constraint phoenix_crm_day_activities_one_a_day
--     unique (seat_id, activity_date, is_test);   -- refused while any seat has two rows on one day
--   drop index if exists public.phoenix_crm_day_activities_one_a_person_a_day;
--
-- VERIFY
--   select indexdef from pg_indexes where indexname = 'phoenix_crm_day_activities_one_a_person_a_day';
--   select count(*) from pg_constraint where conname = 'phoenix_crm_day_activities_one_a_day';   -- 0

create unique index if not exists phoenix_crm_day_activities_one_a_person_a_day
  on public.phoenix_crm_day_activities (seat_id, activity_date, is_test, (upper(btrim(coalesce(rep_hr_id, '')))));

alter table public.phoenix_crm_day_activities drop constraint if exists phoenix_crm_day_activities_one_a_day;

create or replace function public.phoenix_crm_save_day_activity(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_seat text := nullif(btrim(p ->> 'seat_id'), '');
  v_line text := nullif(btrim(p ->> 'line_code'), '');
  v_rep text := nullif(btrim(p ->> 'rep_hr_id'), '');
  v_actor text := nullif(btrim(p ->> 'actor_hr_id'), '');
  v_date date := nullif(p ->> 'activity_date', '')::date;
  v_type text := nullif(btrim(p ->> 'activity_type'), '');
  v_half boolean := coalesce((p ->> 'half_day')::boolean, false);
  v_note text := nullif(btrim(p ->> 'note'), '');
  v_row public.phoenix_crm_day_activities%rowtype;
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
begin
  if v_seat is null or v_actor is null or v_date is null then
    raise exception 'phoenix_crm:bad_input';
  end if;

  perform pg_advisory_xact_lock(hashtext('phoenix_crm:day_activity:' || v_seat || ':' || v_date::text));

  if v_type is null then
    -- A clear that names nobody may only take the day's ONE row, never two people's.
    if v_rep is null and (
      select count(*) from public.phoenix_crm_day_activities
      where seat_id = v_seat and activity_date = v_date and is_test = v_is_test
    ) > 1 then
      raise exception 'phoenix_crm:bad_input';
    end if;
    delete from public.phoenix_crm_day_activities
    where seat_id = v_seat and activity_date = v_date and is_test = v_is_test
      and (v_rep is null or upper(btrim(coalesce(rep_hr_id, ''))) = upper(v_rep));
    return jsonb_build_object('cleared', true);
  end if;

  if v_type not in ('meeting', 'training', 'conference', 'admin_work', 'travel', 'health_day', 'sales_day', 'rtd', 'group_meeting', 'interviews') then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_note is not null and char_length(v_note) > 500 then
    raise exception 'phoenix_crm:bad_input';
  end if;

  insert into public.phoenix_crm_day_activities (
    seat_id, line_code, rep_hr_id, entered_by_hr_id, activity_date, activity_type, half_day, note, is_test
  )
  values (v_seat, v_line, v_rep, v_actor, v_date, v_type, v_half, v_note, v_is_test)
  on conflict (seat_id, activity_date, is_test, (upper(btrim(coalesce(rep_hr_id, ''))))) do update
    set activity_type = excluded.activity_type,
        half_day = excluded.half_day,
        note = excluded.note,
        entered_by_hr_id = excluded.entered_by_hr_id,
        line_code = excluded.line_code,
        rep_hr_id = excluded.rep_hr_id,
        updated_at = now()
  returning * into v_row;

  return jsonb_build_object(
    'cleared', false,
    'id', v_row.id,
    'activity_date', v_row.activity_date,
    'activity_type', v_row.activity_type,
    'half_day', v_row.half_day,
    'note', v_row.note
  );
end;
$function$;

revoke execute on function public.phoenix_crm_save_day_activity(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_save_day_activity(jsonb) to service_role;
