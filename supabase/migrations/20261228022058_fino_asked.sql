-- fino_asked
--
-- WHAT THIS CHANGES: one new table, fino_asked: one row for every question a medical rep asks Fino, with the answer the
--   rep was given, in the rep's own language. Nothing that exists is touched.
--     question is null: a question with no ready answer, kept when the rep pressed Enter on it.
--     answer is null:   no answer was given (none is ready, or the page could not be read).
-- WHY: the owner, 28 Dec 2026: "make admin page for every question a rep asked and the answer he received".
-- ROLLBACK:
--   drop table if exists public.fino_asked;  -- SAFE: loses only this history; Fino answers without it
--
-- VERIFY:
--   select relname, relrowsecurity from pg_class where relname = 'fino_asked';  -- one row, t
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.

begin;

set local lock_timeout = '5s';

create table if not exists public.fino_asked (
  id uuid primary key default gen_random_uuid(),
  hr_id text not null references public.employees (hr_id) on update cascade,
  question text,
  -- The question as the rep read it, and the rep's own words when they typed some.
  asked text not null,
  typed text,
  language text not null,
  answer jsonb,
  asked_at timestamptz not null default now(),
  constraint fino_asked_question check (question is null or char_length(question) between 1 and 80),
  constraint fino_asked_words check (char_length(asked) between 1 and 300),
  constraint fino_asked_typed check (typed is null or char_length(typed) between 1 and 300),
  constraint fino_asked_language check (language in ('ar', 'en')),
  constraint fino_asked_answer check (question is not null or answer is null)
);

create index if not exists fino_asked_asked_at_idx on public.fino_asked (asked_at desc);
create index if not exists fino_asked_hr_id_idx on public.fino_asked (hr_id, asked_at desc);

alter table public.fino_asked enable row level security;

revoke all on table public.fino_asked from public, anon, authenticated, service_role;
grant select, insert on table public.fino_asked to service_role;

commit;
