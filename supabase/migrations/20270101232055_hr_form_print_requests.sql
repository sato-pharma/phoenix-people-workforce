-- hr_form_print_requests
--
-- WHAT THIS CHANGES: one new, empty table. One row for each time the Talent Acquisition seat asks to print the HR papers
--   of a person whose required hiring documents are not complete: who, for whom, which paper was pressed, what was still
--   missing, and the HR Manager's answer. The newest row for a person and an asker decides.
-- WHY: the owner (1 Jan 2027): she prints only for employees who completed the required hiring documents, and anybody
--   else needs his approval first.
-- ROLLBACK: drop table if exists public.hr_form_print_requests;
--   (this forgets what was approved: those people are asked for again)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

create table if not exists public.hr_form_print_requests (
  id                  uuid primary key default gen_random_uuid(),
  employee_hr_id      text not null references public.employees (hr_id) on update cascade on delete cascade,
  requested_by_hr_id  text not null,
  document            text,
  document_label      text,
  missing_papers      text[] not null default '{}',
  status              text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by_hr_id    text,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  constraint hr_form_print_requests_decided_check check ((status = 'pending') = (decided_at is null))
);

comment on table public.hr_form_print_requests is
  'Requests to print the HR papers of an employee whose required hiring documents are incomplete. The newest row per employee and asker decides; approved opens that employee''s papers to that asker.';
comment on column public.hr_form_print_requests.missing_papers is
  'The required papers still missing on the day it was asked, by name.';

-- One open question per person and asker: a second press is the same request.
create unique index if not exists hr_form_print_requests_one_waiting_idx
  on public.hr_form_print_requests (employee_hr_id, requested_by_hr_id) where status = 'pending';
create index if not exists hr_form_print_requests_newest_idx
  on public.hr_form_print_requests (employee_hr_id, requested_by_hr_id, created_at desc);

alter table public.hr_form_print_requests enable row level security;
revoke all on table public.hr_form_print_requests from anon, authenticated;
grant all on table public.hr_form_print_requests to service_role;

commit;
