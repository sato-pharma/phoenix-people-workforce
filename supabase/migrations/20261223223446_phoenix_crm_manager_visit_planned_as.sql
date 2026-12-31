-- phoenix_crm_manager_visit_planned_as
--
-- WHAT THIS CHANGES: two nullable columns on public.phoenix_crm_manager_visits, `planned_kind` and
--   `planned_with_hr_ids`: the kind of half-day a visit was planned on, and the managers that half named.
--   A trigger stamps them from the half-day whenever a visit takes one, and the visits that stand on a
--   half-day today are stamped once (501 of 755 on production, 23 Dec 2026). No other column is changed.
-- WHY: saving a half-day of a manager's plan deletes its slot row and inserts a new one, so the visits logged
--   on it lose `plan_slot_id` and with it everything that says how they were planned. A doctor unticked and
--   ticked again left his visit unplanned for good, and a visit made with one manager read as made with another
--   once the half was changed. The visit now remembers. The foreign key clears `plan_slot_id` alone, so the
--   stamp outlives the half-day.
-- ROLLBACK: drop trigger phoenix_crm_manager_visit_planned_as on public.phoenix_crm_manager_visits;
--   drop function public.phoenix_crm_manager_visit_planned_as();
--   alter table public.phoenix_crm_manager_visits drop column planned_kind, drop column planned_with_hr_ids;
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This one is additive: it fills two new columns and overwrites nothing.

begin;

alter table public.phoenix_crm_manager_visits
  add column if not exists planned_kind text,
  add column if not exists planned_with_hr_ids text[];

comment on column public.phoenix_crm_manager_visits.planned_kind is
  'The kind of half-day this visit was planned on when it took one; null for a visit logged unplanned. Kept when the half-day is rewritten.';
comment on column public.phoenix_crm_manager_visits.planned_with_hr_ids is
  'The managers that half-day named (with_senior); null for every other kind.';

create or replace function public.phoenix_crm_manager_visit_planned_as()
returns trigger
language plpgsql
set search_path to ''
as $$
declare
  v_kind text;
  v_senior jsonb;
begin
  -- A cleared half-day leaves the stamp as it is: that is what the stamp is for.
  if new.plan_slot_id is null then
    return new;
  end if;
  select s.kind, s.senior_visit into v_kind, v_senior
  from public.phoenix_crm_manager_plan_slots s
  where s.id = new.plan_slot_id;
  if v_kind is null then
    return new;
  end if;
  new.planned_kind := v_kind;
  new.planned_with_hr_ids := null;
  if v_kind = 'with_senior' then
    select array_agg(distinct people.hr_id order by people.hr_id) into new.planned_with_hr_ids
    from (
      select v_senior ->> 'senior_hr_id' as hr_id
      union all
      select person ->> 'hr_id'
      from jsonb_array_elements(case when jsonb_typeof(v_senior -> 'people') = 'array' then v_senior -> 'people' else '[]'::jsonb end) person
    ) people
    where people.hr_id is not null;
  end if;
  return new;
end;
$$;

revoke execute on function public.phoenix_crm_manager_visit_planned_as() from public, anon, authenticated;

drop trigger if exists phoenix_crm_manager_visit_planned_as on public.phoenix_crm_manager_visits;
create trigger phoenix_crm_manager_visit_planned_as
  before insert or update of plan_slot_id on public.phoenix_crm_manager_visits
  for each row execute function public.phoenix_crm_manager_visit_planned_as();

-- The visits that stand on a half-day today take their stamp from it, through the trigger itself.
update public.phoenix_crm_manager_visits
set plan_slot_id = plan_slot_id
where plan_slot_id is not null;

commit;
