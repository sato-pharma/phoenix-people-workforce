-- resignation_date_change_moves_the_seat
--
-- WHAT THIS CHANGES: adds public.phx_redate_au_seat_end(p_employee_hr_id,
--   p_previous_last_working_date, p_last_working_date). When HR corrects a leaver's last working day,
--   it moves the end of the seat span that exit closed, and the start of the vacant placeholder beside
--   it, to the new last working day + 1. updateResignationDates in src/lib/resignations/service.ts
--   calls it BEFORE it writes the new dates.
-- WHY: the date change wrote the resignation and employees.last_working_date only. An exit filed for
--   28 Nov and corrected to 30 Nov still left the seat vacant from 29 Nov, so the month end read a
--   vacant seat and the month's achievement was credited to nobody; and a later Cancel found no span
--   ending on the new date to reopen (phx_restore_employee_after_cancelled_resignation), so the person
--   came back without a seat.
--
-- WHAT IT NEVER DOES:
--   - It moves nothing for someone who still sits in a seat: that exit has closed nothing yet, and
--     Complete will close the seat on the date it finds.
--   - It never runs over the next person. A seat already refilled ends, at the latest, on the day
--     they started (the placeholder's own end), so two people never hold one seat on one day.
--   - It never inverts a span: an exit dated before the first day in the seat stays an empty span, as
--     au.resign_occupant writes it.
--   - It never touches a seat the person left by a transfer: only a span with no later span of theirs.
-- RETRY: it finds the span by the PREVIOUS date, and the caller moves the seat first, so a failure
--   after it leaves the old date on the resignation; saving again finds the seat already moved and
--   simply writes the dates.
--
-- ROLLBACK: drop function if exists public.phx_redate_au_seat_end(text, date, date);
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This adds one function; no row changes until it is called.

create or replace function public.phx_redate_au_seat_end(
  p_employee_hr_id text,
  p_previous_last_working_date date,
  p_last_working_date date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_hr text := lower(btrim(coalesce(p_employee_hr_id, '')));
  v_span record;
  v_moved jsonb := '[]'::jsonb;
begin
  if v_hr = '' then
    raise exception 'phx_redate_au_seat_end: employee hr_id is required';
  end if;
  if p_previous_last_working_date is null or p_last_working_date is null then
    raise exception 'phx_redate_au_seat_end: both last working dates are required';
  end if;

  if p_previous_last_working_date = p_last_working_date
     or exists (
       select 1 from au.occupancy_history o
        where o.occupant_canonical_hr_id = v_hr and o.node_type = 'person' and o.effective_to is null
     )
  then
    return jsonb_build_object('employee_hr_id', p_employee_hr_id, 'seats_moved', v_moved);
  end if;

  for v_span in
    select p.occupancy_id as span_id,
           ph.occupancy_id as placeholder_id,
           p.seat_id,
           p.effective_to as old_end,
           -- Last working day + 1 is the first day NOT in the seat (spans are read half-open).
           greatest(p.effective_from,
                    least(p_last_working_date + 1, coalesce(ph.effective_to, 'infinity'::date))) as new_end
      from au.occupancy_history ph
      join au.occupancy_history p on p.occupancy_id = ph.prev_occupancy_id
     where ph.event_type = 'resign'
       and ph.occupant_hr_id is null
       and p.node_type = 'person'
       and p.occupant_canonical_hr_id = v_hr
       and ph.effective_from = p.effective_to
       and p.effective_to = greatest(p.effective_from,
                                     least(p_previous_last_working_date + 1, coalesce(ph.effective_to, 'infinity'::date)))
       and not exists (
         select 1 from au.occupancy_history later
          where later.occupant_canonical_hr_id = v_hr
            and later.node_type = 'person'
            and later.occupancy_id > p.occupancy_id
            and later.effective_from >= p.effective_to
       )
     order by p.seat_id
       for update of p, ph
  loop
    continue when v_span.new_end = v_span.old_end;
    update au.occupancy_history
       set effective_to = case when occupancy_id = v_span.span_id then v_span.new_end else effective_to end,
           effective_from = case when occupancy_id = v_span.placeholder_id then v_span.new_end else effective_from end
     where occupancy_id in (v_span.span_id, v_span.placeholder_id);
    v_moved := v_moved || jsonb_build_object(
      'seat_id', v_span.seat_id, 'vacant_from_before', v_span.old_end, 'vacant_from', v_span.new_end);
  end loop;

  return jsonb_build_object('employee_hr_id', p_employee_hr_id, 'seats_moved', v_moved);
end;
$function$;

revoke execute on function public.phx_redate_au_seat_end(text, date, date) from public, anon, authenticated;
grant execute on function public.phx_redate_au_seat_end(text, date, date) to service_role;

notify pgrst, 'reload schema';
