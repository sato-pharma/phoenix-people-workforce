-- report_it_comment_finds_manager_visits
--
-- WHAT THIS CHANGES:
--   * public.report_it_comment_finds gains two empty columns: manager_visit_id (the visit a manager recorded alone,
--     public.phoenix_crm_manager_visits) and area_name (the area written on that visit, because a manager's seat has none).
--     A row comes from one visit at most, checked by report_it_comment_finds_one_visit.
--   * public.phx_report_it_save_comment_finds(rows) also stores a row that names a manager's visit, by the same rule:
--     a visit already stored is left as it is unless its words changed.
-- WHY: a side effect a manager writes in the comment of a visit of his own reached nobody. The owner, 31 Dec 2026:
--   any upcoming comment that holds a case like these goes to the safety desk.
-- NOT CHANGED: no stored row, no visit, no grant. The version of the app live today keeps working: it sends neither column.
-- ROLLBACK (loses which manager's visit a find came from):
--   re-run the function body in 20261231044213_report_it_comment_finds.sql, then
--   alter table public.report_it_comment_finds drop constraint report_it_comment_finds_one_visit,
--     drop column manager_visit_id, drop column area_name;
-- VERIFY:
--   select column_name from information_schema.columns where table_name = 'report_it_comment_finds';
--   select proacl, md5(prosrc) from pg_proc where proname = 'phx_report_it_save_comment_finds';

begin;

set local lock_timeout = '5s';

alter table public.report_it_comment_finds
  add column if not exists manager_visit_id uuid unique references public.phoenix_crm_manager_visits (id) on delete set null,
  add column if not exists area_name text;

alter table public.report_it_comment_finds drop constraint if exists report_it_comment_finds_one_visit;
alter table public.report_it_comment_finds
  add constraint report_it_comment_finds_one_visit check (num_nonnulls(visit_id, manager_visit_id) <= 1);

create or replace function public.phx_report_it_save_comment_finds(p_rows jsonb)
returns integer
language plpgsql
set search_path to 'public'
as $$
declare
  v_reps integer;
  v_managers integer;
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
  get diagnostics v_reps = row_count;

  insert into public.report_it_comment_finds as f
    (manager_visit_id, kind, quote, visit_date, products, customer_name, seat_id, line_code, area_name)
  select r.manager_visit_id, r.kind, r.quote, r.visit_date, coalesce(r.products, '{}'), r.customer_name, r.seat_id, r.line_code, r.area_name
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
      visit_id uuid, manager_visit_id uuid, kind text, quote text, visit_date date, products text[], customer_name text, seat_id text,
      line_code text, area_name text
    )
   where r.manager_visit_id is not null and r.visit_id is null
  on conflict (manager_visit_id) do update
    set kind = excluded.kind,
        quote = excluded.quote,
        products = excluded.products,
        customer_name = excluded.customer_name,
        area_name = excluded.area_name,
        status = 'new',
        decided_by_hr_id = null,
        decided_at = null,
        told_at = null,
        updated_at = now()
    where f.quote is distinct from excluded.quote or f.kind is distinct from excluded.kind;
  get diagnostics v_managers = row_count;

  return v_reps + v_managers;
end;
$$;

revoke execute on function public.phx_report_it_save_comment_finds(jsonb) from public, anon, authenticated;
grant execute on function public.phx_report_it_save_comment_finds(jsonb) to service_role;

commit;
