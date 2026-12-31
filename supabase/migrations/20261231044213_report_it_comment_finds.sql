-- report_it_comment_finds
--
-- WHAT THIS CHANGES:
--   * public.report_it_comment_finds — one row per visit whose comment says a medicine did somebody harm
--     (side_effect) or tastes bad (taste): the rep's own words, the day, the products on the visit and the
--     customer's name. A person on the Report It desk decides what each side effect is.
--   * public.phx_report_it_save_comment_finds(rows) — stores what a scan found. A visit already stored is left
--     exactly as it is unless its words changed; then it is new again, because nobody has read the new words.
--   * public.phx_report_it_set_find_status(find, from, to, actor, metadata) — moves one find one step and writes
--     its report_it_audit_logs row in the same transaction.
--   * A small partial index on phoenix_crm_visits (detail_edited_at), so the hourly scan finds the comments a rep
--     wrote up later without reading every visit. It changes no visit.
-- WHY: a doctor's "it gives my patients a headache" sat in a visit comment nobody on the safety desk reads.
-- NOT CHANGED: no visit, no report, no existing grant.
-- ROLLBACK (loses the finds and what was decided on them; the visits keep every comment):
--   drop function if exists public.phx_report_it_set_find_status(uuid, text, text, text, jsonb);
--   drop function if exists public.phx_report_it_save_comment_finds(jsonb);
--   drop index if exists public.phoenix_crm_visits_detail_edited_idx;
--   drop table if exists public.report_it_comment_finds;
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'report_it_comment_finds';
--   select proname, proacl from pg_proc where proname in ('phx_report_it_save_comment_finds','phx_report_it_set_find_status');

begin;

set local lock_timeout = '5s';

create table if not exists public.report_it_comment_finds (
  id uuid primary key default gen_random_uuid(),
  -- A visit that is removed leaves its find behind: what a medicine did to somebody is not the visit's to delete.
  visit_id uuid unique references public.phoenix_crm_visits (id) on delete set null,
  kind text not null check (kind in ('side_effect', 'taste')),
  quote text not null check (btrim(quote) <> ''),
  visit_date date not null,
  products text[] not null default '{}',
  customer_name text,
  seat_id text,
  line_code text,
  status text not null default 'new' check (status in ('new', 'following_up', 'done', 'not_side_effect')),
  decided_by_hr_id text,
  decided_at timestamptz,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.report_it_comment_finds is
  'Sentences in visit comments that may describe a side effect or a bad taste. Read by the Report It desk, decided by a person; never a counted adverse reaction and never a mark on a rep.';

create index if not exists report_it_comment_finds_open_idx
  on public.report_it_comment_finds (visit_date desc) where kind = 'side_effect' and status in ('new', 'following_up');
create index if not exists report_it_comment_finds_kind_day_idx
  on public.report_it_comment_finds (kind, visit_date desc);

alter table public.report_it_comment_finds enable row level security;
create policy report_it_comment_finds_service_role
  on public.report_it_comment_finds for all to service_role using (true) with check (true);
revoke all on table public.report_it_comment_finds from public, anon, authenticated;
grant all on table public.report_it_comment_finds to service_role;

create index if not exists phoenix_crm_visits_detail_edited_idx
  on public.phoenix_crm_visits (detail_edited_at) where detail_edited_at is not null;

create or replace function public.phx_report_it_save_comment_finds(p_rows jsonb)
returns integer
language plpgsql
set search_path to 'public'
as $$
declare
  v_count integer;
begin
  insert into public.report_it_comment_finds as f
    (visit_id, kind, quote, visit_date, products, customer_name, seat_id, line_code)
  select r.visit_id, r.kind, r.quote, r.visit_date, coalesce(r.products, '{}'), r.customer_name, r.seat_id, r.line_code
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
      visit_id uuid, kind text, quote text, visit_date date, products text[], customer_name text, seat_id text, line_code text
    )
   where r.visit_id is not null
  on conflict (visit_id) do update
    set kind = excluded.kind,
        quote = excluded.quote,
        products = excluded.products,
        customer_name = excluded.customer_name,
        status = 'new',
        decided_by_hr_id = null,
        decided_at = null,
        told_at = null,
        updated_at = now()
    where f.quote is distinct from excluded.quote or f.kind is distinct from excluded.kind;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.phx_report_it_save_comment_finds(jsonb) from public, anon, authenticated;
grant execute on function public.phx_report_it_save_comment_finds(jsonb) to service_role;

create or replace function public.phx_report_it_set_find_status(
  p_find_id uuid,
  p_from text,
  p_to text,
  p_actor_hr_id text,
  p_metadata jsonb default '{}'::jsonb
) returns boolean
language plpgsql
set search_path to 'public'
as $$
declare
  v_id uuid;
begin
  if p_find_id is null then
    raise exception 'Validation: a comment is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_actor_hr_id), '') is null then
    raise exception 'Validation: the person making the change is required.' using errcode = '22023';
  end if;
  if not coalesce(
    (p_from = 'new' and p_to in ('following_up', 'not_side_effect'))
    or (p_from = 'following_up' and p_to in ('done', 'not_side_effect')),
    false
  ) then
    raise exception 'Validation: a comment cannot move from % to %.', p_from, p_to using errcode = '22023';
  end if;

  update public.report_it_comment_finds
     set status = p_to,
         decided_by_hr_id = p_actor_hr_id,
         decided_at = now(),
         updated_at = now()
   where id = p_find_id
     and kind = 'side_effect'
     and status = p_from
  returning id into v_id;

  -- Not found, or somebody else already moved it: nothing changed, so nothing is logged.
  if v_id is null then
    return false;
  end if;

  insert into public.report_it_audit_logs (report_id, actor_hr_id, action, metadata)
  values (
    null,
    p_actor_hr_id,
    'comment_status_changed',
    coalesce(p_metadata, '{}'::jsonb) || jsonb_build_object('findId', p_find_id, 'from', p_from, 'to', p_to)
  );
  return true;
end;
$$;

revoke execute on function public.phx_report_it_set_find_status(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.phx_report_it_set_find_status(uuid, text, text, text, jsonb) to service_role;

commit;
