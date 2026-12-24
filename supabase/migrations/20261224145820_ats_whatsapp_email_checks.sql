-- ats_whatsapp_email_checks
--
-- WHAT THIS CHANGES: a new table, one row for each applicant the WhatsApp bot asked for a working email address, and
-- two more keys allowed in ats_whatsapp_auto_replies (the two messages it sends, so the owner can reword them).
-- WHY: owner, 24 Dec 2026, "Build item 117". All 14 addresses on file that cannot receive mail came from WhatsApp CVs.
-- ROLLBACK: drop table public.ats_whatsapp_email_checks; delete the two keys from ats_whatsapp_auto_replies and put
-- its check constraint back to the six keys of 20261003223324.

begin;

create table if not exists public.ats_whatsapp_email_checks (
  id uuid primary key default gen_random_uuid(),
  -- One question for one applicant, ever: the insert is the claim, so a file read twice asks once.
  candidate_id uuid not null unique references public.ats_candidates (id) on delete cascade,
  -- The phone, or the WhatsApp user id of a sender with no phone number.
  wa_id text not null,
  phone_number_id text,
  bad_email text not null,
  asked_at timestamptz not null default now(),
  -- How many times they were asked: once after the CV, then again for an answer that cannot receive mail either.
  times_asked integer not null default 1,
  closed_at timestamptz,
  outcome text,
  new_email text,
  constraint ats_whatsapp_email_checks_outcome_check
    check (outcome is null or outcome in ('saved', 'not_saved', 'not_sent', 'no_answer')),
  constraint ats_whatsapp_email_checks_closed_check check ((closed_at is null) = (outcome is null))
);

comment on table public.ats_whatsapp_email_checks is
  'Applicants asked on WhatsApp for a working email address because the one read from their CV cannot receive mail (src/lib/recruitment/inbound/whatsapp-email-check.ts). Open while closed_at is null. not_saved = they answered and the record was not changed: it belongs to another candidate, or a person had already corrected it.';

-- One open question per chat, or an answer could not be given to the right applicant.
create unique index if not exists ats_whatsapp_email_checks_one_open_idx
  on public.ats_whatsapp_email_checks (wa_id)
  where closed_at is null;

alter table public.ats_whatsapp_email_checks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'ats_whatsapp_email_checks'
      and policyname = 'phx_ats_whatsapp_email_checks_service_role'
  ) then
    create policy phx_ats_whatsapp_email_checks_service_role
      on public.ats_whatsapp_email_checks
      for all to service_role using (true) with check (true);
  end if;
end $$;

revoke all on public.ats_whatsapp_email_checks from public, anon, authenticated;
grant select, insert, update, delete on public.ats_whatsapp_email_checks to service_role;

alter table public.ats_whatsapp_auto_replies drop constraint if exists ats_whatsapp_auto_replies_key_check;
alter table public.ats_whatsapp_auto_replies
  add constraint ats_whatsapp_auto_replies_key_check
  check (
    reply_key in (
      'text_only_plain',
      'text_only_job_enquiry',
      'unreadable_photo',
      'unreadable_too_large',
      'email_check',
      'email_saved',
      'closing_intro',
      'closing_outro'
    )
  );

commit;
