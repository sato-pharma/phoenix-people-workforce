-- phoenix_crm_pharmacy_codes_and_details
--
-- WHAT THIS CHANGES:
--   1. A new table, public.phoenix_crm_pharmacy_codes: the Pharma Overseas ("POS") or Ibn Sina code a rep
--      gave for a pharmacy on his Phoenix CRM list. One row per pharmacy, distributor and code.
--   2. A new function, public.phoenix_crm_file_pharmacy_details(jsonb): files those codes on one
--      pharmacy of one territory and, only where the pharmacy has no location yet, its captured location
--      (the thirteen pharmacy_pin_* columns phoenix_crm_add_pharmacy already fills).
--   Nothing existing is altered: no column added, and phoenix_crm_save_visit, phoenix_crm_add_pharmacy
--   and phoenix_crm_edit_visit_detail are untouched.
--
-- WHY: owner, 6 Dec 2026 — a rep who enters a pharmacy's details while logging a visit must give its
--   name, its code in Pharma Overseas or Ibn Sina, and its captured location ("the pharmacy is optional,
--   but if will enter its data must enter all what I said"). The name and the location had a home; the
--   code had none. The app files them AFTER the visit is saved, so the visit's own function is never put
--   at risk for them (src/lib/phoenix-crm/server/pharmacy-details.ts).
--
-- ROLLBACK:
--   drop function if exists public.phoenix_crm_file_pharmacy_details(jsonb);
--   drop table if exists public.phoenix_crm_pharmacy_codes; -- SAFE: only the codes filed since this migration
--   A location this function wrote stays on the pharmacy; it is cleared from the pharmacy's own screen.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one empty table and one function are added.

begin;
set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_pharmacy_codes (
  id bigint generated always as identity primary key,
  crm_customer_id uuid not null references public.phoenix_crm_customers (id) on delete cascade,
  -- Which distributor's code it is. Two only, as the owner named them.
  distributor text not null check (distributor in ('pharma_overseas', 'ibn_sina')),
  -- As the rep typed it, spaces dropped and Arabic digits read as digits. Shown.
  code text not null check (char_length(code) between 3 and 30),
  -- Lower-cased, leading zeros dropped ("0001513103" is "1513103"). Compared, never shown.
  code_key text not null check (char_length(code_key) between 1 and 30),
  reported_by_hr_id text not null,
  -- The screen it was given on.
  source text not null check (source in ('visit', 'visit_detail', 'add_pharmacy')),
  -- The doctor's visit it was given on, when it was. No foreign key: a visit moved to the archive must
  -- never take the pharmacy's code with it.
  visit_id uuid,
  created_at timestamptz not null default now(),
  constraint phoenix_crm_pharmacy_codes_one_per_code unique (crm_customer_id, distributor, code_key)
);

comment on table public.phoenix_crm_pharmacy_codes is
  'The Pharma Overseas or Ibn Sina code a rep gave for a pharmacy on his Phoenix CRM list (owner, 6 Dec 2026). Taken as typed, never checked against the distributor master. Written only by phoenix_crm_file_pharmacy_details().';

create index if not exists phoenix_crm_pharmacy_codes_code_idx
  on public.phoenix_crm_pharmacy_codes (distributor, code_key);

alter table public.phoenix_crm_pharmacy_codes enable row level security;
drop policy if exists phoenix_crm_pharmacy_codes_service_role on public.phoenix_crm_pharmacy_codes;
create policy phoenix_crm_pharmacy_codes_service_role
  on public.phoenix_crm_pharmacy_codes for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_pharmacy_codes from public, anon, authenticated;
grant all on table public.phoenix_crm_pharmacy_codes to service_role;

create or replace function public.phoenix_crm_file_pharmacy_details(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_seat text := nullif(trim(coalesce(p ->> 'seat_id', '')), '');
  v_actor text := upper(nullif(trim(coalesce(p ->> 'actor_hr_id', '')), ''));
  v_is_test boolean := coalesce((p ->> 'is_test')::boolean, false);
  v_source text := coalesce(p ->> 'source', '');
  v_codes jsonb := case when jsonb_typeof(p -> 'codes') = 'array' then p -> 'codes' else '[]'::jsonb end;
  v_pin jsonb := case when jsonb_typeof(p -> 'pin') = 'object' then p -> 'pin' else null end;
  v_customer_id uuid;
  v_visit_id uuid;
  v_pharmacy public.phoenix_crm_customers;
  v_codes_added integer := 0;
  v_pinned boolean := false;
begin
  begin
    v_customer_id := nullif(trim(coalesce(p ->> 'customer_id', '')), '')::uuid;
    v_visit_id := nullif(trim(coalesce(p ->> 'visit_id', '')), '')::uuid;
  exception when invalid_text_representation then
    raise exception 'phoenix_crm:bad_input';
  end;
  if v_seat is null or v_actor is null or v_customer_id is null
    or v_source not in ('visit', 'visit_detail', 'add_pharmacy')
    or jsonb_array_length(v_codes) > 4 then
    raise exception 'phoenix_crm:bad_input';
  end if;
  if v_pin is not null and ((v_pin -> 'lat') is null or (v_pin -> 'lon') is null) then
    raise exception 'phoenix_crm:bad_input';
  end if;

  -- The pharmacy must be a pharmacy of THIS territory in THIS world. Its status is not read: one in the
  -- Archive is the same shop, and recording its code never brings it back to the list.
  select c.* into v_pharmacy
  from public.phoenix_crm_customers c
  where c.id = v_customer_id
    and c.seat_id = v_seat
    and c.is_test = v_is_test
    and c.list_type = 'Pharmacy'
  for update;
  if v_pharmacy.id is null then
    raise exception 'phoenix_crm:customer_not_found';
  end if;

  -- A code already on this pharmacy is left as it stands: the first person to give it keeps the row.
  with filed as (
    insert into public.phoenix_crm_pharmacy_codes (crm_customer_id, distributor, code, code_key, reported_by_hr_id, source, visit_id)
    select v_pharmacy.id, entry ->> 'distributor', entry ->> 'code', entry ->> 'code_key', v_actor, v_source, v_visit_id
    from jsonb_array_elements(v_codes) as entry
    on conflict (crm_customer_id, distributor, code_key) do nothing
    returning 1
  )
  select count(*)::integer into v_codes_added from filed;

  -- 🔴 THE LOCATION IS FILLED ONLY WHERE THERE IS NONE. A pharmacy already pinned keeps its pin: this
  -- is the reading taken while a DOCTOR's visit was being logged, and it must never move a location a rep
  -- captured standing in the pharmacy itself. Correcting one stays on the pharmacy's own screen.
  if v_pin is not null and v_pharmacy.pharmacy_pin_lat is null then
    update public.phoenix_crm_customers c
    set pharmacy_pin_lat = (v_pin ->> 'lat')::double precision,
        pharmacy_pin_lon = (v_pin ->> 'lon')::double precision,
        pharmacy_pin_accuracy_meters = (v_pin ->> 'accuracy_meters')::numeric,
        pharmacy_pin_captured_at = coalesce((v_pin ->> 'captured_at')::timestamptz, now()),
        pharmacy_pin_captured_by_hr_id = v_actor,
        pharmacy_pin_address = left(v_pin ->> 'address', 400),
        pharmacy_pin_governorate = left(v_pin ->> 'governorate', 120),
        pharmacy_pin_area_code = left(v_pin ->> 'area_code', 40),
        pharmacy_pin_area_name = left(v_pin ->> 'area_name', 120),
        pharmacy_pin_brick_id = left(v_pin ->> 'brick_id', 40),
        pharmacy_pin_brick_name = left(v_pin ->> 'brick_name', 120),
        pharmacy_pin_brick_distance_km = (v_pin ->> 'brick_distance_km')::numeric,
        pharmacy_pin_brick_lookup = v_pin ->> 'brick_lookup',
        updated_at = now()
    where c.id = v_pharmacy.id
      and c.pharmacy_pin_lat is null;
    v_pinned := found;
  end if;

  return jsonb_build_object('customer_id', v_pharmacy.id, 'codes_added', v_codes_added, 'pinned', v_pinned);
end;
$$;
revoke execute on function public.phoenix_crm_file_pharmacy_details(jsonb) from public, anon, authenticated;
grant execute on function public.phoenix_crm_file_pharmacy_details(jsonb) to service_role;

notify pgrst, 'reload schema';

commit;

-- Before you push, the rules that fail the required `validate` job:
--   * a public SECURITY DEFINER function must
--       revoke execute on function public.<fn>(<args>) from public, anon, authenticated;
--     and then re-grant what needs it (revoking PUBLIC also strips service_role).
--   * never  alter default privileges ... in schema public grant ... to anon|authenticated
--   * a snapshot table goes in <domain>_backup_YYYYMMDD, never in public
--   * DROP TABLE / TRUNCATE wants a  -- SAFE: <reason>  annotation
-- Timestamp 20261206172432 was minted to sort after every migration already on main.
