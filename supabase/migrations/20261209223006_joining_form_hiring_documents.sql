-- joining_form_hiring_documents
--
-- WHAT THIS CHANGES: additive only.
--   1. The joining-form upload check on hiring_document_definitions widens from ('national_id', 'photo')
--      to those two plus eight hiring documents, and one UPDATE marks at most one slot per document, by
--      its exact production name, only where nothing is marked yet.
--   2. New table offer_joining_documents: each hiring document a candidate uploads on the joining form,
--      waiting (in the private hiring-documents bucket) until his employee record exists.
--   3. New table offer_joining_pending: a joining form submitted with a required document missing — his
--      answers, the days he chose to postpone his hire, and the date that gives. No record is made until
--      the last required document arrives.
-- WHY: owner, 2026-12-09 — the joining form asks every joiner for his original qualification
--   certificate, birth certificate, national ID and work record (Kaab El Amal), and a man for his
--   military service certificate; the rest are optional. A joiner missing a required one chooses
--   himself how long to postpone his hire (2 days, 5 days, a week, or more) and is not hired until he
--   uploads them. Same column mechanism as 20261008230000_joining_form_national_id_slot.sql — never a
--   match on the admin-editable name after this one moment.
-- ROLLBACK:
--   drop table if exists public.offer_joining_pending;   -- SAFE: only joining-form staging rows
--   drop table if exists public.offer_joining_documents; -- SAFE: only joining-form staging rows
--   update public.hiring_document_definitions set joining_form_upload = null
--    where joining_form_upload not in ('national_id', 'photo');
--   alter table public.hiring_document_definitions drop constraint if exists hiring_document_definitions_joining_form_upload_known;
--   alter table public.hiring_document_definitions add constraint hiring_document_definitions_joining_form_upload_known
--     check (joining_form_upload is null or joining_form_upload in ('national_id', 'photo'));
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Anything destructive or bulk is announced to the owner in plain words BEFORE it is applied.

begin;

alter table public.hiring_document_definitions
  drop constraint if exists hiring_document_definitions_joining_form_upload_known;

alter table public.hiring_document_definitions
  add constraint hiring_document_definitions_joining_form_upload_known
  check (
    joining_form_upload is null
    or joining_form_upload in (
      'national_id', 'photo',
      'graduation_certificate', 'birth_certificate', 'work_record', 'military_status',
      'criminal_record', 'previous_employer_clearance', 'insurance_print', 'medical_check'
    )
  );

comment on column public.hiring_document_definitions.joining_form_upload is
  'Which candidate upload on the offer joining form is filed into this slot: national_id (ticks it), photo (filed, never ticks), or one of the hiring documents (ticks it). NULL means nothing from the joining form files here. A column rather than a match on `name`, which is admin-editable free text.';

-- The seeding: re-runnable, one slot per document, and it never overwrites a link set by hand since.
update public.hiring_document_definitions d
   set joining_form_upload = m.slot
  from (values
    ('graduation_certificate', 'Graduation certificate'),
    ('birth_certificate', 'Birth certificate'),
    ('work_record', 'Kaab Elamaal'),
    ('military_status', 'Military status'),
    ('criminal_record', 'Criminal record'),
    ('previous_employer_clearance', 'Clearance form or S6  From the last employer'),
    ('insurance_print', 'Modern insurance printer'),
    ('medical_check', 'Medical check S 111')
  ) as m(slot, name)
 where d.joining_form_upload is null
   and d.is_active
   and d.name = m.name
   and not exists (
     select 1 from public.hiring_document_definitions x where x.joining_form_upload = m.slot
   );

create table if not exists public.offer_joining_documents (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers(id) on delete cascade,
  field text not null,
  storage_path text not null unique,
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  file_name text not null,
  uploaded_at timestamptz not null default now(),
  constraint offer_joining_documents_field_known check (field in (
    'graduation', 'birthCertificate', 'workRecord', 'military',
    'criminalRecord', 'previousEmployerClearance', 'insurancePrint', 'medicalCheck',
    'idFront', 'idBack', 'photo'
  )),
  constraint offer_joining_documents_one_per_field unique (offer_id, field)
);

comment on table public.offer_joining_documents is
  'Hiring documents a candidate uploaded on the offer joining form, held in the private hiring-documents bucket until his employee record exists; then filed into the slot hiring_document_definitions.joining_form_upload marks, and removed from here. Written only by the service role.';

create table if not exists public.offer_joining_pending (
  offer_id uuid primary key references public.offers(id) on delete cascade,
  answers jsonb not null,
  postpone_days integer not null check (postpone_days between 1 and 60),
  postponed_until date not null,
  medical_insurance boolean not null,
  submitted_at timestamptz not null default now(),
  completed_at timestamptz,
  employee_hr_id text,
  ip_hash text
);

comment on table public.offer_joining_pending is
  'A joining form submitted with a required hiring document missing (owner, 2026-12-09): the answers, the days the candidate chose to postpone his hire and the date that gives. The employee record is made when the last required document arrives (completed_at, employee_hr_id). Written only by the service role.';

alter table public.offer_joining_documents enable row level security;
alter table public.offer_joining_pending enable row level security;

revoke all on table public.offer_joining_documents from anon, authenticated;
revoke all on table public.offer_joining_pending from anon, authenticated;
grant all on table public.offer_joining_documents to service_role;
grant all on table public.offer_joining_pending to service_role;

commit;
