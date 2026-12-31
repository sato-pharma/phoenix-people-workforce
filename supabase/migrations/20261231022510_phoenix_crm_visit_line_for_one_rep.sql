-- phoenix_crm_visit_line_for_one_rep
--
-- WHAT THIS CHANGES: one NEW table, phoenix_crm_rep_customer_far_lines: how close ONE rep must stand to log a visit at
--   ONE customer, when the owner wants it closer than the line everybody has (300 m at a clinic, 500 m at an account).
--   It writes no row and replaces nothing. With no row, nothing changes for anybody.
-- WHY: the owner, 31 December 2026: a stricter line "only this customer" and only one rep. Who and where is a row here,
--   never in the code, because the repository is public.
-- ROLLBACK: drop table public.phoenix_crm_rep_customer_far_lines;  (the app then reads no line and keeps the usual ones)

begin;

set local lock_timeout = '5s';

create table if not exists public.phoenix_crm_rep_customer_far_lines (
  id uuid primary key default gen_random_uuid(),
  rep_hr_id text not null,
  customer_id uuid not null references public.phoenix_crm_customers (id) on delete cascade,
  max_meters integer not null,
  set_by_hr_id text not null,
  note text,
  created_at timestamptz not null default now(),
  -- A line is ended, never deleted, so who had which line on which day stays readable.
  ended_at timestamptz,
  ended_by_hr_id text,
  constraint phoenix_crm_rep_customer_far_lines_rep_check check (rep_hr_id = upper(btrim(rep_hr_id)) and rep_hr_id <> ''),
  -- Under 50 m an honest phone at the door would be refused; past 500 m it would widen the line, which this never does.
  constraint phoenix_crm_rep_customer_far_lines_meters_check check (max_meters between 50 and 500),
  constraint phoenix_crm_rep_customer_far_lines_ended_check check ((ended_at is null) = (ended_by_hr_id is null))
);

create unique index if not exists phoenix_crm_rep_customer_far_lines_one_in_force
  on public.phoenix_crm_rep_customer_far_lines (customer_id, rep_hr_id) where ended_at is null;
create index if not exists phoenix_crm_rep_customer_far_lines_customer
  on public.phoenix_crm_rep_customer_far_lines (customer_id);

comment on table public.phoenix_crm_rep_customer_far_lines is
  'The narrower distance the owner set for one rep at one customer (31 December 2026). The refusal of a rep''s own visit reads it (loadOwnFarLines). No screen writes it, the rep is told nothing new, and whoever reads refused tries sees the line that refused one.';

alter table public.phoenix_crm_rep_customer_far_lines enable row level security;
create policy phoenix_crm_rep_customer_far_lines_service_role
  on public.phoenix_crm_rep_customer_far_lines for all to service_role using (true) with check (true);
revoke all on table public.phoenix_crm_rep_customer_far_lines from public, anon, authenticated;
grant all on table public.phoenix_crm_rep_customer_far_lines to service_role;

notify pgrst, 'reload schema';

commit;
