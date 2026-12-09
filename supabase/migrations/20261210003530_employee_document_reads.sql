-- employee_document_reads
--
-- WHAT THIS CHANGES: a new table, public.employee_document_reads, one row per hiring-document file the document reader
--   has read: which paper (the slot's joining_form_upload key), the file, what was read off it, which blank employee
--   fields it filled, and which fields disagree with the record (named only, never their values). Service role only
--   (RLS on, no policy, no browser grant).
-- WHY: owner, 10 Dec 2026 — "add an ocr to read and extract data and put in employee records what's needed and the
--   docs itself in hiring docs of the employee". src/lib/hiring-documents/document-reader.ts reads the graduation
--   certificate, birth certificate, Kaab Elamaal, insurance print, military certificate and criminal record a joiner
--   (or HR) files, fills only the employee fields that are still blank, and keeps the read here so the same file is
--   never read (or billed) twice and the employee's Hiring Documents card can show what came from the papers.
-- ROLLBACK: drop table public.employee_document_reads;  (only the reads are lost; each file can be read again, and the
--   employee fields it filled stay as written — the change log names "document-reader" as the actor)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive or bulk: a new, empty table.

begin;

create table if not exists public.employee_document_reads (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null references public.employees (hr_id) on update cascade on delete cascade,
  slot text not null,
  source_file_id uuid references public.hiring_document_files (id) on delete set null,
  status text not null check (status in ('read', 'unreadable', 'wrong_document')),
  fields jsonb not null default '{}'::jsonb,
  filled text[] not null default '{}'::text[],
  mismatches text[] not null default '{}'::text[],
  read_by text not null,
  read_at timestamptz not null default now()
);

create unique index if not exists employee_document_reads_source_file_key
  on public.employee_document_reads (source_file_id);
create index if not exists employee_document_reads_hr_id_idx
  on public.employee_document_reads (hr_id, read_at desc);

comment on table public.employee_document_reads is
  'What the document reader read off each hiring-document file (graduation, birth certificate, Kaab Elamaal, insurance print, military, criminal record), the blank employee fields it filled, and the fields that disagree with the record (named only). Written by src/lib/hiring-documents/document-reader.ts only.';

alter table public.employee_document_reads enable row level security;
revoke all on table public.employee_document_reads from public, anon, authenticated;
grant select, insert, update, delete on table public.employee_document_reads to service_role;

commit;
