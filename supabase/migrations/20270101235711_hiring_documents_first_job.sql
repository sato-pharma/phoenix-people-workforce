-- hiring_documents_first_job
--
-- WHAT THIS CHANGES: one new column on hiring_document_employee_notes, the one row a person has in Hiring Documents.
--   first_job = true: this is the person's first job, so no clearance from a last employer is asked of them.
-- WHY: the owner (1 Jan 2027): "do not require the last employer clearance for first-job employees". Phoenix knew it for
--   one of 126 active employees, so HR says it with a tick.
-- ROLLBACK: alter table public.hiring_document_employee_notes drop column if exists first_job;
--   (this forgets who was ticked, and the clearance is asked of them again)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story. Nothing destructive.

begin;

alter table public.hiring_document_employee_notes
  add column if not exists first_job boolean not null default false;

comment on column public.hiring_document_employee_notes.first_job is
  'True when HR said this is the person''s first job: no clearance from a last employer is asked of them.';

commit;
