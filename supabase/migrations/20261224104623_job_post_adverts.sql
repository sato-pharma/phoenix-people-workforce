-- job_post_adverts
--
-- WHAT THIS CHANGES: one new table, public.ats_job_post_adverts, with one row for each job post that left the Job Posts page
--   carrying a QR code: the job, its areas, the line when it is printed, and the place it is posted in. Nothing existing is
--   touched.
-- WHY: the owner (24 Dec 2026: "Build item 118", a separate WhatsApp code for each poster or advert). In the 60 days before,
--   489 of 490 WhatsApp applications could not be traced to a post, because the posts print the number as plain words.
--     code           the PX-Q… code inside the QR code. Worked out from the advert itself (advert-code.ts), so the same
--                    poster downloaded twice is one row.
--     channel_code   the place, one of ats_job_post_channels. A place is never deleted there, only switched off.
--     last_made_at   when it last left the page: a picture, the code on its own, or the link.
--   No applicant and no phone number is stored here. Who came is read from the messages and the CVs.
-- ROLLBACK: drop table public.ats_job_post_adverts;   (the posts already printed keep opening WhatsApp; only their names go)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing destructive: one new, empty table.

begin;

create table if not exists public.ats_job_post_adverts (
  code             text primary key check (code ~ '^PX-Q[2-9][2-9A-HJ-NP-Z]{6}$'),
  title            text not null check (length(btrim(title)) between 1 and 200),
  area_noun        text not null default 'area' check (area_noun in ('area', 'region')),
  areas            text[] not null default '{}',
  line             text,
  channel_code     text not null references public.ats_job_post_channels (code) on update cascade,
  design           text,
  created_by_hr_id text,
  created_at       timestamptz not null default now(),
  last_made_at     timestamptz not null default now()
);

create index if not exists ats_job_post_adverts_channel_code_idx on public.ats_job_post_adverts (channel_code);

comment on table public.ats_job_post_adverts is
  'One row per job post that carries a QR code: this job, in these areas, posted in this place. The code is inside the applicant''s first WhatsApp message, so a chat or a CV leads back to the post.';
comment on column public.ats_job_post_adverts.code is
  'PX-Q and seven more, worked out from the advert (src/lib/recruitment/job-posts/advert-code.ts). Also in ats_cv_intake_events.source_channel_code.';
comment on column public.ats_job_post_adverts.channel_code is
  'Where it is posted: ats_job_post_channels.code. A CV from this advert also counts for that place.';

alter table public.ats_job_post_adverts enable row level security;

revoke all on table public.ats_job_post_adverts from anon, authenticated;
grant all on table public.ats_job_post_adverts to service_role;

commit;
